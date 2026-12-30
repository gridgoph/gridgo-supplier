import { appHeaders } from "@/lib/appIdentity";
import { getRandomBytes, randomUUID } from "expo-crypto";
import { Platform } from "react-native";

import { shopHeaders } from "@/lib/shopContext";
import * as api from "@/lib/api";
import { sendMultipart, TRANSFER_MESSAGES, type TransferCode } from "@/lib/fileTransfer";
import { resolveFileSize, sizeFailure, tooLargeMessage, type UploadSource } from "@/lib/fileUploadPolicy";
import { liveGeneration } from "@/lib/live";
import { preparePhoto } from "@/lib/photoCompress";

export { MAX_PROOF_BYTES, tooLargeMessage } from "@/lib/fileUploadPolicy";

/**
 * Uploading a file to GRIDGO, told truthfully.
 *
 * Two things have to happen and they are not the same thing: the bytes leave
 * the phone, then the API confirms MinIO stored them and returns a `fileId`.
 * A matching replay confirms the same stored file after a lost response.
 *
 * See `docs/STORAGE_API.md` in gridgo-api for the contract this implements.
 */

export type UploadStage =
  | "idle"
  | "preparing"
  | "uploading"
  | "processing"
  | "stored"
  | "attached"
  | "failed";

export type UploadItem = UploadSource & {
  /** Local row identity. */
  key: string;
  /** Idempotency key for the selected file, reused on retry. */
  uploadKey?: string;
  stage: UploadStage;
  progress: number;
  /** Set only once the server confirms storage. */
  fileId: string | null;
  error: string | null;
  /** The selected bytes need replacing before they can be sent. */
  needsReplacement?: boolean;
};

const generatedKeys = new WeakMap<UploadSource, string>();

export function uploadKeyFor(source: UploadSource & { uploadKey?: string }): string {
  if (source.uploadKey) return source.uploadKey;
  const existing = generatedKeys.get(source);
  if (existing) return existing;
  // The LAN development web app can use getRandomValues, even on HTTP.
  const key = Platform.OS === "web"
    ? Array.from(getRandomBytes(16), (byte) => byte.toString(16).padStart(2, "0")).join("")
    : randomUUID();
  generatedKeys.set(source, key);
  return key;
}

export function newUploadItem(input: UploadSource & { key: string; uploadKey?: string }): UploadItem {
  return { ...input, uploadKey: uploadKeyFor(input), stage: "idle", progress: 0, fileId: null, error: null };
}

export function isUploadBusy(items: UploadItem[]): boolean {
  return items.some((i) => i.stage === "preparing" || i.stage === "uploading" || i.stage === "processing");
}

/** Files GRIDGO has confirmed it stored. Anything else does not count. */
export function storedUploads(items: UploadItem[]): UploadItem[] {
  return items.filter((i) => (i.stage === "stored" || i.stage === "attached") && i.fileId);
}

const PROOF_IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/pjpeg", "image/png", "image/webp"]);
const PROOF_IMAGE_EXT = /\.(jpe?g|png|webp)$/i;

/**
 * Whether this upload is a photograph the shop should see as pixels.
 *
 * GRIDGO stores JPEG, PNG, WebP and PDF as evidence. A PDF is a document, not a
 * broken image — an explicit MIME type wins. A missing or generic
 * application/octet-stream type falls back to the filename extension.
 */
export function isProofImage(item: { mimeType: string | null; fileName: string }): boolean {
  const mime = (item.mimeType ?? "").toLowerCase().split(";")[0].trim();
  if (mime === "application/pdf") return false;
  if (mime && mime !== "application/octet-stream") return PROOF_IMAGE_TYPES.has(mime);
  return PROOF_IMAGE_EXT.test(item.fileName);
}

/** The type a non-photo proof shows, so a PDF is never a blank plate. */
export function proofDocumentKind(item: { mimeType: string | null; fileName: string }): string {
  const mime = (item.mimeType ?? "").toLowerCase().split(";")[0].trim();
  if (mime === "application/pdf" || item.fileName.toLowerCase().endsWith(".pdf")) return "PDF";
  return "File";
}

/**
 * One line saying where an upload has actually got to. A proof is *filed*
 * against a part of the payout; a progress photo is only *sent* to the job.
 */
export function uploadStageLabel(item: UploadItem, wording: "proof" | "photo" = "proof"): string {
  switch (item.stage) {
    case "preparing":
      return "Preparing photo…";
    case "uploading":
      return `Sending ${Math.floor(item.progress * 100)}%`;
    case "processing":
      return "Checking file…";
    case "stored":
      return wording === "photo" ? "Saved. Ready to send to the job" : "Saved. Ready to file";
    case "attached":
      return wording === "photo" ? "On the job" : "Filed with GRIDGO";
    case "failed":
      return item.error ?? "Not saved";
    default:
      return "Ready to send";
  }
}

/** Every documented failure, mapped to a fix the shop can act on. */
const UPLOAD_MESSAGES: Record<string, string> = {
  invalid_file_purpose: "GRIDGO rejected this upload. Reopen the job and try again.",
  invalid_multipart: "The file did not arrive intact. Choose it again and resend.",
  unexpected_form_field: "GRIDGO rejected this upload. Reopen the job and try again.",
  file_required: "No file reached GRIDGO. Choose the file again.",
  file_empty: "That file is empty. Pick or retake it, then send it again.",
  filename_required:
    "That file has no name GRIDGO can read. Save it with a name ending in .jpg, .png or .pdf and try again.",
  file_too_large: "That file is over GRIDGO's size limit. Export it smaller and send it again.",
  upload_in_progress: "GRIDGO is still checking this file. Wait a moment, then try again.",
  idempotency_key_conflict: "This file changed since the first try. Choose it again.",
  idempotency_file_unavailable: "The previous upload is no longer available. Choose the file again.",
  request_body_too_large: "That request was too large. Try again with a smaller file.",
  multipart_required: "The file did not arrive intact. Choose it again and resend.",
  content_type_not_allowed:
    "GRIDGO stores JPEG, PNG, WebP and PDF. Export the evidence in one of those and try again.",
  purpose_media_type_not_allowed:
    "That file type is not accepted as evidence. Send a JPEG, PNG, WebP or PDF.",
  file_type_mismatch:
    "The file's name and its contents disagree, so GRIDGO cannot trust it. Export it again from your design app.",
  heic_not_supported:
    "iPhone HEIC photos are not supported. Set your camera to Most Compatible, or export the shot as JPEG.",
  invalid_milestone_code:
    "That part of the job does not take your evidence. Close this and pick one of the parts listed on the job.",
  milestone_not_found:
    "That part of the job is no longer there. Pull down to refresh and try again.",
  file_not_ready: "That upload did not finish. Send the file again.",
  proof_limit_reached:
    "This part already has 50 photos, the most GRIDGO keeps. Message the GRIDGO Team if they need more.",
  file_already_attached:
    "That file already backs another part of the job. Take a new photo for this one.",
  file_not_found: "GRIDGO no longer has that file. Send it again.",
  order_not_found: "This job is no longer on your floor. It may have been rematched.",
  storage_object_missing: "GRIDGO lost track of that file. Send it again.",
  storage_object_mismatch: "That file arrived damaged. Send it again.",
  forbidden:
    "This part of the job is not yours to evidence — the rider files the delivery. Open the job to see what is waiting on you.",
  minio_unavailable:
    "GRIDGO's file storage is not responding. Nothing was lost — try sending the file again in a moment.",
  storage_initializing:
    "GRIDGO's file storage is still starting up. Wait a few seconds and send the file again.",
  packing_photo_upload_not_allowed: "This job has moved past packing. Refresh the job to see its latest step.",
  production_photo_upload_not_allowed:
    "This job has moved past production, so it no longer takes progress photos. Its latest step is on the job.",
};

/** A progress photo is a picture: the proof wording offers a PDF it would refuse. */
const PHOTO_ONLY_MESSAGES: Record<string, string> = {
  content_type_not_allowed:
    "A progress photo has to be a JPEG, PNG or WebP picture. Take the photo again, or choose one from your gallery.",
  purpose_media_type_not_allowed:
    "A progress photo has to be a JPEG, PNG or WebP picture — a PDF does not count. Take a photo of the work instead.",
};

export type UploadResult =
  | { ok: true; fileId: string }
  | { ok: false; error: string; code?: string; maxBytes?: number };

export function uploadNeedsReplacement(code?: string): boolean {
  return code === "file_too_large" || code === "request_body_too_large"
    || code === "upload_request_too_large" || code === "file_empty" || code === "file_unreadable"
    || code === "idempotency_key_conflict" || code === "idempotency_file_unavailable";
}

/**
 * The line under a running photo upload: which one, and how far.
 * Never "100%" — once every byte is out GRIDGO is checking the file.
 */
export function uploadProgressLine(index: number, count: number, fraction: number | null, noun = "photo"): string {
  const which = count > 1 ? `${noun} ${index + 1} of ${count}` : noun;
  if (fraction == null) return `Preparing ${which}…`;
  if (fraction >= 1) return `Checking ${which}…`;
  return `Sending ${which} · ${Math.min(99, Math.max(0, Math.floor(fraction * 100)))}%`;
}

function transferFailure(code: TransferCode): UploadResult {
  return { ok: false, code, error: TRANSFER_MESSAGES[code] };
}

/** Stream native device URIs without reading the file into JavaScript. */
export async function uploadFile(
  item: UploadItem,
  purpose: api.StoredFile["purpose"],
  onProgress: (fraction: number) => void,
  { signal, requireReady = false }: { signal?: AbortSignal; requireReady?: boolean } = {},
): Promise<UploadResult> {
  // Capture the shared-phone turn before stat, token refresh or retry can yield.
  const turn = api.currentWorkerToken();
  const generation = liveGeneration();
  const stopped = () => signal?.aborted || turn !== api.currentWorkerToken() || generation !== liveGeneration();
  const uploadKey = uploadKeyFor(item);

  try {
    if (stopped()) return transferFailure("upload_cancelled");
    let file = item.file;
    if (!file && Platform.OS === "web") {
      // Restored verification documents may only have a browser object URL.
      const blob = await fetch(item.uri, { signal })
        .then((response) => response.ok ? response.blob() : null)
        .catch(() => null);
      if (stopped()) return transferFailure("upload_cancelled");
      if (!blob) return { ok: false, code: "file_unreadable", error: "Choose this file again to send it." };
      file = new File([blob], item.fileName, { type: item.mimeType || blob.type });
    }
    // A big camera photo is made smaller first (`lib/photoPlan.ts`); the
    // same smaller copy is reused by a retry, so the key still names one file.
    let source: UploadSource = item;
    if (!file) {
      const shrunk = await preparePhoto(
        { uri: item.uri, name: item.fileName, mimeType: item.mimeType, size: item.sizeBytes },
        purpose,
      );
      if (stopped()) return transferFailure("upload_cancelled");
      if (shrunk.uri !== item.uri) {
        source = { ...item, uri: shrunk.uri, fileName: shrunk.name, mimeType: shrunk.mimeType, sizeBytes: shrunk.size };
      }
    }
    const sizeBytes = await resolveFileSize({ ...source, file });
    const invalid = sizeFailure({ ...source, file, sizeBytes }, purpose);
    if (stopped()) return transferFailure("upload_cancelled");
    if (invalid) return invalid;
    if (sizeBytes == null) return transferFailure("upload_network_error");

    const url = `${api.getApiBase()}/files`;
    for (let attempt = 0; ; attempt++) {
      const token = await api.getAuthToken();
      if (stopped()) return transferFailure("upload_cancelled");
      if (!token) return { ok: false, error: "Your session ended. Sign in again to send this file." };

      const response = await sendMultipart({
        source: { ...source, file, sizeBytes },
        url,
        purpose,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "Idempotency-Key": uploadKey,
          ...(purpose === "shop_photo" || (requireReady && purpose === "catalog_item_photo")
            ? { "X-GRIDGO-Role": "supplier" } : {}),
          ...workerHeader(turn),
          ...appHeaders(),
          ...shopHeaders(),
        },
        onProgress,
        signal,
      });
      if (typeof response === "string") return transferFailure(response);

      const { status } = response;
      const body = parseJson(response.text);
      noteRefusal(status, body, turn);
      if (status === 201 || status === 200) {
        if (stopped()) return transferFailure("upload_cancelled");
        const fileId = readFileId(body, status === 200 || requireReady ? purpose : undefined);
        if (fileId) return { ok: true, fileId };
        return { ok: false, error: "GRIDGO did not confirm it saved the file. Try again." };
      }

      const code = typeof body?.error === "string" ? body.error : undefined;
      if (status === 409 && code === "upload_in_progress" && attempt === 0 && !stopped()) {
        onProgress(1);
        await waitForRetry(response.retryAfter, signal);
        if (stopped()) return transferFailure("upload_cancelled");
        onProgress(0);
        continue;
      }
      if (status === 413) {
        const maxBytes = body?.maxBytes;
        if (typeof maxBytes === "number" && Number.isSafeInteger(maxBytes) && maxBytes > 0) {
          return { ok: false, code: "file_too_large", maxBytes, error: tooLargeMessage(sizeBytes, maxBytes) };
        }
        if (!code) {
          return {
            ok: false,
            code: "upload_request_too_large",
            error: "This file is too large for the upload connection. Choose a smaller file.",
          };
        }
      }
      if (status === 524) return transferFailure("upload_check_timeout");
      return { ok: false, error: messageFor(body, status, purpose), code };
    }
  } catch {
    return transferFailure(stopped() ? "upload_cancelled" : "upload_network_error");
  }
}

function waitForRetry(header: string | null | undefined, signal?: AbortSignal): Promise<void> {
  const value = header?.trim() ?? "";
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(done, Number.isFinite(ms) ? Math.max(ms, 0) : 1000);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    signal?.addEventListener("abort", done, { once: true });
  });
}

/** Turn a file-route failure into a sentence naming the fix. */
export function messageFor(
  body: Record<string, unknown> | null,
  status: number,
  purpose?: api.StoredFile["purpose"],
): string {
  const code = typeof body?.error === "string" ? body.error : "";
  if (purpose === "shop_photo") {
    if (status === 415 || status === 422) return "Choose a still JPEG, PNG or WebP photo up to 15 MiB.";
    if (status === 403 || status === 404) return "Shop photos aren’t available for this account.";
  }
  const known = (["production_photo", "finished_product_photo", "packing_photo"].includes(purpose ?? "") ? PHOTO_ONLY_MESSAGES[code] : undefined) ?? UPLOAD_MESSAGES[code];
  if (known) return known;
  if (status === 401) return "Your session ended. Sign in again to send this file.";
  if (status >= 500) return "GRIDGO could not handle this file. Try again in a moment.";
  return "GRIDGO could not accept this file. Try again, or send a different export.";
}

function workerHeader(turn: string | null): Record<string, string> {
  return turn ? { "X-GRIDGO-Worker-Token": turn } : {};
}

/**
 * Uploads bypass `request`, so a worker refusal is handed to the same session
 * boundary here: an ended, reset or removed turn goes back to the picker
 * rather than leaving the old worker on screen retrying a dead token.
 */
function noteRefusal(status: number, body: Record<string, unknown> | null, turn: string | null): void {
  if (status < 400 || !turn) return;
  api.noteWorkerRefusal(new api.ApiError(status, body), turn);
}

function parseJson(text: string | undefined): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function readFileId(body: Record<string, unknown> | null, expectedPurpose?: api.StoredFile["purpose"]): string | null {
  if (typeof body?.file !== "object" || !body.file) return null;
  const file = body.file as Partial<api.StoredFile>;
  if (expectedPurpose && (file.purpose !== expectedPurpose || file.state !== "ready")) return null;
  return typeof file.fileId === "string" && file.fileId ? file.fileId : null;
}

export type StorageAvailability = "checking" | "available" | "unavailable";

/**
 * Whether GRIDGO can store files right now.
 *
 * A build without file support omits `storage` from `/health` entirely, so a
 * missing field is treated as unavailable rather than assumed to work.
 */
export async function probeStorage(): Promise<StorageAvailability> {
  try {
    const result = await api.health();
    const status = result.storage?.status;
    if (status === "available") return "available";
    if (status === "checking" || status === "initializing") return "checking";
    return "unavailable";
  } catch {
    return "unavailable";
  }
}
