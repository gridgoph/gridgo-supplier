import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";

import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { stillSetupOwner } from "@/hooks/useSetupShop";
import { getShopPhotos, updateShopPhotos } from "@/lib/api";
import { ApiError, apiErrorCode } from "@/lib/apiErrors";
import { newUploadItem, uploadFile, uploadProgressLine } from "@/lib/files";
import { liveGeneration } from "@/lib/live";
import { HELD_READ_MAX_AGE_MS, PHOTO_LINK_MARGIN_MS } from "@/lib/photoLinks";
import { serverNow } from "@/lib/serverClock";
import { choosePhoto, discardPickedCopy, takePhoto } from "@/lib/pickFile";
import { needsFront, PHOTO_SLOTS, photoPatch, readAlbum, type Album, type PhotoDraft, type Slot } from "@/lib/shopPhotos";
import { useSession } from "@/store/session";
import { askConfirm, askPick } from "@/store/sheets";
import { useToasts } from "@/store/toasts";

export const photoLabel = { front: "Shopfront", inside: "Inside", work: "Your work" };

export function useShopPhotos(shopId: string) {
  const [album, setAlbum] = useState<Album | null>(null);
  const [draft, setDraft] = useState<PhotoDraft>({});
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [progress, setProgress] = useState("");
  const edits = useRef<PhotoDraft>({});
  const editedVersion = useRef<number | null>(null);
  // A rejected version is unusable even after Undo removes the last edit.
  const minimumVersion = useRef(0);
  const sequence = useRef(0);
  const focused = useRef(false);
  const savedGeneration = useRef<number | null>(null);
  const picking = useRef(false);
  const saving = useRef<AbortController | null>(null);
  const current = useCallback((generation: number) =>
    generation === liveGeneration() && stillSetupOwner(shopId), [shopId]);

  useEffect(() => () => {
    ++sequence.current;
    saving.current?.abort();
    for (const item of Object.values(edits.current)) if (item) void discardPickedCopy(item);
  }, []);

  const clearEdits = useCallback(() => {
    for (const item of Object.values(edits.current)) if (item) void discardPickedCopy(item);
    editedVersion.current = null;
    edits.current = {};
    setDraft(edits.current);
  }, []);

  const refresh = useCallback(async (discard?: PhotoDraft) => {
    const generation = liveGeneration();
    if (!focused.current || saving.current || !current(generation)) return;
    const ticket = ++sequence.current;
    try {
      const next = readAlbum(await getShopPhotos(), shopId);
      if (ticket !== sequence.current || !current(generation)) return;
      if (next.version < minimumVersion.current) {
        setError("Couldn’t refresh your shop photos. Try again.");
        return;
      }
      minimumVersion.current = next.version;
      // Only discard the exact draft the owner chose to replace, after a valid read.
      if (discard === edits.current) clearEdits();
      setAlbum(next);
      const conflict = editedVersion.current !== null && editedVersion.current !== next.version;
      setStale(conflict);
      if (conflict || editedVersion.current === null) setError("");
    } catch (err) {
      if (ticket !== sequence.current || !current(generation)) return;
      if (err instanceof ApiError && [403, 404].includes(err.status)) {
        setAlbum(null);
        setError("Shop photos aren’t available for this account.");
        void useSession.getState().refresh();
      } else setError("Couldn’t refresh your shop photos. Check your connection and try again.");
    }
  }, [clearEdits, current, shopId]);
  const load = useCallback(() => refresh(), [refresh]);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    const saved = savedGeneration.current;
    savedGeneration.current = null;
    if (saved !== null && current(saved)) router.back();
    else void load();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void load();
    });
    return () => {
      focused.current = false;
      ++sequence.current;
      sub.remove();
    };
  }, [current, load]));
  useLiveRefresh(["catalog", "identity", "settings"], load);

  // The album route alone can renew these links. Never request a generic file URL.
  useEffect(() => {
    if (!album?.photos.length) return;
    const expiries = album.photos.map((p) => Date.parse(p.downloadUrlExpiresAt ?? "")).filter(Number.isFinite);
    const delay = Math.min(HELD_READ_MAX_AGE_MS, ...expiries.map((at) => at - serverNow().getTime() - PHOTO_LINK_MARGIN_MS));
    const timer = setTimeout(() => void load(), Math.max(15000, delay));
    return () => clearTimeout(timer);
  }, [album, load]);

  function change(slot: Slot, item: PhotoDraft[Slot]) {
    if (!album || !focused.current || saving.current || !stillSetupOwner(shopId)) return;
    if (item !== undefined && stale) return;
    const previous = edits.current[slot];
    if (previous) void discardPickedCopy(previous);
    const next = { ...edits.current, [slot]: item };
    if (item === undefined) delete next[slot];
    edits.current = next;
    if (!Object.keys(next).length) {
      editedVersion.current = null;
    } else editedVersion.current ??= album.version;
    setStale((editedVersion.current ?? album.version) < minimumVersion.current);
    setDraft(next);
    setError("");
  }

  async function pick(slot: Slot) {
    const generation = liveGeneration();
    if (!album || stale || album.version < minimumVersion.current || !focused.current ||
        !current(generation) || picking.current || saving.current) return;
    const startingDraft = edits.current;
    picking.current = true;
    try {
      const choice = Platform.OS === "web" ? "library" : await askPick({
        title: photoLabel[slot], selected: null,
        options: [{ value: "camera", label: "Take a photo" }, { value: "library", label: "Choose from photos" }],
      });
      if (!choice || !focused.current || !current(generation)) return;
      const result = await (choice === "camera" ? takePhoto() : choosePhoto());
      if (!current(generation) || !focused.current || startingDraft !== edits.current) {
        if (result.ok) void discardPickedCopy(result.document);
        return;
      }
      if (result.ok) change(slot, newUploadItem({ key: slot, ...result.document }));
      else if (!result.cancelled) setError("Allow camera access in Settings or choose a photo from your library.");
    } catch {
      if (current(generation)) setError("Couldn’t open the photo. Choose another picture.");
    } finally {
      picking.current = false;
    }
  }

  async function save() {
    const generation = liveGeneration();
    if (!album || !focused.current || !current(generation) || saving.current || picking.current ||
        stale || !Object.keys(draft).length || needsFront(album, draft)) return;
    if (Object.values(draft).includes(null)) {
      const confirmed = await askConfirm({
        question: "Remove the selected shop photos?",
        consequence: "This also removes any approved versions from the map.",
        confirmLabel: "Remove and save", cancelLabel: "Keep editing", destructive: true,
      });
      if (!confirmed || !focused.current || !current(generation) || saving.current || picking.current) return;
    }
    // A picker or a removal prompt may outlive the version it was opened on.
    if (draft !== edits.current || editedVersion.current !== album.version || album.version < minimumVersion.current) return;
    ++sequence.current;
    const controller = new AbortController();
    saving.current = controller;
    const active = () => current(generation) && !controller.signal.aborted;
    setError("");
    const next = { ...draft };
    try {
      const uploads = PHOTO_SLOTS.filter((slot) => draft[slot] && !draft[slot]?.fileId);
      for (const [index, slot] of uploads.entries()) {
        const item = draft[slot]!;
        setProgress(uploadProgressLine(index, uploads.length, null));
        const result = await uploadFile(item, "shop_photo", (fraction) => {
          if (active()) setProgress(uploadProgressLine(index, uploads.length, fraction));
        }, { signal: controller.signal });
        if (!active()) return;
        if (!result.ok) {
          setError(photoLabel[slot] + " — " + result.error);
          return;
        }
        next[slot] = { ...item, fileId: result.fileId };
        edits.current = { ...next };
        setDraft(edits.current);
      }
      setProgress("Saving photos…");
      const saved = readAlbum(await updateShopPhotos(photoPatch(album, next)), shopId);
      if (!active()) return;
      if (saved.version <= album.version) throw new Error("Invalid saved album version");
      minimumVersion.current = saved.version;
      setAlbum(saved);
      clearEdits();
      useToasts.getState().show({
        id: "shop-photos-" + saved.version, title: "Shop photos saved",
        body: Object.values(next).some(Boolean) ? "GRIDGO will check your new photos before they appear on the map." : "Selected photos removed.",
      });
      if (focused.current) router.back();
      else savedGeneration.current = generation;
    } catch (err) {
      if (!active()) return;
      const code = apiErrorCode(err);
      if (code === "shop_photos_stale") {
        minimumVersion.current = album.version + 1;
        setStale(true);
      } else if (code === "file_not_found") setError("A photo is no longer available. Choose the new photos again.");
      else if (code === "shop_front_required") setError("Add a shopfront photo first, or remove all photos.");
      else setError("Couldn’t save your photos. Check your connection and try again.");
    } finally {
      saving.current = null;
      setProgress("");
    }
  }

  function reload() {
    void refresh(edits.current);
  }

  return { album, draft, progress, error, stale, pick, change, save, reload, load };
}
