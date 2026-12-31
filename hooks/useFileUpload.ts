import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { useCallback, useEffect, useRef, useState } from "react";

import type { StoredFile } from "@/lib/api";
import { resolveFileSize, sizeFailure, type UploadSource } from "@/lib/fileUploadPolicy";
import { isUploadBusy, newUploadItem, uploadFile, uploadNeedsReplacement, type UploadItem } from "@/lib/files";
import { willShrinkPhoto } from "@/lib/photoCompress";
import { withSystemPicker } from "@/lib/sharedDevice";
import { canPickOnWeb, pickFileOnWeb, pickFilesOnWeb, type WebPickedAsset } from "@/lib/webFilePick";

type PickAgain = () => Promise<UploadSource[]>;
type Selection = {
  pickAgain: PickAgain;
  attempt?: AbortController;
};

const DOCUMENT_TYPES = ["application/pdf", "image/*"];

function fromWeb(picked: WebPickedAsset, fallbackName: string): UploadSource {
  return {
    uri: picked.uri,
    fileName: picked.name || fallbackName,
    mimeType: picked.mimeType,
    sizeBytes: picked.size,
    file: picked.file,
  };
}

function fromImage(asset: ImagePicker.ImagePickerAsset): UploadSource {
  return {
    uri: asset.uri,
    fileName: asset.fileName || "evidence.jpg",
    mimeType: asset.mimeType ?? null,
    sizeBytes: asset.fileSize ?? null,
  };
}

async function pickWeb(types: string, multiple: boolean, limit: number): Promise<UploadSource[]> {
  const files = multiple ? await pickFilesOnWeb(types) : [await pickFileOnWeb(types)];
  return (limit > 0 ? files.slice(0, limit) : files).flatMap(
    (file) => file ? [fromWeb(file, "evidence")] : [],
  );
}

async function pickGallery(multiple: boolean, limit = 0): Promise<UploadSource[]> {
  if (canPickOnWeb()) return pickWeb("image/*", multiple, limit);
  const result = await withSystemPicker(() => ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.8,
    ...(multiple ? { allowsMultipleSelection: true, selectionLimit: limit, orderedSelection: true } : {}),
  }));
  if (result.canceled) return [];
  return (limit > 0 ? result.assets.slice(0, limit) : result.assets).map(fromImage);
}

async function pickFiles(types: string[], multiple: boolean, limit = 0): Promise<UploadSource[]> {
  if (canPickOnWeb()) return pickWeb(types.join(","), multiple, limit);
  const result = await withSystemPicker(() => DocumentPicker.getDocumentAsync({
    type: types,
    copyToCacheDirectory: true,
    multiple,
  }));
  if (result.canceled) return [];
  return (limit > 0 ? result.assets.slice(0, limit) : result.assets).map((asset) => ({
    uri: asset.uri,
    fileName: asset.name,
    mimeType: asset.mimeType ?? null,
    sizeBytes: asset.size ?? null,
  }));
}

/** Each selection owns its retry key and any in-flight transport. */
export function useFileUpload(purpose: StoredFile["purpose"], { requireReady = false } = {}) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const counter = useRef(0);
  const selections = useRef(new Map<string, Selection>());
  const mounted = useRef(true);

  useEffect(() => {
    const current = selections.current;
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const selection of current.values()) selection.attempt?.abort();
      current.clear();
    };
  }, []);

  const patch = useCallback((key: string, next: Partial<UploadItem>) => {
    setItems((current) => current.map((item) => item.key === key ? { ...item, ...next } : item));
  }, []);

  const send = useCallback(async (item: UploadItem) => {
    const selection = selections.current.get(item.key);
    if (!selection || selection.attempt) return;
    const attempt = new AbortController();
    selection.attempt = attempt;
    // A big photo is made smaller first; the first byte sent moves it on.
    const shrinking = willShrinkPhoto(
      { uri: item.uri, name: item.fileName, mimeType: item.mimeType, size: item.sizeBytes, file: item.file },
      purpose,
    );
    patch(item.key, { stage: shrinking ? "preparing" : "uploading", progress: 0, error: null });

    try {
      const result = await uploadFile(item, purpose, (fraction) => {
        if (attempt.signal.aborted) return;
        patch(item.key, { progress: fraction, stage: fraction >= 1 ? "processing" : "uploading" });
      }, { signal: attempt.signal, requireReady });
      if (!selections.current.has(item.key)) return;

      if (result.ok && !attempt.signal.aborted) {
        patch(item.key, { stage: "stored", progress: 1, fileId: result.fileId, error: null });
      } else if (attempt.signal.aborted) {
        patch(item.key, { stage: "failed", error: "Upload cancelled. You can send this file again." });
      } else if (!result.ok) {
        patch(item.key, { stage: "failed", error: result.error, needsReplacement: uploadNeedsReplacement(result.code) });
      }
    } finally {
      selection.attempt = undefined;
    }
  }, [patch, purpose, requireReady]);

  const accept = useCallback(async (inputs: UploadSource[], pickAgain: PickAgain, replaceKey?: string) => {
    if (!mounted.current || !inputs.length) return;
    const added = inputs.map((source) => newUploadItem({ key: `up_${++counter.current}`, ...source }));
    if (replaceKey) selections.current.delete(replaceKey);
    for (const item of added) selections.current.set(item.key, { pickAgain });
    setItems((current) => replaceKey
      ? current.flatMap((item) => item.key === replaceKey ? added : [item])
      : [...current, ...added]);

    // Validate every pick immediately. In a batch, only valid selections join the send queue.
    const checked = await Promise.all(added.map(async (item) => {
      const sizeBytes = await resolveFileSize(item);
      if (!selections.current.has(item.key)) return null;
      const sized = { ...item, sizeBytes };
      // A photo that will be made smaller is weighed after shrinking, in `uploadFile`.
      const shrinks = willShrinkPhoto(
        { uri: item.uri, name: item.fileName, mimeType: item.mimeType, size: sizeBytes, file: item.file },
        purpose,
      );
      const failure = sizeBytes === 0 || !shrinks ? sizeFailure(sized, purpose) : null;
      if (failure) {
        patch(item.key, { sizeBytes, stage: "failed", error: failure.error, needsReplacement: true });
        return null;
      }
      patch(item.key, { sizeBytes });
      return sized;
    }));
    for (const item of checked) {
      if (item) await send(item);
    }
  }, [patch, purpose, send]);

  const capture = useCallback(async (): Promise<UploadSource[]> => {
    if (canPickOnWeb()) return pickWeb("image/*", false, 1);
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      if (mounted.current) {
        const item = newUploadItem({
          key: `up_${++counter.current}`, uri: "", fileName: "Camera", mimeType: null, sizeBytes: null,
        });
        setItems((current) => [...current, {
          ...item, stage: "failed",
          error: "GRIDGO needs camera access to photograph your work. Turn it on for this app in your phone's settings.",
        }]);
      }
      return [];
    }
    const result = await withSystemPicker(() => ImagePicker.launchCameraAsync({ quality: 0.8 }));
    return result.canceled ? [] : result.assets.map(fromImage);
  }, []);

  const takePhoto = useCallback(async () => accept(await capture(), capture), [accept, capture]);
  const addImage = useCallback((source: UploadSource) => accept([source], () => pickGallery(false)), [accept]);
  const pickImage = useCallback(async () => accept(await pickGallery(false), () => pickGallery(false)), [accept]);
  const pickImages = useCallback(async (limit = 0) => (
    accept(await pickGallery(true, limit), () => pickGallery(false))
  ), [accept]);
  const pickDocument = useCallback(async () => (
    accept(await pickFiles(DOCUMENT_TYPES, false), () => pickFiles(DOCUMENT_TYPES, false))
  ), [accept]);
  const pickDocuments = useCallback(async (limit = 0, types = DOCUMENT_TYPES) => (
    accept(await pickFiles(types, true, limit), () => pickFiles(types, false))
  ), [accept]);

  const retry = useCallback(async (key: string) => {
    const item = items.find((item) => item.key === key);
    if (item?.stage === "failed" && !item.needsReplacement) await send(item);
  }, [items, send]);

  const cancel = useCallback((key: string) => selections.current.get(key)?.attempt?.abort(), []);

  const remove = useCallback((key: string) => {
    cancel(key);
    selections.current.delete(key);
    setItems((current) => current.filter((item) => item.key !== key));
  }, [cancel]);

  const replace = useCallback(async (key: string) => {
    const selection = selections.current.get(key);
    if (!selection || selection.attempt) return;
    const inputs = await selection.pickAgain();
    if (selections.current.get(key) === selection) await accept(inputs, selection.pickAgain, key);
  }, [accept]);

  const markAttached = useCallback((key: string) => patch(key, { stage: "attached" }), [patch]);

  /** A refused attach keeps the file ID so filing again sends no bytes. */
  const noteAttachError = useCallback((key: string, error: string | null) => patch(key, { error }), [patch]);

  return {
    items,
    busy: isUploadBusy(items) || items.some((item) => item.stage === "idle"),
    addImage,
    takePhoto,
    pickImage,
    pickDocument,
    pickImages,
    pickDocuments,
    retry,
    cancel,
    remove,
    replace,
    markAttached,
    noteAttachError,
  };
}
