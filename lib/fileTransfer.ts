import { File as DeviceFile, UploadType } from "expo-file-system";

import { MIB, type UploadSource } from "@/lib/fileUploadPolicy";

const STALL_MS = 45_000;
const CHECK_MS = 130_000;

export type TransferCode =
  | "upload_cancelled"
  | "upload_stalled"
  | "upload_transfer_timeout"
  | "upload_check_timeout"
  | "upload_network_error";

export const TRANSFER_MESSAGES: Record<TransferCode, string> = {
  upload_cancelled: "Upload cancelled. You can send this file again.",
  upload_stalled: "The upload stopped moving. Check your connection and try again.",
  upload_transfer_timeout: "This upload is taking too long. Try again on a stronger connection.",
  upload_check_timeout: "Checking took too long. Try again to see if GRIDGO saved your file.",
  upload_network_error: "The connection dropped before GRIDGO confirmed your file. Try again.",
};

type TransferResponse = { status: number; text: string; retryAfter?: string | null };
type Progress = (sent: number, total: number) => void;
type Transfer = { response: Promise<TransferResponse>; cancel: () => void };

export function sendMultipart({
  source, url, purpose, headers, onProgress, signal,
}: {
  source: UploadSource & { sizeBytes: number };
  url: string;
  purpose: string;
  headers: Record<string, string>;
  onProgress: (fraction: number) => void;
  signal?: AbortSignal;
}): Promise<TransferResponse | TransferCode> {
  return new Promise((resolve) => {
    let settled = false;
    let sending = true;
    let lastBytes = 0;
    let stallTimer: ReturnType<typeof setTimeout>;
    let phaseTimer: ReturnType<typeof setTimeout>;
    let transfer: Transfer | undefined;

    function clearTimers() {
      clearTimeout(stallTimer);
      clearTimeout(phaseTimer);
    }

    function finish(result: TransferResponse | TransferCode, cancel = false) {
      if (settled) return;
      settled = true;
      clearTimers();
      signal?.removeEventListener("abort", abort);
      resolve(result);
      if (cancel) {
        try {
          transfer?.cancel();
        } catch {
          // The native task may have ended before cancellation reached it.
        }
      }
    }

    function abort() {
      finish("upload_cancelled", true);
    }

    function armStall() {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => finish("upload_stalled", true), STALL_MS);
    }

    function progress(sent: number, total: number) {
      if (settled || !sending) return;
      if (total > 0 && sent >= total) {
        sending = false;
        clearTimers();
        phaseTimer = setTimeout(() => finish("upload_check_timeout", true), CHECK_MS);
        onProgress(1);
        return;
      }
      if (sent <= lastBytes) return;
      lastBytes = sent;
      armStall();
      if (total > 0) onProgress(sent / total);
    }

    if (signal?.aborted) {
      abort();
      return;
    }
    signal?.addEventListener("abort", abort, { once: true });
    armStall();
    // Allow roughly 2 Mbps plus setup time, within the origin's 15-minute receive timeout.
    const sendMs = Math.min(15 * 60_000, 60_000 + Math.ceil(source.sizeBytes / MIB) * 4_000);
    phaseTimer = setTimeout(() => finish("upload_transfer_timeout", true), sendMs);

    try {
      transfer = source.file
        ? webMultipart(source.file, source.fileName, url, purpose, headers, progress)
        : nativeMultipart(source, url, purpose, headers, progress);
      if (settled) transfer.cancel();
      void transfer.response.then(
        (response) => finish(response),
        (error: unknown) => {
          // Android's native read timeout can fire before the JS checking budget.
          const timedOut = error instanceof Error && /timed? out|timeout/i.test(error.message);
          finish(!sending && timedOut ? "upload_check_timeout" : "upload_network_error");
        },
      );
    } catch {
      finish("upload_network_error");
    }
  });
}

function nativeMultipart(
  source: UploadSource, url: string, purpose: string, headers: Record<string, string>, progress: Progress,
): Transfer {
  // SDK 57's modern task streams multipart data. The legacy iOS task
  // builds the entire multipart body in memory before sending it.
  const task = new DeviceFile(source.uri).createUploadTask(url, {
    httpMethod: "POST",
    uploadType: UploadType.MULTIPART,
    fieldName: "file",
    mimeType: source.mimeType ?? undefined,
    parameters: { purpose },
    headers,
    onProgress: (event) => progress(event.bytesSent, event.totalBytes),
  });

  return {
    response: task.uploadAsync().then((response) => {
      const retryHeader = Object.entries(response.headers ?? {})
        .find(([name]) => name.toLowerCase() === "retry-after");
      return { status: response.status, text: response.body, retryAfter: retryHeader?.[1] };
    }),
    cancel: () => task.cancel(),
  };
}

function webMultipart(
  file: File, fileName: string, url: string, purpose: string, headers: Record<string, string>, progress: Progress,
): Transfer {
  const xhr = new XMLHttpRequest();
  const response = new Promise<TransferResponse>((resolve, reject) => {
    const form = new FormData();
    form.append("purpose", purpose);
    form.append("file", file, fileName);
    xhr.open("POST", url);
    xhr.responseType = "text";
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);

    if (xhr.upload) {
      xhr.upload.onprogress = (event) => progress(event.loaded, event.lengthComputable ? event.total : 0);
      xhr.upload.onload = (event) => progress(Math.max(event.loaded, 1), Math.max(event.loaded, 1));
    }
    xhr.onload = () => resolve({
      status: xhr.status,
      text: xhr.responseText,
      retryAfter: xhr.getResponseHeader("Retry-After"),
    });
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => reject(new Error("Upload interrupted"));
    xhr.send(form);
  });
  return { response, cancel: () => xhr.abort() };
}
