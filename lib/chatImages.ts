import { Platform } from "react-native";

import { withSystemPicker } from "@/lib/sharedDevice";
import * as api from "@/lib/api";
import { ApiError } from "@/lib/apiErrors";
import { preparePhoto } from "@/lib/photoCompress";

export const SUPPORT_CHAT_IMAGE_PURPOSE = "support_chat_image" as const;
export const SUPPORT_CHAT_IMAGE_MAX_BYTES = 15 * 1024 * 1024;
export const SUPPORT_CHAT_IMAGE_MAX_COUNT = 4;

export function validateChatImageAsset(asset: {
  name?: string | null;
  mimeType?: string | null;
  size?: number | null;
}): string | null {
  const type = asset.mimeType === "image/jpg" ? "image/jpeg" : (asset.mimeType || "");
  const name = String(asset.name || "").toLowerCase();
  const extensionOk = [".jpg", ".jpeg", ".png", ".webp"].some((ext) => name.endsWith(ext));
  const typeOk = ["image/jpeg", "image/png", "image/webp"].includes(type);
  if (!typeOk && !extensionOk) return "Choose a JPEG, PNG, or WebP photo.";
  if (asset.size === 0) return "That file is empty.";
  if (typeof asset.size === "number" && asset.size > SUPPORT_CHAT_IMAGE_MAX_BYTES) {
    return "Photos can be up to 15 MB.";
  }
  return null;
}

export async function pickChatImages(): Promise<Array<{
  uri: string;
  name: string;
  mimeType: string;
  size: number | null;
}>> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ImagePicker = require("expo-image-picker") as {
    launchImageLibraryAsync: (options: Record<string, unknown>) => Promise<{
      canceled: boolean;
      assets?: Array<{ uri: string; fileName?: string | null; mimeType?: string | null; fileSize?: number | null }>;
    }>;
  };
  const picked = await withSystemPicker(() => ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    quality: 0.9,
  }));
  if (picked.canceled || !picked.assets?.length) return [];
  return picked.assets.map((asset, index) => ({
    uri: asset.uri,
    name: asset.fileName || `photo-${index + 1}.jpg`,
    mimeType: asset.mimeType || "image/jpeg",
    size: asset.fileSize ?? null,
  }));
}

/** One photo from the camera, or none when the shop backs out. */
export async function takeChatPhoto(): Promise<Array<{
  uri: string;
  name: string;
  mimeType: string;
  size: number | null;
}>> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ImagePicker = require("expo-image-picker") as {
    requestCameraPermissionsAsync: () => Promise<{ granted: boolean }>;
    launchCameraAsync: (options: Record<string, unknown>) => Promise<{
      canceled: boolean;
      assets?: Array<{ uri: string; fileName?: string | null; mimeType?: string | null; fileSize?: number | null }>;
    }>;
  };
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    throw new Error("GRIDGO needs camera access to take a photo. Turn it on for this app in your phone's settings, or choose a screenshot instead.");
  }
  const taken = await withSystemPicker(() => ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.9 }));
  const asset = taken.canceled ? null : taken.assets?.[0];
  if (!asset) return [];
  return [{
    uri: asset.uri,
    name: asset.fileName || "photo.jpg",
    mimeType: asset.mimeType || "image/jpeg",
    size: asset.fileSize ?? null,
  }];
}

type ChatUpload = { uri: string; name: string; mimeType: string; size?: number | null };

/** Bytes sent so far, 0–1. Reaching 1 means GRIDGO is now checking the file. */
export type ChatUploadProgress = (fraction: number) => void;

/**
 * The line under the send button while photos go up: which one, and how far.
 * Never "100%" — once every byte is out GRIDGO is checking the file.
 */
export function chatUploadLine(index: number, count: number, fraction: number | null, noun = "photo"): string {
  const which = count > 1 ? `${noun} ${index + 1} of ${count}` : noun;
  if (fraction == null) return `Preparing ${which}…`;
  if (fraction >= 1) return `Checking ${which}…`;
  return `Sending ${which} · ${Math.min(99, Math.max(0, Math.floor(fraction * 100)))}%`;
}

/** Sends one file to `POST /files`. Rejects only when it never reached GRIDGO. */
async function postChatFile(
  asset: ChatUpload,
  purpose: string,
  noun: string,
  onProgress?: ChatUploadProgress,
): Promise<{ status: number; data: { file?: { fileId?: unknown }; error?: unknown } | null }> {
  // A big camera photo is made smaller first (`lib/photoPlan.ts`); a PDF is not.
  const shrunk = await preparePhoto({ ...asset, size: asset.size ?? null }, purpose);
  asset = { ...asset, uri: shrunk.uri, name: shrunk.name, mimeType: shrunk.mimeType ?? asset.mimeType };
  const token = await api.getAuthToken();
  if (!token) throw new Error(`Sign in again to send this ${noun}.`);
  const form = new FormData();
  form.append("purpose", purpose);
  if (Platform.OS === "web") {
    const photo = await fetch(asset.uri);
    form.append("file", await photo.blob(), asset.name);
  } else {
    form.append("file", {
      uri: asset.uri,
      name: asset.name,
      type: asset.mimeType,
    } as unknown as Blob);
  }
  // The shop-phone turn this upload belongs to (report F315793B).
  const turn = api.currentWorkerToken();
  // Expo 57's fetch rejects React Native's URI form parts; XHR streams them.
  const response = await new Promise<{ status: number; text: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${api.getApiBase()}/files`);
    xhr.setRequestHeader("Accept", "application/json");
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    if (turn) xhr.setRequestHeader("X-GRIDGO-Worker-Token", turn);
    xhr.setRequestHeader("X-GRIDGO-Role", "supplier");
    if (onProgress && xhr.upload) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
      };
    }
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
    xhr.onerror = () => reject(new Error(`That ${noun} did not reach GRIDGO. Try again.`));
    xhr.ontimeout = () => reject(new Error(`That ${noun} took too long to send. Try again.`));
    xhr.onabort = () => reject(new Error(`The ${noun} upload was cancelled. Try again.`));
    xhr.send(form);
  });
  let data: { file?: { fileId?: unknown }; error?: unknown } | null = null;
  try {
    data = JSON.parse(response.text) as typeof data;
  } catch {
    // A malformed response cannot confirm storage.
  }
  // Uploads bypass `request`: an ended, reset or removed turn still goes back to the picker.
  if (response.status >= 400 && turn) api.noteWorkerRefusal(new api.ApiError(response.status, data), turn);
  return { status: response.status, data };
}

export async function uploadChatImage(
  asset: ChatUpload,
  // Operations chat by default; the pick-up chat with a rider names its own.
  purpose: string = SUPPORT_CHAT_IMAGE_PURPOSE,
  onProgress?: ChatUploadProgress,
): Promise<string> {
  const { status, data } = await postChatFile(asset, purpose, "photo", onProgress);
  if (status !== 201 || typeof data?.file?.fileId !== "string" || !data.file.fileId) {
    throw new Error("That photo did not reach GRIDGO. Try again.");
  }
  return data.file.fileId;
}

/**
 * A photo or a PDF for the conversation with the client. A refusal keeps
 * GRIDGO's code (`ApiError`), because "too large", "not a PDF" and "could not
 * clean this photo" each need their own sentence (`clientChatSendError`).
 */
export async function uploadChatFile(asset: ChatUpload, purpose: string, onProgress?: ChatUploadProgress): Promise<string> {
  const { status, data } = await postChatFile(asset, purpose, "file", onProgress);
  if (status === 201 && typeof data?.file?.fileId === "string" && data.file.fileId) return data.file.fileId;
  if (status >= 400 && status < 500) throw new ApiError(status, data);
  throw new Error("That file did not reach GRIDGO. Try again.");
}
