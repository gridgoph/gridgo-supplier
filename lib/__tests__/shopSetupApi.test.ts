import * as api from "@/lib/api";
import { sendMultipart } from "@/lib/fileTransfer";
import { newUploadItem, uploadFile } from "@/lib/files";
import { setCurrentShop } from "@/lib/shopContext";

jest.mock("@/lib/fileTransfer", () => ({ sendMultipart: jest.fn() }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "upload" }));

const headers = {
  Authorization: "Bearer test", "X-GRIDGO-Role": "supplier", "X-GRIDGO-Shop-Id": "selected",
};

afterEach(() => {
  jest.restoreAllMocks();
  api.setToken(null);
  setCurrentShop(null);
});

it("pins setup, snooze, upload and the versioned photo save to the same authenticated shop", async () => {
  setCurrentShop("selected");
  api.setToken("test");
  const fetch = jest.spyOn(global, "fetch").mockResolvedValue({ ok: true, status: 200, text: async () => "{}" } as Response);
  jest.mocked(sendMultipart).mockResolvedValue({
    status: 201, text: JSON.stringify({ file: { fileId: "stored", purpose: "shop_photo", state: "ready" } }), retryAfter: null,
  });
  await api.getShopSetup();
  await api.snoozeShopSetup();
  await api.getShopPhotos();
  const item = newUploadItem({ key: "front", uri: "file:///photo.jpg", fileName: "photo.jpg", mimeType: "image/jpeg", sizeBytes: 2048 });
  await expect(uploadFile(item, "shop_photo", jest.fn())).resolves.toEqual({ ok: true, fileId: "stored" });
  expect(sendMultipart).toHaveBeenCalledWith(expect.objectContaining({
    purpose: "shop_photo", headers: expect.objectContaining(headers),
  }));
  const patch = { expectedVersion: 2, front: "stored" };
  await api.updateShopPhotos(patch);
  expect(fetch.mock.calls.map(([url]) => String(url).slice(api.getApiBase().length))).toEqual([
    "/me/shop-setup", "/me/shop-setup/snooze", "/me/shop-photos", "/me/shop-photos",
  ]);
  for (const [, init] of fetch.mock.calls) expect(init?.headers).toMatchObject(headers);
  expect(fetch.mock.calls[1][1]).toMatchObject({ method: "POST", body: "{}" });
  expect(fetch.mock.calls[3][1]).toMatchObject({ method: "PATCH", body: JSON.stringify(patch) });
});
