import { File as DeviceFile } from "expo-file-system";
import { getInfoAsync } from "expo-file-system/legacy";

import * as api from "@/lib/api";
import {
  isProofImage,
  isUploadBusy,
  messageFor,
  newUploadItem,
  storedUploads,
  tooLargeMessage,
  uploadStageLabel,
  uploadFile,
  type UploadItem,
} from "@/lib/files";

jest.mock("expo-crypto", () => {
  let nextId = 0;
  return { randomUUID: () => `test-upload-${++nextId}` };
});
jest.mock("expo-file-system/legacy", () => ({ getInfoAsync: jest.fn() }));
jest.mock("expo-file-system", () => ({
  File: jest.fn(),
  UploadType: { MULTIPART: 1 },
}));

const createUploadTask = jest.fn<ReturnType<DeviceFile["createUploadTask"]>, Parameters<DeviceFile["createUploadTask"]>>();
beforeEach(() => {
  jest.mocked(DeviceFile).mockImplementation(() => ({ createUploadTask } as unknown as DeviceFile));
});

function item(partial: Partial<UploadItem> = {}): UploadItem {
  return {
    ...newUploadItem({
      key: "up_1",
      uri: "file:///proof.pdf",
      fileName: "proof.pdf",
      mimeType: "application/pdf",
      sizeBytes: 2048,
    }),
    ...partial,
  };
}

describe("newUploadItem", () => {
  it("starts with nothing claimed as stored", () => {
    const fresh = item();
    expect(fresh.stage).toBe("idle");
    expect(fresh.fileId).toBeNull();
    expect(fresh.progress).toBe(0);
  });
});

describe("storedUploads", () => {
  it("counts only files GRIDGO has returned an id for", () => {
    const list = [
      item({ key: "a", stage: "stored", fileId: "file_1" }),
      item({ key: "b", stage: "attached", fileId: "file_2" }),
      // Bytes are away but the API has not confirmed storage — not stored.
      item({ key: "c", stage: "processing", progress: 1 }),
      item({ key: "d", stage: "failed", error: "nope" }),
      // A stage without an id must never count, whatever set it.
      item({ key: "e", stage: "stored", fileId: null }),
    ];
    expect(storedUploads(list).map((i) => i.key)).toEqual(["a", "b"]);
  });
});

describe("isUploadBusy", () => {
  it("stays busy while bytes move and while the server finishes", () => {
    expect(isUploadBusy([item({ stage: "uploading" })])).toBe(true);
    expect(isUploadBusy([item({ stage: "processing" })])).toBe(true);
  });

  it("is idle once everything has settled either way", () => {
    expect(
      isUploadBusy([
        item({ key: "a", stage: "stored", fileId: "file_1" }),
        item({ key: "b", stage: "failed", error: "nope" }),
      ]),
    ).toBe(false);
  });
});

describe("isProofImage", () => {
  it("treats JPEG, PNG and WebP as photographs", () => {
    expect(isProofImage(item({ mimeType: "image/jpeg", fileName: "run.jpg" }))).toBe(true);
    expect(isProofImage(item({ mimeType: "image/png", fileName: "run.png" }))).toBe(true);
    expect(isProofImage(item({ mimeType: "image/webp", fileName: "run.webp" }))).toBe(true);
  });

  it("does not treat a PDF as a photograph", () => {
    expect(isProofImage(item({ mimeType: "application/pdf", fileName: "spec.pdf" }))).toBe(false);
  });

  it.each(["application/octet-stream", " APPLICATION/OCTET-STREAM; charset=binary "])("uses the filename for generic MIME %s", (mimeType) => {
    expect(isProofImage(item({ mimeType, fileName: "evidence.jpg" }))).toBe(true);
    expect(isProofImage(item({ mimeType, fileName: "evidence.PNG" }))).toBe(true);
    expect(isProofImage(item({ mimeType, fileName: "evidence.webp" }))).toBe(true);
    expect(isProofImage(item({ mimeType, fileName: "evidence.pdf" }))).toBe(false);
  });

  it("honours explicit PDF metadata over an image extension", () => {
    expect(isProofImage(item({ mimeType: "application/pdf", fileName: "evidence.jpg" }))).toBe(false);
  });

  it("falls back to the filename when the phone reported no type", () => {
    expect(isProofImage(item({ mimeType: null, fileName: "evidence-1.jpg" }))).toBe(true);
    expect(isProofImage(item({ mimeType: null, fileName: "spec.pdf" }))).toBe(false);
  });
});

describe("uploadStageLabel", () => {
  it("separates sending from still being saved", () => {
    expect(uploadStageLabel(item({ stage: "uploading", progress: 0.42 }))).toBe("Sending 42%");
    expect(uploadStageLabel(item({ stage: "processing", progress: 1 }))).toBe("Checking file…");
  });

  /**
   * Storing the bytes and filing them against a payout milestone are two
   * different things, and only the second one is what GRIDGO pays on. The
   * labels have to keep them apart or a shop reads "saved" as "claimed".
   */
  it("distinguishes saved to GRIDGO from filed against a milestone", () => {
    expect(uploadStageLabel(item({ stage: "stored", fileId: "file_1" }))).toContain(
      "Ready to file",
    );
    expect(uploadStageLabel(item({ stage: "attached", fileId: "file_1" }))).toBe(
      "Filed with GRIDGO",
    );
  });

  it("shows the specific failure rather than a generic one", () => {
    expect(uploadStageLabel(item({ stage: "failed", error: "That file is empty." }))).toBe(
      "That file is empty.",
    );
  });
});

describe("messageFor", () => {
  it("turns documented codes into a fix, never the code itself", () => {
    const heic = messageFor({ error: "heic_not_supported" }, 415);
    expect(heic).toContain("JPEG");
    expect(heic).not.toContain("heic_not_supported");

    const wrongMilestone = messageFor({ error: "invalid_milestone_code" }, 400);
    expect(wrongMilestone).toContain("part of the job");
    expect(wrongMilestone).not.toContain("invalid_milestone_code");

    expect(messageFor({ error: "milestone_not_found" }, 409)).toContain("refresh");
    expect(messageFor({ error: "minio_unavailable" }, 503)).toContain("try sending");
  });

  it("falls back without leaking a status code or a raw body", () => {
    const unknown = messageFor({ error: "some_new_code" }, 400);
    expect(unknown).not.toContain("some_new_code");
    expect(unknown).not.toContain("400");
  });

  it("names the session as the fix for an expired token", () => {
    expect(messageFor(null, 401)).toContain("Sign in");
  });
});

describe("tooLargeMessage", () => {
  it("says the size and the limit", () => {
    expect(tooLargeMessage(150_000_000))
      .toBe("This file is 150 MB. The limit for this upload is 100 MB.");
  });
});

describe("upload authentication", () => {
  afterEach(() => {
    api.setToken(null);
    api.setTokenProvider(null);
    jest.clearAllMocks();
  });

  it("streams with a fresh Clerk token instead of a stale legacy bearer", async () => {
    api.setToken("legacy-token");
    api.setTokenProvider(async () => "fresh-clerk-token");
    createUploadTask.mockReturnValue({
      uploadAsync: jest.fn(async () => ({
        status: 201,
        body: JSON.stringify({ file: { fileId: "file_1" } }),
      })),
    } as never);

    await expect(uploadFile(item(), "fulfilment_proof", jest.fn())).resolves.toEqual({
      ok: true,
      fileId: "file_1",
    });

    expect(DeviceFile).toHaveBeenCalledWith("file:///proof.pdf");
    expect(createUploadTask).toHaveBeenCalledWith(
      expect.stringContaining("/files"),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer fresh-clerk-token" }),
      }),
    );
  });
});

describe("upload on a shared shop phone", () => {
  afterEach(() => {
    api.setToken(null);
    api.setTokenProvider(null);
    api.setWorkerToken(null);
    api.setWorkerLostHandler(null);
    jest.clearAllMocks();
  });

  function refusing(code: string) {
    createUploadTask.mockReturnValue({
      uploadAsync: jest.fn(async () => ({ status: 403, body: JSON.stringify({ error: code }) })),
    } as never);
  }

  it.each(["shop_worker_invalid", "shop_worker_locked", "shop_device_session_required"])(
    "sends the turn's token from the device URI and goes back to the picker on %s",
    async (code) => {
      api.setTokenProvider(async () => "clerk-token");
      api.setWorkerToken("wkr_lito");
      const lost = jest.fn();
      api.setWorkerLostHandler(lost);
      refusing(code);
      const result = await uploadFile(item(), "fulfilment_proof", jest.fn());
      expect(result.ok).toBe(false);
      expect(DeviceFile).toHaveBeenCalledWith("file:///proof.pdf");
    expect(createUploadTask).toHaveBeenCalledWith(
        expect.any(String),
          expect.objectContaining({ headers: expect.objectContaining({ "X-GRIDGO-Worker-Token": "wkr_lito" }) }),
        );
      expect(lost).toHaveBeenCalledWith(code);
      expect(api.workerHeaders()).toEqual({});
    },
  );

  it("leaves the next worker's turn alone when an upload from the last turn is refused", async () => {
    api.setTokenProvider(async () => "clerk-token");
    api.setWorkerToken("wkr_lito");
    const lost = jest.fn();
    api.setWorkerLostHandler(lost);
    let answer: (value: { status: number; body: string }) => void = () => {};
    createUploadTask.mockReturnValue({
      uploadAsync: jest.fn(() => new Promise((resolve) => { answer = resolve; })),
    } as never);
    const sending = uploadFile(item(), "fulfilment_proof", jest.fn());
    await new Promise((resolve) => setTimeout(resolve, 0));
    api.setWorkerToken("wkr_ana");
    answer({ status: 403, body: JSON.stringify({ error: "shop_worker_locked" }) });
    await sending;
    expect(lost).not.toHaveBeenCalled();
    expect(api.workerHeaders()).toEqual({ "X-GRIDGO-Worker-Token": "wkr_ana" });
  });

  it("does not touch the turn for an ordinary refusal", async () => {
    api.setTokenProvider(async () => "clerk-token");
    api.setWorkerToken("wkr_lito");
    const lost = jest.fn();
    api.setWorkerLostHandler(lost);
    refusing("file_too_large");
    await uploadFile(item(), "fulfilment_proof", jest.fn());
    expect(lost).not.toHaveBeenCalled();
    expect(api.workerHeaders()).toEqual({ "X-GRIDGO-Worker-Token": "wkr_lito" });
  });
});

describe("large uploads", () => {
  const mib = 1024 * 1024;
  const native = createUploadTask;
  const largeFileLimit = 99_000_000;

  beforeEach(() => {
    jest.useFakeTimers();
    api.setTokenProvider(async () => "clerk-token");
    native.mockReset();
  });

  afterEach(() => {
    api.setTokenProvider(null);
    jest.useRealTimers();
  });

  function task(uploadAsync: () => Promise<unknown>) {
    const cancel = jest.fn();
    native.mockReturnValue({ uploadAsync, cancel } as never);
    return cancel;
  }

  const response = (status = 201, body: unknown = { file: { fileId: "file_ready" } }) => ({
    status, body: JSON.stringify(body), headers: {},
  });

  it.each([
    ["catalog_item_photo", 15 * mib],
    ["verification_document", 20 * mib],
    ["artwork", largeFileLimit],
    ["packing_photo", largeFileLimit],
    ["production_photo", largeFileLimit],
    ["finished_product_photo", largeFileLimit],
    ["fulfilment_proof", largeFileLimit],
  ] as const)("accepts the exact %s limit and rejects one byte over", async (purpose, limit) => {
    task(async () => response());
    await expect(uploadFile(item({ sizeBytes: limit }), purpose, jest.fn()))
      .resolves.toEqual({ ok: true, fileId: "file_ready" });
    await expect(uploadFile(item({ sizeBytes: limit + 1 }), purpose, jest.fn()))
      .resolves.toMatchObject({ ok: false, code: "file_too_large", maxBytes: limit });
    expect(native).toHaveBeenCalledTimes(1);
  });

  it("requires a ready catalogue photo when the product editor asks for confirmation", async () => {
    const upload = () => uploadFile(item(), "catalog_item_photo", jest.fn(), { requireReady: true });
    const file = { fileId: "photo", state: "ready", purpose: "catalog_item_photo" };
    for (const invalid of [{ fileId: "photo" }, { ...file, state: "checking" }, { ...file, purpose: "artwork" }]) {
      task(async () => response(201, { file: invalid }));
      await expect(upload()).resolves.toMatchObject({ ok: false });
    }
    task(async () => response(201, { file }));
    await expect(upload()).resolves.toEqual({ ok: true, fileId: "photo" });
    expect(native).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
      headers: expect.objectContaining({ "X-GRIDGO-Role": "supplier" }),
    }));
  });

  it("keeps the DOCX artwork limit at 16 MiB", async () => {
    task(async () => response());
    const fileName = "artwork.docx";
    const limit = 16 * mib;
    await expect(uploadFile(item({ fileName, sizeBytes: limit }), "artwork", jest.fn()))
      .resolves.toEqual({ ok: true, fileId: "file_ready" });
    await expect(uploadFile(item({ fileName, sizeBytes: limit + 1 }), "artwork", jest.fn()))
      .resolves.toMatchObject({ ok: false, code: "file_too_large", maxBytes: limit });
    expect(native).toHaveBeenCalledTimes(1);
  });

  it("says when a proof is one byte over the 100 MB limit", () => {
    expect(tooLargeMessage(largeFileLimit + 1)).toBe("This file is 1 byte over the 100 MB limit.");
  });

  it("refuses an empty file before starting a request", async () => {
    await expect(uploadFile(item({ sizeBytes: 0 }), "verification_document", jest.fn()))
      .resolves.toMatchObject({ ok: false, code: "file_empty" });
    expect(native).not.toHaveBeenCalled();
  });

  it("stats a local file that the picker did not size", async () => {
    jest.mocked(getInfoAsync).mockResolvedValue({
      exists: true, isDirectory: false, uri: "file:///proof.pdf", size: 21 * mib, modificationTime: 0,
    });
    await expect(uploadFile(item({ sizeBytes: null }), "verification_document", jest.fn()))
      .resolves.toMatchObject({ ok: false, code: "file_too_large", maxBytes: 20 * mib });
    expect(native).not.toHaveBeenCalled();
  });

  it("reports the server's structured 413 limit and distinguishes an edge refusal and timeout", async () => {
    task(jest.fn()
      .mockResolvedValueOnce(response(413, { error: "file_too_large", maxBytes: 20 * mib }))
      .mockResolvedValueOnce({ status: 413, body: "<html>Too large</html>", headers: {} })
      .mockResolvedValueOnce({ status: 524, body: "<html>Timeout</html>", headers: {} }));
    const proof = item({ sizeBytes: 42 * mib });
    await expect(uploadFile(proof, "fulfilment_proof", jest.fn())).resolves.toMatchObject({
      ok: false, code: "file_too_large", maxBytes: 20 * mib,
      error: "This file is 42 MiB. The limit for this upload is 20 MiB.",
    });
    await expect(uploadFile(proof, "fulfilment_proof", jest.fn()))
      .resolves.toMatchObject({ ok: false, code: "upload_request_too_large" });
    await expect(uploadFile(proof, "fulfilment_proof", jest.fn()))
      .resolves.toMatchObject({ ok: false, code: "upload_check_timeout" });
  });

  it("stops a stalled transfer but gives the server a separate checking window", async () => {
    const cancel = task(() => new Promise(() => {}));
    const proof = item({ sizeBytes: largeFileLimit });
    const stalled = uploadFile(proof, "fulfilment_proof", jest.fn());
    await jest.advanceTimersByTimeAsync(46_000);
    await expect(stalled).resolves.toMatchObject({ ok: false, code: "upload_stalled" });
    expect(cancel).toHaveBeenCalledTimes(1);

    const progress = jest.fn();
    const checking = uploadFile(proof, "fulfilment_proof", progress);
    await jest.advanceTimersByTimeAsync(0);
    native.mock.lastCall?.[1]?.onProgress?.({ bytesSent: largeFileLimit, totalBytes: largeFileLimit });
    expect(progress).toHaveBeenLastCalledWith(1);
    await jest.advanceTimersByTimeAsync(46_000);
    expect(cancel).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(84_000);
    await expect(checking).resolves.toMatchObject({ ok: false, code: "upload_check_timeout" });
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it("lets a paced maximum-size transfer keep moving until the independent total budget", async () => {
    const cancel = task(() => new Promise(() => {}));
    const proof = item({ sizeBytes: largeFileLimit });
    const onProgress = jest.fn();
    const result = uploadFile(proof, "fulfilment_proof", onProgress);
    await jest.advanceTimersByTimeAsync(0);
    const progress = native.mock.lastCall?.[1]?.onProgress;
    for (let step = 1; step <= 10; step++) {
      await jest.advanceTimersByTimeAsync(40_000);
      progress?.({ bytesSent: step * (largeFileLimit / 20), totalBytes: largeFileLimit });
    }
    expect(cancel).not.toHaveBeenCalled();
    expect(onProgress).toHaveBeenLastCalledWith(0.5);
    await jest.advanceTimersByTimeAsync(40_000);
    await expect(result).resolves.toMatchObject({ ok: false, code: "upload_transfer_timeout" });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("keeps the key after a dropped connection and honors Retry-After before accepting replay", async () => {
    task(jest.fn()
      .mockRejectedValueOnce(new Error("Lost connection"))
      .mockResolvedValueOnce({ ...response(409, { error: "upload_in_progress" }), headers: { "retry-after": "3" } })
      .mockResolvedValueOnce(response(200, { file: { fileId: "file_ready", state: "ready", purpose: "fulfilment_proof" } })));
    const proof = item();
    await expect(uploadFile(proof, "fulfilment_proof", jest.fn())).resolves.toMatchObject({
      ok: false, code: "upload_network_error",
    });
    const retry = uploadFile(proof, "fulfilment_proof", jest.fn());
    await jest.advanceTimersByTimeAsync(2999);
    expect(native).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1);
    await expect(retry).resolves.toEqual({ ok: true, fileId: "file_ready" });
    const keys = native.mock.calls.map((call) => call[1]?.headers?.["Idempotency-Key"]);
    expect(keys[0]).toEqual(expect.any(String));
    expect(keys).toEqual([keys[0], keys[0], keys[0]]);
  });

  it("cancels one of two simultaneous uploads without affecting the other", async () => {
    const cancels = [jest.fn(async () => {}), jest.fn(async () => {})];
    let finishSecond: (value: ReturnType<typeof response>) => void = () => {};
    native.mockReturnValueOnce({ uploadAsync: () => new Promise(() => {}), cancel: cancels[0] } as never)
      .mockReturnValueOnce({
        uploadAsync: () => new Promise((resolve) => { finishSecond = resolve; }),
        cancel: cancels[1],
      } as never);
    const controller = new AbortController();
    const first = uploadFile(item(), "fulfilment_proof", jest.fn(), { signal: controller.signal });
    const second = uploadFile(item({ key: "up_2" }), "fulfilment_proof", jest.fn());
    await jest.advanceTimersByTimeAsync(0);
    controller.abort();
    await expect(first).resolves.toMatchObject({ ok: false, code: "upload_cancelled" });
    expect(cancels[0]).toHaveBeenCalledTimes(1);
    expect(cancels[1]).not.toHaveBeenCalled();
    expect(native.mock.calls[0][1]?.headers?.["Idempotency-Key"])
      .not.toBe(native.mock.calls[1][1]?.headers?.["Idempotency-Key"]);
    finishSecond(response());
    await expect(second).resolves.toEqual({ ok: true, fileId: "file_ready" });
  });
});
