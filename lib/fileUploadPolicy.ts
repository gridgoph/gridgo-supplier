import { getInfoAsync } from "expo-file-system/legacy";
import { Platform } from "react-native";

import type { StoredFile } from "@/lib/api";

export const MIB = 1024 * 1024;
export const MAX_PROOF_BYTES = 200 * MIB;

// gridgo-api docs/STORAGE_API.md and PURPOSE_POLICIES in src/attachments.js.
const PURPOSE_LIMIT_MIB: Record<StoredFile["purpose"], number> = {
  artwork: 200,
  mockup: 20,
  fulfilment_proof: 200,
  production_photo: 200,
  finished_product_photo: 200,
  packing_photo: 200,
  delivery_photo: 20,
  service_image: 20,
  verification_document: 20,
  catalog_item_photo: 15,
  supplier_payout_qr: 5,
  supplier_invoice: 15,
  support_chat_image: 15,
  shop_team_photo: 5,
  product_setup: 20,
  supplier_shop_image: 15,
  shop_payment_receipt: 15,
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

function formatMiB(bytes: number): string {
  return `${Number((bytes / MIB).toFixed(2))} MiB`;
}

export function tooLargeMessage(sizeBytes: number, maxBytes = MAX_PROOF_BYTES): string {
  const size = formatMiB(sizeBytes);
  const limit = formatMiB(maxBytes);
  if (size === limit && sizeBytes > maxBytes) {
    const difference = sizeBytes - maxBytes;
    return `This file is ${difference} ${difference === 1 ? "byte" : "bytes"} over the ${limit} limit.`;
  }
  return `This file is ${size}. The limit for this upload is ${limit}.`;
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
  const maxBytes = (purpose === "artwork" && isDocx ? 16 : PURPOSE_LIMIT_MIB[purpose]) * MIB;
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
