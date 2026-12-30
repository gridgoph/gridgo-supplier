/**
 * Which uploads are made smaller on the phone before they are sent, and how
 * far. Pure, so it can be tested; `lib/photoCompress.ts` does the work.
 *
 * The same plan as gridgo-client `lib/upload/policy.ts`: a long edge of
 * 2048 px at JPEG 0.8 keeps a receipt, a payout QR or a production photo
 * readable and turns a 3–8 MB camera photo into well under a megabyte.
 * Verification papers keep more pixels for small print.
 *
 * Artwork and mockups are never touched: they are what gets printed. Neither
 * are product setup files (die-lines and templates GRIDGO builds a product
 * from), PDFs or other documents — only photos are re-encoded. A PNG stays a
 * PNG: JPEG has no transparency, so a clear logo or QR background would turn
 * black.
 */

const PHOTO_PURPOSES: Record<string, number> = {
  production_photo: 2048,
  finished_product_photo: 2048,
  packing_photo: 2048,
  fulfilment_proof: 2048,
  supplier_invoice: 2048,
  catalog_item_photo: 2048,
  service_image: 2048,
  shop_photo: 1200,
  supplier_shop_image: 2048,
  shop_team_photo: 2048,
  supplier_payout_qr: 2048,
  shop_payment_receipt: 2048,
  support_chat_image: 2048,
  pickup_chat_image: 2048,
  client_shop_chat_attachment: 2048,
  verification_document: 2560,
};

export const PHOTO_JPEG_QUALITY = 0.8;

/**
 * A photo under this size is sent as it is. Re-encoding a small picture costs
 * more time on the phone than it saves on the line.
 */
export const COMPRESS_MIN_BYTES = 1_000_000;

const COMPRESSIBLE_TYPES = /^image\/(jpeg|jpg|pjpeg|png|heic|heif|webp)$/i;
const COMPRESSIBLE_NAMES = /\.(jpe?g|png|heic|heif|webp)$/i;

export type PhotoPlan = { longEdge: number; quality: number; format: "jpeg" | "png" };

/**
 * How to shrink this file before sending, or null to send it as picked.
 * HEIC is always re-encoded (GRIDGO refuses it); anything else only when it is
 * big enough for the saving to matter. An unknown size is not guessed at.
 */
export function photoPlan(
  purpose: string,
  file: { mimeType?: string | null; name?: string | null; size?: number | null },
): PhotoPlan | null {
  const longEdge = PHOTO_PURPOSES[purpose];
  if (!longEdge) return null;
  const type = (file.mimeType ?? "").toLowerCase().split(";")[0].trim();
  const generic = !type || type === "application/octet-stream";
  const isImage = generic ? COMPRESSIBLE_NAMES.test(file.name ?? "") : COMPRESSIBLE_TYPES.test(type);
  if (!isImage) return null;
  const heic = /heic|heif/.test(type) || /\.(heic|heif)$/i.test(file.name ?? "");
  if (!heic && (file.size == null || file.size < COMPRESS_MIN_BYTES)) return null;
  const png = type === "image/png" || (generic && /\.png$/i.test(file.name ?? ""));
  return { longEdge, quality: PHOTO_JPEG_QUALITY, format: png ? "png" : "jpeg" };
}

/** The resize for an image of this shape, or null when it is already small enough. */
export function resizeTarget(
  width: number,
  height: number,
  longEdge: number,
): { width: number } | { height: number } | null {
  if (!(width > 0 && height > 0)) return null;
  if (Math.max(width, height) <= longEdge) return null;
  return width >= height ? { width: longEdge } : { height: longEdge };
}

/** The picked name with a `.png` ending, once the bytes are PNG. */
export function pngName(name: string): string {
  const base = name.replace(/\.(jpe?g|png|heic|heif|webp)$/i, "");
  return `${base || "photo"}.png`;
}

/** The picked name with a `.jpg` ending, once the bytes are JPEG. */
export function jpegName(name: string): string {
  const base = name.replace(/\.(jpe?g|png|heic|heif|webp)$/i, "");
  return `${base || "photo"}.jpg`;
}
