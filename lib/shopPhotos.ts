import { serverNow } from "@/lib/serverClock";
import type { UploadItem } from "@/lib/files";

export const PHOTO_SLOTS = ["front", "inside", "work"] as const;
export type Slot = (typeof PHOTO_SLOTS)[number];
export type ShopPhoto = {
  slot: Slot;
  fileId: string;
  status: "pending" | "approved" | "rejected";
  reason: string | null;
  downloadUrl: string | null;
  downloadUrlExpiresAt: string | null;
};
export type Album = { shopId: string; version: number; photos: ShopPhoto[] };
export type PhotoDraft = Partial<Record<Slot, UploadItem | null>>;
export type PhotoPatch = { expectedVersion: number } & Partial<Record<Slot, string | null>>;

export function readAlbum(raw: unknown, shopId: string): Album {
  const album = raw as Album | null;
  if (!album || album.shopId !== shopId || !Number.isSafeInteger(album.version) || album.version < 0 ||
      !Array.isArray(album.photos) || !album.photos.every((photo) => photo && PHOTO_SLOTS.includes(photo.slot) &&
        typeof photo.fileId === "string" && photo.fileId && ["approved", "pending", "rejected"].includes(photo.status) &&
        (photo.reason == null || typeof photo.reason === "string"))) {
    throw new Error("Invalid shop photos");
  }
  return album;
}

/** The editor shows the replacement. The map keeps the last approved front. */
export function slotPhotos(album: Album, slot: Slot) {
  const photos = album.photos.filter((photo) => photo.slot === slot);
  const approved = photos.find((photo) => photo.status === "approved");
  return { approved, editor: photos.find((photo) => photo.status !== "approved") ?? approved };
}

export function photoUrl(photo?: ShopPhoto, now = serverNow().getTime()) {
  const url = photo?.downloadUrl;
  return typeof url === "string" && /^https?:\/\//i.test(url) && typeof photo?.downloadUrlExpiresAt === "string" &&
    Date.parse(photo.downloadUrlExpiresAt) > now ? url : null;
}

export function needsFront(album: Album, draft: PhotoDraft) {
  const kept = album.photos.filter(({ slot }) => draft[slot] === undefined);
  if (draft.front || kept.some((p) => p.slot === "front" && p.status !== "rejected")) return false;
  return kept.length > 0 || Boolean(draft.inside || draft.work);
}

export function photoPatch(album: Album, draft: PhotoDraft): PhotoPatch {
  const patch: PhotoPatch = { expectedVersion: album.version };
  const ids = new Set<string>();
  for (const slot of PHOTO_SLOTS) {
    const item = draft[slot];
    if (item === undefined) continue;
    if (item && (!item.fileId || ids.has(item.fileId))) throw new Error("Invalid shop photo upload");
    if (item?.fileId) ids.add(item.fileId);
    patch[slot] = item?.fileId ?? null;
  }
  return patch;
}
