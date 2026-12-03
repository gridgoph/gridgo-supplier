import {
  expressLayoutNotice,
  expressNeedsPlanPrices,
  expressNeedsPrintLayouts,
  offersAnyExpress,
  offersExpressSwitch,
  offersPlanExpress,
  showPlanExpressSwitch,
} from "@/lib/express";
import {
  EXPRESS_PLAN_PRICES_FIX,
  EXPRESS_PLAN_PRICES_REQUIRED,
  expressPricingPayload,
  planDraftFrom,
  planPricesReviewNote,
  planPricesSummary,
  readExpressPricing,
  readPlanDraft,
  samePlanDraft,
} from "@/lib/expressPlanPricing";
import { draftFrom, listingSavePatch, planPricesHold } from "@/lib/listingDraft";
import { normalizeListing, type Listing } from "@/lib/listings";

const plans = { subcategoryCode: "blueprint_cad_plotting", pricingUnit: "per_unit" } as const;

function planListing(overrides: Record<string, unknown> = {}): Listing {
  const listing = normalizeListing({
    id: "sci_plans",
    supplierServiceId: "svc_1",
    name: "Blueprint plotting",
    basePriceMinor: 5000,
    printLayouts: ["fit_to_paper"],
    version: 3,
    ...plans,
    ...overrides,
  });
  if (!listing) throw new Error("unreadable listing");
  return listing;
}

describe("which listings can take Express Plans", () => {
  it("takes a blueprint listing sold per sheet or per page at one price", () => {
    expect(offersPlanExpress(plans)).toBe(true);
    expect(offersPlanExpress({ ...plans, pricingUnit: "per_page" })).toBe(true);
    expect(offersPlanExpress({ ...plans, pricingUnit: "per_sqft" })).toBe(false);
    expect(offersPlanExpress({ ...plans, pricingUnit: "per_page", pricedByColour: true })).toBe(false);
    expect(offersPlanExpress({ subcategoryCode: "document_printing", pricingUnit: "per_page" })).toBe(false);
  });

  it("keeps the documents switch to documents and offers either flow together", () => {
    expect(offersExpressSwitch(plans)).toBe(false);
    expect(offersAnyExpress(plans)).toBe(true);
    expect(offersAnyExpress({ subcategoryCode: "document_printing", pricingUnit: "per_page" })).toBe(true);
    expect(offersAnyExpress({ subcategoryCode: "tarpaulins_outdoor_banners", pricingUnit: "per_unit" })).toBe(false);
  });

  it("still shows the switch on a plans listing that is on Express but no longer fits", () => {
    expect(showPlanExpressSwitch({ ...plans, pricingUnit: "per_sqft", express: true })).toBe(true);
    expect(showPlanExpressSwitch({ ...plans, pricingUnit: "per_sqft", express: false })).toBe(false);
  });

  it("asks for plan prices and print layouts before Express Plans can quote", () => {
    const bare = planListing({ express: true });
    expect(expressNeedsPlanPrices(bare)).toBe(true);
    expect(expressLayoutNotice(bare)).toBe(EXPRESS_PLAN_PRICES_FIX);
    expect(expressNeedsPrintLayouts(planListing({ express: true, printLayouts: [] }))).toBe(true);

    const priced = planListing({
      express: true,
      expressPricing: { plans: { blue_paper: { "24x36": { blue: 5000 } } } },
    });
    expect(expressNeedsPlanPrices(priced)).toBe(false);
    expect(expressLayoutNotice(priced)).toBeNull();
    expect(expressNeedsPlanPrices(planListing({ express: false }))).toBe(false);
  });
});

describe("reading Express prices from GRIDGO", () => {
  it("keeps whole rows it can read and drops the rest", () => {
    expect(
      readExpressPricing({
        a4: { bw: 200, light: 400, full: 600 },
        long: { bw: 300 },
        plans: {
          whiteprint: { "20x30": { bw: 3000, colour: 5000 }, "24x36": { bw: 3500 }, b0: { bw: 1, colour: 1 } },
          blue_ink: { a1: { blue: 4500 } },
          sepia: { a1: { blue: 100 } },
        },
      }),
    ).toEqual({
      a4: { bw: 200, light: 400, full: 600 },
      plans: {
        whiteprint: { "20x30": { bw: 3000, colour: 5000 } },
        blue_ink: { a1: { blue: 4500 } },
      },
    });
    expect(readExpressPricing(null)).toBeUndefined();
  });

  it("turns saved plans into whole-peso fields and back", () => {
    const saved = { whiteprint: { "20x30": { bw: 3000, colour: 5000 } }, blue_paper: { a0: { blue: 12000 } } };
    const draft = planDraftFrom(saved);
    expect(draft).toEqual({
      "whiteprint:20x30:bw": "30",
      "whiteprint:20x30:colour": "50",
      "blue_paper:a0:blue": "120",
    });
    expect(readPlanDraft(draft)).toEqual({ ok: true, plans: saved });
    expect(samePlanDraft(draft, { ...draft, "blue_ink:a1:blue": "  " })).toBe(true);
    expect(planPricesSummary(saved)).toBe("Whiteprint 1 size · Blue paper 1 size");
  });
});

describe("what GRIDGO would refuse, named before saving", () => {
  it("asks for whole pesos above zero", () => {
    expect(readPlanDraft({ "blue_ink:a1:blue": "45.50" })).toMatchObject({
      ok: false,
      problem: { type: "blue_ink", size: "a1", message: "Blue ink A1: use whole pesos, like 45." },
    });
    expect(readPlanDraft({ "blue_ink:a1:blue": "0" })).toMatchObject({ ok: false });
  });

  it("asks for both Whiteprint inks on a size, or neither", () => {
    expect(readPlanDraft({ "whiteprint:24x36:bw": "35" })).toMatchObject({
      ok: false,
      problem: { message: "Whiteprint 24×36 in: price both B&W and colour, or leave both blank." },
    });
  });
});

describe("saving Express plan prices", () => {
  it("sends the plans with the document papers GRIDGO already holds", () => {
    const held = { a4: { bw: 200, light: 400, full: 600 }, plans: { blue_ink: { a1: { blue: 4500 } } } };
    expect(expressPricingPayload(held, { blue_paper: { a1: { blue: 5000 } } })).toEqual({
      a4: { bw: 200, light: 400, full: 600 },
      plans: { blue_paper: { a1: { blue: 5000 } } },
    });
    expect(expressPricingPayload({ plans: held.plans }, {})).toBeNull();
  });

  it("puts the prices in the save only when they moved, since they open review", () => {
    const listing = planListing({
      expressPricing: { a4: { bw: 200, light: 400, full: 600 }, plans: { blue_ink: { a1: { blue: 4500 } } } },
    });
    const untouched = draftFrom(listing);
    expect(listingSavePatch(untouched, 5000, undefined, listing)).not.toHaveProperty("expressPricing");

    const edited = {
      ...untouched,
      express: true,
      expressPlanPrices: { ...untouched.expressPlanPrices, "whiteprint:20x30:bw": "30", "whiteprint:20x30:colour": "50" },
    };
    expect(listingSavePatch(edited, 5000, undefined, listing)).toMatchObject({
      express: true,
      expressPricing: {
        a4: { bw: 200, light: 400, full: 600 },
        plans: { whiteprint: { "20x30": { bw: 3000, colour: 5000 } }, blue_ink: { a1: { blue: 4500 } } },
      },
    });
  });

  it("holds a save while Express is on with nothing priced or a price GRIDGO would refuse", () => {
    const draft = draftFrom(planListing());
    expect(planPricesHold(draft)).toBeNull();
    expect(planPricesHold({ ...draft, express: true })).toBe(EXPRESS_PLAN_PRICES_REQUIRED);
    expect(planPricesHold({ ...draft, expressPlanPrices: { "blue_paper:a2:blue": "12.5" } })).toMatch(/whole pesos/);
    expect(planPricesHold({ ...draft, express: true, expressPlanPrices: { "blue_paper:a2:blue": "40" } })).toBeNull();
    // A document listing has no plan prices to hold.
    expect(planPricesHold({ ...draft, subcategoryCode: "document_printing", pricingUnit: "per_page", express: true })).toBeNull();
  });

  it("says before saving that a price change waits on review", () => {
    expect(planPricesReviewNote({ changed: true, hasApprovedVersion: true, pendingReview: false })).toMatch(
      /review.*approved Express plan prices/,
    );
    expect(planPricesReviewNote({ changed: true, hasApprovedVersion: false, pendingReview: false })).toBe(
      "The GRIDGO Team reviews these prices with the rest of this listing.",
    );
    expect(planPricesReviewNote({ changed: false, hasApprovedVersion: true, pendingReview: false })).toBeNull();
  });
});
