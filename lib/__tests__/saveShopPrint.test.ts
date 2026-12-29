import { Directory } from "expo-file-system";
import { Platform, Share } from "react-native";

import { downloadShopPrint } from "@/lib/api";
import { saveShopPrint } from "@/lib/saveShopPrint";

const mockWrite = jest.fn();
const mockDelete = jest.fn();
jest.mock("expo-file-system", () => ({
  Directory: { pickDirectoryAsync: jest.fn() },
  Paths: { cache: "file:///cache" },
  File: class {
    constructor(path: string, name: string) { this.uri = path + "/" + name; }
    uri: string;
    exists = true;
    write = mockWrite;
    delete = mockDelete;
  },
}));
jest.mock("@/lib/api", () => ({ downloadShopPrint: jest.fn() }));

const bytes = new Uint8Array([0, 255, 13]);
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(downloadShopPrint).mockResolvedValue(bytes.buffer);
});
afterEach(() => { jest.restoreAllMocks(); });

it("saves Android bytes only to a chosen folder and never after a change of access", async () => {
  jest.replaceProperty(Platform, "OS", "android");
  const createFile = jest.fn(() => ({ write: mockWrite }));
  jest.mocked(Directory.pickDirectoryAsync).mockResolvedValue({ createFile } as unknown as Directory);
  expect(await saveShopPrint("sign.pdf", "AB-0001", () => true)).toBe(true);
  expect(createFile).toHaveBeenCalledWith("GRIDGO-AB-0001-sign.pdf", "application/pdf");
  expect(mockWrite).toHaveBeenCalledWith(bytes);
  expect(await saveShopPrint("qr.svg", "AB-0001", () => false)).toBe(false);
  expect(downloadShopPrint).toHaveBeenCalledTimes(1);
  expect(mockWrite).toHaveBeenCalledTimes(1);
});

it("shares only a local iOS file and removes it even if the share sheet fails", async () => {
  jest.replaceProperty(Platform, "OS", "ios");
  const share = jest.spyOn(Share, "share").mockRejectedValue(new Error("failed"));
  await expect(saveShopPrint("sign.svg", "AB-0001", () => true)).rejects.toThrow("failed");
  expect(share).toHaveBeenCalledWith({ url: "file:///cache/GRIDGO-AB-0001-sign.svg" });
  expect(mockWrite).toHaveBeenCalledWith(bytes);
  expect(mockDelete).toHaveBeenCalledTimes(1);
});
