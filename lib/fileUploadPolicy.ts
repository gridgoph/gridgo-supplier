import { getInfoAsync } from "expo-file-system/legacy";
import { Platform } from "react-native";

import type { StoredFile } from "@/lib/api";

export const MIB = 1024 * 1024;
// Match the API's 100 MB policy, reserving 1 MB of the request for multipart framing.
export const MAX_PROOF_BYTES = 99_000_000;

const MB = 1_000_000;

// gridgo-api docs/STORAGE_API.md and PURPOSE_POLICIES in src/attachments.js.
const PURPOSE_LIMIT_BYTES: Record<StoredFile["purpose"], number> = {
  artwork: MAX_PROOF_BYTES,
  mockup: 20 * MIB,
  fulfilment_proof: MAX_PROOF_BYTES,
  production_photo: MAX_PROOF_BYTES,
  finished_product_photo: MAX_PROOF_BYTES,
  packing_photo: MAX_PROOF_BYTES,
  delivery_photo: 20 * MIB,
  service_image: 20 * MIB,
  verification_document: 20 * MIB,
  catalog_item_photo: 15 * MIB,
  supplier_payout_qr: 5 * MIB,
  supplier_invoice: 15 * MIB,
  support_chat_image: 15 * MIB,
  shop_team_photo: 5 * MIB,
  product_setup: 20 * MIB,
  shop_photo: 15 * MIB,
  supplier_shop_image: 15 * MIB,
  shop_payment_receipt: 15 * MIB,
};

export type UploadSource = {
  uri: string;
  fileName: string;
  mimeType: string | null;
  sizeBytes: number | null;
  file?: File;
};

export type FileSizeFailure = {
  ok: false;
  code: "file_too_large" | "file_empty" | "file_unreadable";
  error: string;
  maxBytes?: number;
};

export function tooLargeMessage(sizeBytes: number, maxBytes = MAX_PROOF_BYTES): string {
  const usesMB = maxBytes === MAX_PROOF_BYTES;
  const unit = usesMB ? "MB" : "MiB";
  const size = Number((sizeBytes / (usesMB ? MB : MIB)).toFixed(2));
  const max = usesMB ? 100 : Number((maxBytes / MIB).toFixed(2));
  if (size <= max && sizeBytes > maxBytes) {
    const difference = sizeBytes - maxBytes;
    return `This file is ${difference.toLocaleString("en")} ${difference === 1 ? "byte" : "bytes"} over the ${max} ${unit} limit.`;
  }
  return `This file is ${size} ${unit}. The limit for this upload is ${max} ${unit}.`;
}

export function sizeFailure(
  source: UploadSource,
  purpose: StoredFile["purpose"],
): FileSizeFailure | null {
  const size = source.file?.size ?? source.sizeBytes;
  if (size === 0) {
    return { ok: false, code: "file_empty", error: "This file is empty. Choose another file." };
  }
  if (size == null || !Number.isSafeInteger(size) || size < 0) {
    return {
      ok: false, code: "file_unreadable", error: "This file could not be read. Choose it again or choose another file.",
    };
  }
  const isDocx = /\.docx$/i.test(source.fileName)
    || source.mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const maxBytes = purpose === "artwork" && isDocx ? 16 * MIB : PURPOSE_LIMIT_BYTES[purpose];
  if (size > maxBytes) {
    return { ok: false, code: "file_too_large", error: tooLargeMessage(size, maxBytes), maxBytes };
  }
  return null;
}

/** Use the actual browser File. On native, stat the local URI if no size was reported. */
export async function resolveFileSize(source: UploadSource): Promise<number | null> {
  const size = source.file?.size ?? source.sizeBytes;
  if (size != null && Number.isSafeInteger(size) && size >= 0) return size;
  if (Platform.OS === "web") return null;
  const info = await getInfoAsync(source.uri).catch(() => null);
  return info?.exists && !info.isDirectory ? info.size : null;
}
