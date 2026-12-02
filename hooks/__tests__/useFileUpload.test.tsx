import { getInfoAsync } from "expo-file-system/legacy";
import { act, renderHook } from "@testing-library/react-native";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";

import { useFileUpload } from "@/hooks/useFileUpload";
import { uploadFile } from "@/lib/files";

jest.mock("expo-crypto", () => {
  let nextId = 0;
  return { randomUUID: () => `test-upload-${++nextId}` };
});
jest.mock("expo-file-system/legacy", () => ({ getInfoAsync: jest.fn() }));
jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
}));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("@/lib/webFilePick", () => ({ canPickOnWeb: () => false }));
jest.mock("@/lib/files", () => ({ ...jest.requireActual("@/lib/files"), uploadFile: jest.fn() }));

const asset = (name: string, fileSize = 1000) => ({
  uri: `file:///${name}`, fileName: name, mimeType: "image/jpeg", fileSize, width: 10, height: 10,
});

beforeEach(() => {
  (uploadFile as jest.Mock).mockReset();
});

it("takes several gallery photos at once and keeps a failed one beside the others", async () => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
    canceled: false, assets: [asset("a.jpg"), asset("b.jpg"), asset("c.jpg")],
  });
  (uploadFile as jest.Mock).mockImplementation(async (item: { fileName: string }) =>
    item.fileName === "b.jpg"
      ? { ok: false, error: "That did not reach GRIDGO. Send it again." }
      : { ok: true, fileId: `file_${item.fileName}` },
  );
  const { result } = await renderHook(() => useFileUpload("fulfilment_proof"));

  await act(async () => { await result.current.pickImages(10); });

  expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(
    expect.objectContaining({ allowsMultipleSelection: true, selectionLimit: 10 }),
  );
  expect(uploadFile).toHaveBeenCalledTimes(3);
  expect(result.current.items.map((i) => [i.fileName, i.stage, i.fileId])).toEqual([
    ["a.jpg", "stored", "file_a.jpg"],
    ["b.jpg", "failed", null],
    ["c.jpg", "stored", "file_c.jpg"],
  ]);
  expect(result.current.items[1].error).toBe("That did not reach GRIDGO. Send it again.");
});

it("never takes more than the room the part has left", async () => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({
    canceled: false, assets: [asset("a.jpg"), asset("b.jpg"), asset("c.jpg")],
  });
  (uploadFile as jest.Mock).mockResolvedValue({ ok: true, fileId: "file_x" });
  const { result } = await renderHook(() => useFileUpload("fulfilment_proof"));

  await act(async () => { await result.current.pickImages(2); });

  expect(result.current.items.map((i) => i.fileName)).toEqual(["a.jpg", "b.jpg"]);
});

it("fails an oversized file on its own without sending it", async () => {
  (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
    canceled: false,
    assets: [
      { uri: "file:///big.pdf", name: "big.pdf", mimeType: "application/pdf", size: 300 * 1024 * 1024 },
      { uri: "file:///ok.pdf", name: "ok.pdf", mimeType: "application/pdf", size: 1000 },
    ],
  });
  (uploadFile as jest.Mock).mockResolvedValue({ ok: true, fileId: "file_ok" });
  const { result } = await renderHook(() => useFileUpload("fulfilment_proof"));

  await act(async () => { await result.current.pickDocuments(); });

  expect(DocumentPicker.getDocumentAsync).toHaveBeenCalledWith(expect.objectContaining({ multiple: true }));
  expect(uploadFile).toHaveBeenCalledTimes(1);
  expect(result.current.items.map((i) => i.stage)).toEqual(["failed", "stored"]);
});

it("does nothing when the gallery is closed", async () => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: true, assets: null });
  const { result } = await renderHook(() => useFileUpload("fulfilment_proof"));
  await act(async () => { await result.current.pickImages(); });
  expect(result.current.items).toEqual([]);
});

it("stats missing picker sizes and leaves catalogue refusals on their own rows", async () => {
  const mib = 1024 * 1024;
  jest.mocked(getInfoAsync).mockResolvedValue({
    exists: true, isDirectory: false, uri: "file:///too-large.jpg", size: 15 * mib + 1, modificationTime: 0,
  });
  const unknown = { ...asset("too-large.jpg"), fileSize: undefined };
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
    canceled: false, assets: [unknown, asset("empty.jpg", 0), asset("exact.jpg", 15 * mib)],
  });
  jest.mocked(uploadFile).mockResolvedValue({ ok: true, fileId: "file_exact" });
  const { result } = await renderHook(() => useFileUpload("catalog_item_photo"));

  await act(async () => { await result.current.pickImages(); });

  expect(getInfoAsync).toHaveBeenCalledWith("file:///too-large.jpg");
  expect(uploadFile).toHaveBeenCalledTimes(1);
  expect(result.current.items[0]).toMatchObject({ stage: "failed", needsReplacement: true, sizeBytes: 15 * mib + 1 });
  expect(result.current.items[1]).toMatchObject({ stage: "failed", needsReplacement: true });
  expect(result.current.items[2]).toMatchObject({ stage: "stored" });
});

it("retries the same selection, and replaces refused bytes with a new upload", async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync)
    .mockResolvedValueOnce({ canceled: false, assets: [asset("original.jpg")] })
    .mockResolvedValueOnce({ canceled: true, assets: null })
    .mockResolvedValueOnce({ canceled: false, assets: [asset("smaller.jpg")] });
  jest.mocked(uploadFile)
    .mockResolvedValueOnce({ ok: false, error: "Connection dropped" })
    .mockResolvedValueOnce({ ok: false, code: "file_too_large", error: "This file is too large." })
    .mockResolvedValueOnce({ ok: true, fileId: "file_smaller" });
  const { result } = await renderHook(() => useFileUpload("catalog_item_photo"));

  await act(async () => { await result.current.pickImage(); });
  const original = result.current.items[0];
  await act(async () => { await result.current.retry(original.key); });
  expect(jest.mocked(uploadFile).mock.calls[1][0].uploadKey).toBe(original.uploadKey);
  expect(result.current.items[0]).toMatchObject({ needsReplacement: true, uri: original.uri });

  await act(async () => { await result.current.replace(original.key); });
  expect(result.current.items[0].uri).toBe(original.uri);

  await act(async () => { await result.current.replace(original.key); });
  expect(result.current.items).toHaveLength(1);
  expect(result.current.items[0]).toMatchObject({ stage: "stored", fileName: "smaller.jpg" });
  expect(result.current.items[0].uploadKey).not.toBe(original.uploadKey);
});
