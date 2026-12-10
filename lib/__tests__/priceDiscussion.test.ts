import type { Order } from "@/lib/api";
import {
  discussionLapsed,
  canDiscussPrice,
  canSendPrice,
  clampNote,
  discussionOpeningLine,
  discussionResult,
  listedPriceLine,
  listedSummary,
  parsePriceDiscussion,
  perUnitMinor,
  priceChangeLine,
  readPriceDraft,
} from "@/lib/priceDiscussion";

/** gridgo-api docs/EXPRESS_API.md "Price discussion", the documented example. */
const sent = {
  status: "price_sent",
  startedAt: "2026-12-03T00:00:15.000Z",
  deadlineAt: "2026-12-03T00:05:15.000Z",
  listedPrintingMinor: 3600,
  product: { type: "documents", code: "documents", unit: "page", unitCount: 12, requiresManualSelection: false },
  offer: {
    id: "4b8c0f1e-0000-4000-8000-000000000001",
    source: "discussion",
    sentAt: "2026-12-03T00:01:00.000Z",
    reason: "heavy_ink_or_photos",
    note: "Full-page photos",
    oldPrice: { printingMinor: 3600, perUnitMinor: 300, gridgoFeeMinor: 750 },
    newPrice: { printingMinor: 5001, perUnitMinor: 417, gridgoFeeMinor: 1049 },
    extrasMinor: 0,
    deliveryFeeMinor: 0,
    totalMinor: 6050,
  },
  resolvedAt: null,
  choiceDeadlineAt: null,
  destination: null,
};

const now = new Date("2026-12-03T00:00:30.000Z");
const offer = (overrides: Record<string, unknown> = {}) =>
  ({
    state: "supplier_assigned",
    supplierPriceMinor: 3600,
    shopAcceptance: { assignedAt: "2026-12-03T00:00:00.000Z", deadlineAt: "2026-12-03T00:01:00.000Z", workingMinutes: 0, windowSeconds: 60, status: "pending" },
    expressOrder: { acceptFlow: 2, product: { unit: "page", unitCount: 12 } },
    ...overrides,
  }) as unknown as Order;

describe("reading the discussion", () => {
  it("reads GRIDGO's documented shape", () => {
    const discussion = parsePriceDiscussion(sent);
    expect(discussion?.status).toBe("price_sent");
    expect(discussion?.listedPrintingMinor).toBe(3600);
    expect(discussion?.product).toEqual({ unit: "page", unitCount: 12 });
    expect(discussion?.offer?.newPrice.printingMinor).toBe(5001);
    expect(discussion?.offer?.reason).toBe("heavy_ink_or_photos");
  });

  it("drops what it cannot read rather than guessing", () => {
    expect(parsePriceDiscussion(null)).toBeNull();
    expect(parsePriceDiscussion({ status: "haggling" })).toBeNull();
    expect(parsePriceDiscussion({ ...sent, offer: { id: "x" } })?.offer).toBeNull();
  });
});

describe("Discuss price is offered", () => {
  it("to an Owner on an accept-first offer still inside its minute", () => {
    expect(canDiscussPrice(offer(), { staff: false, now })).toBe(true);
  });

  it("never to Staff, who do not see the shop's money", () => {
    expect(canDiscussPrice(offer(), { staff: true, now })).toBe(false);
  });

  it("once: not after a discussion has started on this job", () => {
    expect(canDiscussPrice(offer({ expressOrder: { acceptFlow: 2, priceDiscussion: sent } }), { staff: false, now })).toBe(false);
  });

  it("not once the minute is up, on a group order, or on a pay-first job", () => {
    expect(canDiscussPrice(offer(), { staff: false, now: new Date("2026-12-03T00:01:00.000Z"), clockKnown: true })).toBe(false);
    expect(canDiscussPrice(offer({ groupOrder: { memberCount: 3 } }), { staff: false, now })).toBe(false);
    expect(canDiscussPrice(offer({ expressOrder: {} }), { staff: false, now })).toBe(false);
  });

  it("without GRIDGO's time (a browser), stays offered while GRIDGO still says the offer is pending", () => {
    const late = new Date("2026-12-03T00:01:30.000Z"); // 30 s past the minute on this phone's clock
    expect(canDiscussPrice(offer(), { staff: false, now: late, clockKnown: false })).toBe(true);
    expect(canDiscussPrice(offer(), { staff: false, now: late, clockKnown: true })).toBe(false);
  });
});

describe("one card per job", () => {
  it("Send agreed price is there while discussing, before a card", () => {
    const discussing = parsePriceDiscussion({ ...sent, status: "discussing", offer: null });
    expect(canSendPrice(discussing, { staff: false, now })).toBe(true);
  });

  it("never while the deadline cannot be read", () => {
    const noDeadline = parsePriceDiscussion({ ...sent, status: "discussing", offer: null, deadlineAt: "soon" });
    expect(canSendPrice(noDeadline, { staff: false, now })).toBe(false);
    expect(canSendPrice(parsePriceDiscussion({ ...sent, status: "discussing", offer: null, deadlineAt: null }), { staff: false, now })).toBe(false);
  });

  it("and gone once the card is sent, the time is up, or for Staff", () => {
    const discussing = parsePriceDiscussion({ ...sent, status: "discussing", offer: null });
    expect(canSendPrice(parsePriceDiscussion(sent), { staff: false, now })).toBe(false);
    expect(canSendPrice(discussing, { staff: false, now: new Date("2026-12-03T00:05:15.000Z"), clockKnown: true })).toBe(false);
    expect(canSendPrice(discussing, { staff: true, now })).toBe(false);
  });

  it("without GRIDGO's time (a browser), the phone's clock alone never takes Send away or says time is up", () => {
    const discussing = parsePriceDiscussion({ ...sent, status: "discussing", offer: null });
    const late = new Date("2026-12-03T00:11:15.000Z"); // six minutes past the deadline on this phone
    expect(canSendPrice(discussing, { staff: false, now: late, clockKnown: false })).toBe(true);
    expect(discussionLapsed(discussing, late, false)).toBe(false);
    expect(discussionLapsed(discussing, late, true)).toBe(true);
    expect(discussionLapsed(discussing, now, true)).toBe(false);
    // GRIDGO's own status still ends it.
    expect(canSendPrice(parsePriceDiscussion({ ...sent, status: "timed_out", offer: null }), { staff: false, now, clockKnown: false })).toBe(false);
  });
});

describe("the new price", () => {
  it("must be higher than the listed price, with no ceiling", () => {
    expect(readPriceDraft("", 3600).error).toBe("Enter the new price.");
    expect(readPriceDraft("36", 3600).error).toBe("Make it higher than your listed price of ₱36.00.");
    expect(readPriceDraft("30.50", 3600).error).toMatch(/higher/);
    expect(readPriceDraft("12.345", 3600).error).toMatch(/pesos and centavos/);
    expect(readPriceDraft("54", 3600)).toEqual({ minor: 5400, error: null, lower: false });
    expect(readPriceDraft("1,000,000.00", 3600)).toEqual({ minor: 100_000_000, error: null, lower: false });
  });

  it("is said per page and against the listed price, live", () => {
    expect(priceChangeLine(5400, 3600, { unit: "page", unitCount: 12 })).toBe("₱4.50 per page · +₱18.00 from your listed price");
    expect(priceChangeLine(5400, 3600, { unit: "sheet", unitCount: 2 })).toBe("₱27.00 per sheet · +₱18.00 from your listed price");
    expect(priceChangeLine(5400, 3600, null)).toBe("+₱18.00 from your listed price");
  });

  it("rounds per unit half-up to a centavo, as GRIDGO does", () => {
    expect(perUnitMinor(5001, 12)).toBe(417);
    expect(perUnitMinor(3600, 12)).toBe(300);
    expect(perUnitMinor(3600, null)).toBeNull();
  });

  it("keeps the note to 100 characters", () => {
    expect(clampNote("x".repeat(140))).toHaveLength(100);
    expect(clampNote("Full-page photos")).toBe("Full-page photos");
  });
});

describe("words", () => {
  const discussion = parsePriceDiscussion(sent)!;

  it("the bar and the sheet name the listed price in the product's unit", () => {
    expect(listedPriceLine(discussion)).toBe("Your listed price ₱36.00 (₱3.00 per page)");
    expect(listedSummary(3600, discussion.product)).toBe("Your listed price: ₱36.00 · ₱3.00 per page · 12 pages");
  });

  it("the chat opens with the shop's name", () => {
    expect(discussionOpeningLine("Sample Print Hub")).toBe("Sample Print Hub wants to discuss the price");
    expect(discussionOpeningLine(null)).toBe("Your shop wants to discuss the price");
  });

  it("both results, said without blame", () => {
    expect(discussionResult({ ...discussion, status: "agreed" })).toMatchObject({ title: "Client agreed.", line: "It's on To do." });
    expect(discussionResult({ ...discussion, status: "disagreed", destination: "another_shop" })).toMatchObject({
      title: "No deal.",
      line: "It went to another shop.",
    });
    expect(discussionResult({ ...discussion, status: "timed_out", destination: "another_shop" })).toMatchObject({
      title: "No deal.",
      line: "It went to another shop.",
    });
    expect(discussionResult(discussion)).toBeNull();
  });

  it("says another shop only once GRIDGO says so: not while the client chooses, not when the map opens", () => {
    for (const status of ["disagreed", "timed_out", "declined"] as const) {
      expect(discussionResult({ ...discussion, status, destination: null })?.line).toBeNull();
      expect(discussionResult({ ...discussion, status, destination: "map" })?.line).toBeNull();
    }
    expect(discussionResult({ ...discussion, status: "disagreed", destination: "map" })?.title).toBe("No deal.");
  });
});

describe("notices", () => {
  it("open the new-order screen, which reads the result even after the job moved", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { pushTargetRoute } = require("@/lib/push") as typeof import("@/lib/push");
    for (const type of ["express_price_agreed", "express_price_rerouted", "express_price_timed_out"]) {
      expect(pushTargetRoute({ type, orderId: "ord_1" } as never)).toBe("/express-offer?orderId=ord_1");
    }
  });
});
