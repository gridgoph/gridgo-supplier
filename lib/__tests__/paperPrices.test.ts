import * as api from "@/lib/api";
import { amountText, buildPaperPatch, columns, feeKey, rateKey, readPaperPrices, scanSizes, tiers } from "@/lib/paperPrices";
import { setCurrentShop } from "@/lib/shopContext";
import { paper, staffPaper } from "@/test/fixtures/paperPrices";

jest.mock("expo/fetch", () => ({ fetch: (...args: Parameters<typeof fetch>) => fetch(...args) }));

it("uses authenticated, selected-shop GET and sparse PATCH and rejects a different shop", async () => {
  setCurrentShop("shop");
  api.setToken("fixture");
  const fetch = jest.spyOn(global, "fetch").mockResolvedValue({
    ok: true, status: 200, text: async () => JSON.stringify({ paperPrices: paper }),
  } as Response);
  try {
    await expect(api.getPaperPrices("shop")).resolves.toEqual(paper);
    const edit = { expectedVersion: paper.version, services: { plans: false } };
    await expect(api.savePaperPrices("shop", edit)).resolves.toEqual(paper);
    for (const [url, options] of fetch.mock.calls) {
      expect(url).toMatch(/\/me\/paper-prices$/);
      expect(options?.headers).toMatchObject({
        Authorization: "Bearer fixture", "X-GRIDGO-Role": "supplier", "X-GRIDGO-Shop-Id": "shop",
      });
    }
    expect(fetch.mock.calls[1][1]).toMatchObject({ method: "PATCH", body: JSON.stringify(edit) });
    await expect(api.getPaperPrices("other")).rejects.toThrow();
  } finally {
    fetch.mockRestore();
    setCurrentShop(null);
    api.setToken(null);
  }
});

it("projects switches only, even on an overfilled staff response", () => {
  expect(readPaperPrices({ paperPrices: { ...paper, canEdit: false } }, "shop")).toEqual(staffPaper);
  expect(buildPaperPatch(staffPaper, { documents: false, width: 24, twoSided: false }).patch)
    .toEqual({ expectedVersion: paper.version, services: { documents: false } });
});

it("preserves untouched and fractional tiers and omits unchanged inputs", () => {
  const [bw, light, full] = tiers.documents;
  expect(amountText(755)).toBe("7.55");
  expect(buildPaperPatch(paper, {
    [rateKey("doc", "a4", light)]: "7.55", [rateKey("doc", "a4", bw)]: "5.00", [rateKey("doc", "a4", full)]: "15",
    "size:a3": true, twoSided: false, plans: false, width: 24,
  }).patch).toEqual({
    expectedVersion: paper.version, listings: [{ itemId: "doc", expressPricing: { a4: { full: 1500 } } }],
    sizes: { documents: { a3: true } }, twoSided: false, services: { plans: false }, printerWidthInches: 24,
  });
  for (const text of ["1.01", "0", "-2", "1,5", "1.555"]) {
    expect(() => buildPaperPatch(paper, { [rateKey("doc", "a4", light)]: text })).toThrow();
  }
});

it("keeps table pairs together and legacy sizes independent, including 36×42", () => {
  const plan = paper.listings[1];
  expect(columns(plan)).toEqual([["a2", "20x30"], ["a1", "24x36"], ["30x40"], ["a0", "36x42"]]);
  const legacy = { ...plan, table: false };
  expect(columns(legacy)).toHaveLength(7);
  expect(buildPaperPatch({ ...paper, listings: [legacy] }, {
    [rateKey("plan", "36x42", tiers.plans[3])]: "95", "size:24x36": false, trueScale: false,
  }).patch).toEqual({
    expectedVersion: paper.version, sizes: { plans: { "24x36": false } }, trueScale: false,
    listings: [{ itemId: "plan", expressPricing: { plans: { blue_paper: { "36x42": { blue: 9500 } } } } }],
  });
  expect(() => buildPaperPatch(paper, { width: 24, [rateKey("plan", "a0", tiers.plans[0])]: "90" })).toThrow(/wider/);
});

it("requires a remaining rate, protects read-only listings, and counts explicit removals", () => {
  const item = { ...paper.listings[0], expressPricing: { a4: { bw: 500 } } };
  const clear = { [rateKey("doc", "a4", tiers.documents[0])]: "" };
  expect(buildPaperPatch(paper, clear)).toMatchObject({ removed: 1, patch: { listings: [{ expressPricing: { a4: { bw: null } } }] } });
  expect(() => buildPaperPatch({ ...paper, listings: [item] }, clear)).toThrow(/at least one/);
  expect(buildPaperPatch({ ...paper, listings: [{ ...item, editable: false }] }, clear).patch).toBeNull();
});

it("checks width and fee limits per scanner without clearing saved wider fees", () => {
  expect(scanSizes(297)).toEqual(["a4", "a3", "other"]);
  expect(scanSizes(610)).toContain("24x36");
  expect(scanSizes(914)).toContain("36x42");
  expect(buildPaperPatch(paper, {
    "mm:line1": 297, "enabled:line2": true, "mm:line2": 914, [feeKey("line2", "a0")]: "25.75",
  }).patch).toEqual({ expectedVersion: paper.version, scanners: [
    { supplierServiceId: "line1", maxScanWidthMm: 297 },
    { supplierServiceId: "line2", maxScanWidthMm: 914, enabled: true, scanFeesMinor: { a0: 2575 } },
  ] });
  expect(() => buildPaperPatch(paper, { "enabled:line2": true })).toThrow(/widest/);
  expect(() => buildPaperPatch(paper, { [feeKey("line1", "a1")]: "4.99" })).toThrow(/scan fee/);
  expect(() => buildPaperPatch(paper, { "mm:line1": 297, [feeKey("line1", "a1")]: "21" })).toThrow(/wider/);
});

it("refuses malformed rates before a broken price can appear as an empty box", () => {
  const bad = { ...paper.listings[0], expressPricing: { a4: { full: 12.34 } } };
  expect(() => readPaperPrices({ paperPrices: { ...paper, listings: [bad] } }, "shop")).toThrow();
  expect(() => readPaperPrices({ paperPrices: { ...paper, version: "" } }, "shop")).toThrow();
});

it("clears a configured zero separately from an untouched fee and still requires positive print rates", () => {
  const row = { ...paper, minimumScanFeeMinor: 0, scanners: [{ ...paper.scanners[0], scanFeesMinor: { a4: 0 } }] };
  expect(buildPaperPatch(row, { [feeKey("line1", "a4")]: "0" }).patch).toBeNull();
  expect(buildPaperPatch(row, { [feeKey("line1", "a4")]: "" })).toEqual({
    removed: 1, patch: { expectedVersion: paper.version, scanners: [{ supplierServiceId: "line1", scanFeesMinor: { a4: null } }] },
  });
  expect(() => buildPaperPatch(row, { [rateKey("doc", "a4", tiers.documents[0])]: "0" })).toThrow(/above zero/);
});
