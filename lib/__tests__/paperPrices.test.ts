import * as api from "@/lib/api";
import { amountText, buildPaperPatch, columns, feeKey, rateKey, readPaperPrices, scanSizes, tiers } from "@/lib/paperPrices";
import { setCurrentShop } from "@/lib/shopContext";
import { legacyPaper, paper, staffPaper } from "@/test/fixtures/paperPrices";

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
  const item = { ...paper.listings[0], table: true, expressPricing: { a4: { bw: 500 } } };
  const clear = { [rateKey("doc", "a4", tiers.documents[0])]: "" };
  expect(buildPaperPatch({ ...paper, listings: [{ ...paper.listings[0], table: true }] }, clear)).toMatchObject({ removed: 1, patch: { listings: [{ expressPricing: { a4: { bw: null } } }] } });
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

const [bw, light, full] = tiers.documents;
const legacy = legacyPaper.listings[0];
const withDocument = (overrides: Partial<typeof legacy>) => ({ ...paper, listings: [{ ...legacy, ...overrides }] });

it("compares exact fallback amounts, including the first edit on a listing with no matrix", () => {
  const draft = {
    [rateKey("doc", "long", bw)]: "3.00", [rateKey("doc", "long", light)]: "5", [rateKey("doc", "long", full)]: "5",
  };
  for (const row of [legacyPaper, withDocument({ expressPricing: null, approvedExpressPricing: null })]) {
    expect(buildPaperPatch(row, draft)).toEqual({ patch: null, removed: 0 });
    expect(buildPaperPatch(row, { ...draft, [rateKey("doc", "long", light)]: "8", twoSided: false, "size:long": false }))
      .toEqual({ removed: 0, patch: { expectedVersion: row.version, twoSided: false, sizes: { documents: { long: false } },
        listings: [{ itemId: "doc", expressPricing: { long: { light: 800 } } }] } });
  }
  expect(legacy.expressPricing?.long).toBeUndefined();
  expect(legacy.conversionPrices?.long?.light).toBe(500);
});

it("never sends a locked paper, a missing option or a read-only listing alongside a safe edit", () => {
  const draft = { [rateKey("doc", "a3", bw)]: "8", [rateKey("doc", "short", full)]: "12", [rateKey("doc", "a4", light)]: "8" };
  for (const row of [legacyPaper, withDocument({ readOnlySizes: undefined })]) {
    expect(buildPaperPatch(row, draft).patch?.listings).toEqual([{ itemId: "doc", expressPricing: { a4: { light: 800 } } }]);
  }
  expect(buildPaperPatch(withDocument({ readOnlyReason: "legacy_conversion_changed" }), draft).patch).toBeNull();
});

it("protects legacy B&W, full, fallback, last and pending conversion rates but allows a stored optional light removal", () => {
  const clear = (size: string, ink: typeof bw) => ({ [rateKey("doc", size, ink)]: "" });
  for (const draft of [clear("a4", bw), clear("a4", full), clear("long", light), clear("short", bw)]) {
    expect(() => buildPaperPatch(legacyPaper, draft)).toThrow(/switch/i);
  }
  const onlyLight = withDocument({ expressPricing: { a4: { light: 600 } } });
  expect(() => buildPaperPatch(onlyLight, clear("a4", light))).toThrow(/switch/i);
  const pending = withDocument({ reviewStatus: "pending", approvedExpressPricing: { short: { bw: 200 } } });
  expect(() => buildPaperPatch(pending, clear("a4", light))).toThrow(/switch/i);
  expect(buildPaperPatch(legacyPaper, clear("a4", light))).toMatchObject({
    removed: 1, patch: { listings: [{ expressPricing: { a4: { light: null } } }] },
  });
});

it.each([
  { conversionPrices: { long: { bw: 0 } } }, { conversionPrices: { long: { light: 2.5 } } },
  { conversionPrices: { long: { unknown: 200 } } }, { readOnlySizes: { a3: false } },
  { expressPricing: { a4: { full: 0 } } }, { readOnlyReason: 3 },
])("rejects invalid print prices or protection metadata %j", invalid => {
  expect(() => readPaperPrices({ paperPrices: withDocument(invalid as Partial<typeof legacy>) }, paper.shopId)).toThrow();
});
