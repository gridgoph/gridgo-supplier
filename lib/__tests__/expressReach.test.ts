import { expressReach, takesExpress, EXPRESS_NO_PRODUCT_LABEL } from "@/lib/expressReach";
import { normalizeListing, type BoardPage, type Listing } from "@/lib/listings";
import { normalizeShopStatus, statusPillLabel } from "@/lib/shopStatus";

function docs(overrides: Record<string, unknown> = {}): Listing {
  const listing = normalizeListing({
    id: "sci_docs",
    supplierServiceId: "svc_1",
    name: "Document printing",
    subcategoryCode: "document_printing",
    pricingUnit: "per_page",
    basePriceMinor: 300,
    printLayouts: ["fit_to_paper"],
    version: 1,
    ...overrides,
  });
  if (!listing) throw new Error("unreadable listing");
  return listing;
}

function flyers(): Listing {
  const listing = normalizeListing({
    id: "sci_flyers",
    supplierServiceId: "svc_2",
    name: "Flyers",
    subcategoryCode: "flyers",
    pricingUnit: "per_unit",
    basePriceMinor: 4500,
    version: 1,
  });
  if (!listing) throw new Error("unreadable listing");
  return listing;
}

const page = (listings: Listing[], more: Partial<BoardPage> = {}): BoardPage => ({
  listings,
  nextCursor: null,
  total: listings.length,
  ...more,
});

describe("whether Express reaches a client (UX review S-02)", () => {
  it("counts a document listing on the board with its Express switch on", () => {
    expect(takesExpress(docs({ express: true }))).toBe(true);
    expect(expressReach(page([flyers(), docs({ express: true })]))).toEqual({ kind: "taking" });
  });

  it("does not count a listing whose switch is off, that is hidden, or that has no print layout", () => {
    expect(takesExpress(docs({ express: false }))).toBe(false);
    expect(takesExpress(docs({ express: true, active: false }))).toBe(false);
    expect(takesExpress(docs({ express: true, printLayouts: [] }))).toBe(false);
  });

  it("names the product that could take Express when none does", () => {
    expect(expressReach(page([flyers(), docs({ express: false })]))).toEqual({
      kind: "no_product",
      listing: { id: "sci_docs", name: "Document printing" },
    });
    expect(expressReach(page([flyers()]))).toEqual({ kind: "no_product", listing: null });
  });

  it("says nothing extra when it cannot see every product, or could not read them", () => {
    expect(expressReach(null)).toEqual({ kind: "unknown" });
    expect(expressReach(page([flyers()], { total: 80 }))).toEqual({ kind: "unknown" });
    expect(expressReach(page([flyers()], { nextCursor: "c2" }))).toEqual({ kind: "unknown" });
  });

  it("stops the pill from saying Express on when no product takes it", () => {
    const status = normalizeShopStatus({
      version: 1,
      hours: { version: 1, schedule: { week: [], closures: [] }, temporarilyClosed: false },
      todayHours: [],
      isOpenNow: true,
      nextOpeningAt: null,
      expressEnabled: true,
      nightJobs: "off",
      nightWindow: null,
      printerDemandPings: false,
      pausedUntil: null,
    });
    if (!status) throw new Error("unreadable status");
    const now = new Date("2026-12-03T10:00:00+08:00");
    expect(statusPillLabel(status, now, { kind: "no_product", listing: null })).toBe(EXPRESS_NO_PRODUCT_LABEL);
    expect(statusPillLabel(status, now, { kind: "taking" })).toBe("Express on");
    expect(statusPillLabel(status, now, { kind: "unknown" })).toBe("Express on");
    expect(statusPillLabel({ ...status, expressEnabled: false }, now, { kind: "no_product", listing: null })).toBe(
      "Express off",
    );
  });
});
