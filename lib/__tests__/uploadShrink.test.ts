import { Platform } from "react-native";

import * as api from "@/lib/api";
import { chatUploadLine, uploadChatImage } from "@/lib/chatImages";
import { sendMultipart } from "@/lib/fileTransfer";
import { isUploadBusy, newUploadItem, uploadFile, uploadStageLabel } from "@/lib/files";
import { preparePhoto } from "@/lib/photoCompress";

jest.mock("expo-crypto", () => ({ randomUUID: () => "test-upload-key" }));
jest.mock("@/lib/fileTransfer", () => ({
  sendMultipart: jest.fn(),
  TRANSFER_MESSAGES: { upload_network_error: "That file did not reach GRIDGO. Try again.", upload_cancelled: "Cancelled." },
}));
jest.mock("@/lib/photoCompress", () => ({
  preparePhoto: jest.fn(),
  willShrinkPhoto: jest.fn(() => true),
}));

const big = newUploadItem({
  key: "up_1",
  uri: "file:///dcim/IMG_0001.JPG",
  fileName: "IMG_0001.JPG",
  mimeType: "image/jpeg",
  sizeBytes: 9_000_000,
});

const originalOS = Platform.OS;

beforeEach(() => {
  Platform.OS = "android";
  api.setTokenProvider(async () => "clerk_jwt");
  jest.mocked(preparePhoto).mockImplementation(async (source) => ({
    ...source, uri: "file:///cache/small.jpg", name: "IMG_0001.jpg", mimeType: "image/jpeg", size: 420_000,
  }));
});

afterEach(() => {
  api.setTokenProvider(null);
  Platform.OS = originalOS;
  jest.clearAllMocks();
});

describe("uploadFile", () => {
  it("sends the smaller copy, weighed after shrinking, under the same retry key", async () => {
    jest.mocked(sendMultipart).mockResolvedValue({
      status: 201, text: JSON.stringify({ file: { fileId: "file_small" } }), retryAfter: null,
    });
    // 9 MB is over the payout QR's 5 MB limit; the shrunk copy is not.
    await expect(uploadFile(big, "supplier_payout_qr", jest.fn())).resolves.toEqual({ ok: true, fileId: "file_small" });
    expect(preparePhoto).toHaveBeenCalledWith(
      expect.objectContaining({ uri: big.uri, size: 9_000_000 }), "supplier_payout_qr",
    );
    const sent = jest.mocked(sendMultipart).mock.calls[0][0];
    expect(sent.source).toMatchObject({ uri: "file:///cache/small.jpg", fileName: "IMG_0001.jpg", sizeBytes: 420_000 });
    expect(sent.headers["Idempotency-Key"]).toBe(big.uploadKey);
  });

  it("does not send when the network drops, so Try again can resend", async () => {
    jest.mocked(sendMultipart).mockResolvedValue("upload_network_error");
    await expect(uploadFile(big, "production_photo", jest.fn())).resolves.toMatchObject({
      ok: false, code: "upload_network_error",
    });
  });
});

describe("the upload line", () => {
  it("says the photo is being prepared, and counts it as busy", () => {
    const preparing = { ...big, stage: "preparing" as const };
    expect(uploadStageLabel(preparing, "photo")).toBe("Preparing photo…");
    expect(isUploadBusy([preparing])).toBe(true);
  });

  it("names the photo, its percentage, and never says 100%", () => {
    expect(chatUploadLine(0, 1, null)).toBe("Preparing photo…");
    expect(chatUploadLine(1, 3, 0.426)).toBe("Sending photo 2 of 3 · 42%");
    expect(chatUploadLine(0, 1, 0.999)).toBe("Sending photo · 99%");
    expect(chatUploadLine(0, 2, 1, "screenshot")).toBe("Checking screenshot 1 of 2…");
  });
});

describe("uploadChatImage", () => {
  class Request {
    static last: Request;
    status = 201;
    responseText = JSON.stringify({ file: { fileId: "file_chat" } });
    upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    ontimeout: (() => void) | null = null;
    onabort: (() => void) | null = null;
    open = jest.fn();
    setRequestHeader = jest.fn();
    body: FormData | null = null;
    send = jest.fn((body: FormData) => {
      this.body = body;
      this.upload.onprogress?.({ lengthComputable: true, loaded: 210_000, total: 420_000 });
      this.onload?.();
    });
    constructor() {
      Request.last = this;
    }
  }
  const originalXHR = global.XMLHttpRequest;
  const originalFormData = global.FormData;

  beforeEach(() => {
    global.XMLHttpRequest = Request as unknown as typeof XMLHttpRequest;
    global.FormData = jest.requireActual("react-native/Libraries/Network/FormData").default;
  });
  afterEach(() => {
    global.XMLHttpRequest = originalXHR;
    global.FormData = originalFormData;
  });

  it("shrinks the photo, then reports the bytes sent", async () => {
    const onProgress = jest.fn();
    const photo = { uri: "file:///dcim/IMG_0001.JPG", name: "IMG_0001.JPG", mimeType: "image/jpeg", size: 9_000_000 };
    await expect(uploadChatImage(photo, "support_chat_image", onProgress)).resolves.toBe("file_chat");
    expect(preparePhoto).toHaveBeenCalledWith(expect.objectContaining({ uri: photo.uri }), "support_chat_image");
    expect(onProgress).toHaveBeenCalledWith(0.5);
    const parts = (Request.last.body as unknown as { getParts: () => Array<{ uri?: string; name?: string }> }).getParts();
    expect(parts.find((part) => part.uri)).toMatchObject({ uri: "file:///cache/small.jpg", name: "IMG_0001.jpg" });
  });
});
