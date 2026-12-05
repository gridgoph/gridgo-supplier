import * as api from "@/lib/api";
import { expressArtworkReads } from "@/lib/expressOrder";

const mockNativeFetch = jest.fn();
jest.mock("expo/fetch", () => ({ fetch: (...args: unknown[]) => mockNativeFetch(...args) }));

const path = "/orders/order_1/express/artwork/revised";
const read = { fileId: "revised", previewPath: path + "/preview", downloadPath: path + "/download" };
const originalFetch = global.fetch;

beforeEach(() => {
  api.setToken("supplier-test-session");
  api.setWorkerToken("test-shop-turn");
});
afterEach(() => {
  api.setWorkerToken(null);
  api.setToken(null);
  global.fetch = originalFetch;
  jest.clearAllMocks();
});

it("answers for the offered ID with the current shop worker and the wire decision", async () => {
  const result = { expressOrder: { fileReplacement: { latest: { shopAnswer: "timed_out" } } } };
  global.fetch = jest.fn().mockResolvedValue(new Response(JSON.stringify(result)));
  await expect(api.respondToFileReplacement("order_1", "replacement_2", "decline")).resolves.toEqual(result);
  expect(global.fetch).toHaveBeenCalledWith(expect.stringMatching(/\/orders\/order_1\/express\/file-replacement\/respond$/),
    expect.objectContaining({ method: "POST", body: JSON.stringify({ id: "replacement_2", decision: "decline" }),
      headers: expect.objectContaining({ "X-GRIDGO-Role": "supplier", "X-GRIDGO-Worker-Token": "test-shop-turn" }) }));
});

it.each(["preview", "download"] as const)("resolves a fresh guarded %s without forwarding shop credentials to storage", async (kind) => {
  const url = "https://storage.example/signed";
  mockNativeFetch.mockResolvedValueOnce(new Response(null, { status: 307, headers: { Location: url } }));
  await expect(api.scopedArtworkUrl(read, kind)).resolves.toBe(url);
  expect(mockNativeFetch).toHaveBeenCalledTimes(1);
  expect(mockNativeFetch).toHaveBeenCalledWith(expect.stringContaining(path + "/" + kind),
    expect.objectContaining({ redirect: "manual", headers: expect.objectContaining({
      Authorization: "Bearer supplier-test-session", "X-GRIDGO-Worker-Token": "test-shop-turn",
    }) }));
});

it("uses only the projected paths belonging to this order and file", () => {
  const job = { id: "order_1", orderType: "express", expressOrder: { artworkReads: [
    read, { ...read, downloadPath: "https://storage.example/other" }, { ...read, fileId: "original" },
  ] } };
  expect(expressArtworkReads(job)).toEqual([read]);
});

it("stops at a refused scoped read", async () => {
  global.fetch = jest.fn();
  mockNativeFetch.mockResolvedValueOnce(new Response(JSON.stringify({ error: "forbidden" }), { status: 403 }));
  await expect(api.scopedArtworkUrl(read, "preview")).rejects.toMatchObject({ status: 403 });
  expect(global.fetch).not.toHaveBeenCalled();
});
