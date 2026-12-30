import { needsFront, photoPatch, photoUrl, readAlbum, slotPhotos, type ShopPhoto } from "@/lib/shopPhotos";
import { photoPlan } from "@/lib/photoPlan";
import { sizeFailure, MIB } from "@/lib/fileUploadPolicy";
import { newUploadItem, uploadFile, type UploadItem } from "@/lib/files";
import { getShopPhotos, setToken, updateShopPhotos } from "@/lib/api";
import { sendMultipart } from "@/lib/fileTransfer";
import { setCurrentShop } from "@/lib/shopContext";

jest.mock("expo-crypto", () => ({ randomUUID: () => "photo-key" }));
jest.mock("@/lib/fileTransfer", () => ({ sendMultipart: jest.fn() }));
jest.mock("@/lib/photoCompress", () => ({ preparePhoto: async (source: unknown) => source }));

const front: ShopPhoto = {
  slot: "front", fileId: "one", status: "approved", reason: null,
  downloadUrl: "https://example.test/photo", downloadUrlExpiresAt: "2026-01-01T00:05:00Z",
};
const rejected = { ...front, fileId: "two", status: "rejected" as const, reason: "Show the sign" };
const album = { shopId: "shop", version: 2, photos: [front, rejected] };
const item = { fileId: "new" } as UploadItem;

it("uses the same supplier and selected shop for the album, upload and versioned save", async () => {
  setCurrentShop("shop");
  setToken("test");
  const headers = { Authorization: "Bearer test", "X-GRIDGO-Role": "supplier", "X-GRIDGO-Shop-Id": "shop" };
  const fetch = jest.spyOn(global, "fetch").mockResolvedValue({
    ok: true, status: 200, text: async () => JSON.stringify(album),
  } as Response);
  jest.mocked(sendMultipart).mockResolvedValue({
    status: 201, text: JSON.stringify({ file: { fileId: "new", purpose: "shop_photo", state: "ready" } }),
  });
  try {
    const current = readAlbum(await getShopPhotos(), "shop");
    const pick = newUploadItem({
      key: "inside", uri: "file:///inside.jpg", fileName: "inside.jpg", mimeType: "image/jpeg", sizeBytes: 100,
    });
    const result = await uploadFile(pick, "shop_photo", jest.fn());
    if (!result.ok) throw new Error(result.error);
    await updateShopPhotos(photoPatch(current, { inside: { ...pick, fileId: result.fileId } }));
    expect(sendMultipart).toHaveBeenCalledWith(expect.objectContaining({
      purpose: "shop_photo", headers: expect.objectContaining(headers),
    }));
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [url, init] of fetch.mock.calls) {
      expect(url).toMatch(/\/me\/shop-photos$/);
      expect(init?.headers).toMatchObject(headers);
    }
    expect(fetch.mock.calls[1][1]).toMatchObject({
      method: "PATCH", body: JSON.stringify({ expectedVersion: 2, inside: "new" }),
    });
  } finally {
    fetch.mockRestore();
    setToken(null);
    setCurrentShop(null);
  }
});

it("selects a replacement regardless of response order and keeps the approved map photo", () => {
  expect(slotPhotos(readAlbum(album, "shop"), "front")).toEqual({ approved: front, editor: rejected });
  expect(slotPhotos({ ...album, photos: [{ ...rejected, status: "pending" }, front] }, "front").editor?.fileId).toBe("two");
  expect(() => readAlbum(album, "other")).toThrow();
  expect(() => readAlbum({ ...album, version: null }, "shop")).toThrow();
  expect(photoUrl(front, Date.parse("2026-01-01T00:04:59Z"))).toBe(front.downloadUrl);
  expect(photoUrl(front, Date.parse(front.downloadUrlExpiresAt!))).toBeNull();
  expect(photoUrl({ ...front, downloadUrlExpiresAt: null }, 0)).toBeNull();
});

it("requires a usable front unless clearing everything and submits just the changed slots", () => {
  expect(needsFront({ ...album, photos: [] }, { work: item })).toBe(true);
  expect(needsFront({ ...album, photos: [rejected] }, { work: item })).toBe(true);
  expect(needsFront(album, { work: item })).toBe(false);
  expect(needsFront(album, { front: null })).toBe(false);
  expect(needsFront(album, { front: null, inside: item })).toBe(true);
  expect(photoPatch(album, { inside: null, work: item })).toEqual({ expectedVersion: 2, inside: null, work: "new" });
  expect(() => photoPatch(album, { work: item, front: item })).toThrow();
  expect(() => photoPatch(album, { front: { ...item, fileId: null } })).toThrow();
});

it("uses the photo upload limit and prepares phone camera formats", () => {
  const source = { uri: "file:///photo", fileName: "photo.png", mimeType: "image/png", sizeBytes: 15 * MIB };
  expect(sizeFailure(source, "shop_photo")).toBeNull();
  expect(sizeFailure({ ...source, sizeBytes: source.sizeBytes + 1 }, "shop_photo")?.code).toBe("file_too_large");
  expect(photoPlan("shop_photo", { name: "shot.heic" })).toMatchObject({ longEdge: 1200, format: "jpeg" });
});
