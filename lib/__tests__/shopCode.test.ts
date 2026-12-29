import * as api from "@/lib/api";
import { setCurrentShop } from "@/lib/shopContext";
import { printTypes, readShopCode, type ShopCode, type ShopPrint } from "@/lib/shopCode";
import { setLiveOwner } from "@/lib/live";

jest.mock("expo/fetch", () => ({ fetch: (...args: Parameters<typeof fetch>) => fetch(...args) }));

const row: ShopCode = {
  shopId: "selected", shopName: "Shop", paused: false, version: 1, signStatus: "not_ordered",
  code: "AB-0001", url: "https://gridgo.talasora.com/s/AB-0001", stats: { scansThisWeek: 3, orders: 2, newUsers: 0 },
};
const result = (shopCode: ShopCode) => ({
  ok: true, status: 200, text: async () => JSON.stringify({ shopCode }),
}) as Response;
const bytes = new Uint8Array([0, 255, 140, 0]).buffer;
const fileResponse = (mime: string, data = bytes) => ({
  ok: true, status: 200,
  headers: { get: (name: string) => name === "content-type" ? mime : null },
  arrayBuffer: async () => data,
}) as unknown as Response;

beforeEach(() => {
  setCurrentShop("selected");
  api.setToken("credential");
});
afterEach(() => {
  jest.restoreAllMocks();
  api.setToken(null);
  setCurrentShop(null);
  setLiveOwner(null);
});

it("reads the selected shop and requests a sign once on the authenticated routes", async () => {
  const fetch = jest.spyOn(global, "fetch")
    .mockResolvedValueOnce(result(row))
    .mockResolvedValueOnce(result({ ...row, signStatus: "requested" }));
  await expect(api.getShopCode("selected")).resolves.toEqual(row);
  await expect(api.requestShopSign("selected")).resolves.toMatchObject({ signStatus: "requested" });
  expect(fetch.mock.calls[0][0]).toMatch(/\/me\/shop-code$/);
  expect(fetch.mock.calls[1][0]).toMatch(/\/me\/shop-code\/sign$/);
  expect(fetch.mock.calls[1][1]).toMatchObject({ method: "POST", body: "{}", headers: {
    Authorization: "Bearer credential", "X-GRIDGO-Role": "supplier", "X-GRIDGO-Shop-Id": "selected",
  } });
});

it.each([{ shopId: "other" }, { code: "A1-0001" }, { url: row.url + "?id=other" },
  { url: row.url.replace("AB", "CD") }, { stats: { ...row.stats, orders: -1 } }])(
  "rejects a mismatched or malformed projection", (change) => {
    expect(() => readShopCode({ shopCode: { ...row, ...change } }, "selected")).toThrow();
  },
);

it.each(Object.keys(printTypes) as ShopPrint[])("downloads %s as authenticated bytes", async (file) => {
  const fetch = jest.spyOn(global, "fetch").mockResolvedValue(fileResponse(printTypes[file] + "; charset=utf-8"));
  await expect(api.downloadShopPrint(file)).resolves.toBe(bytes);
  expect(fetch.mock.calls[0][0]).toBe(`${api.getApiBase()}/me/shop-code/${file}`);
  expect(fetch.mock.calls[0][1]).toMatchObject({ redirect: "manual", headers: {
    Accept: printTypes[file], Authorization: "Bearer credential",
    "X-GRIDGO-Role": "supplier", "X-GRIDGO-Shop-Id": "selected",
  } });
});

it("never exports a closed route, HTML, an empty response or a previous account’s bytes", async () => {
  jest.spyOn(global, "fetch")
    .mockResolvedValueOnce({ ok: false, status: 404, text: async () => "{}" } as Response)
    .mockResolvedValueOnce(fileResponse("text/html"))
    .mockResolvedValueOnce(fileResponse("application/pdf", new ArrayBuffer(0)))
    .mockResolvedValueOnce({ ...fileResponse("application/pdf"), arrayBuffer: async () => {
      setLiveOwner("next");
      return bytes;
    } } as Response);
  await expect(api.downloadShopPrint("sign.pdf")).rejects.toMatchObject({ status: 404 });
  await expect(api.downloadShopPrint("sign.pdf")).rejects.toThrow("not available");
  await expect(api.downloadShopPrint("sign.pdf")).rejects.toThrow("empty");
  await expect(api.downloadShopPrint("sign.pdf")).rejects.toThrow("account changed");
});
