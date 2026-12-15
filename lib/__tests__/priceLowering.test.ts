import type { Order } from "@/lib/api";
import { ApiError } from "@/lib/api";
import { expressExtrasError, locksPrice, priceDiscussionError } from "@/lib/apiErrors";
import { discussionResult, parsePriceDiscussion, priceChangeLine, readPriceDraft } from "@/lib/priceDiscussion";
import {
  lastLowered,
  lowerPriceWindow,
  loweredLine,
  priceFormMode,
  priceInForce,
  priceLoweringSwitchedOn,
} from "@/lib/priceLowering";

/** Lowering the price (report 7E79F1DC, gridgo-api docs/EXPRESS_API.md "Lowering the price"). */

const now = new Date("2026-12-10T00:00:00Z");
const later = (ms: number) => new Date(now.getTime() + ms).toISOString();

const discussion = (status: string, overrides: Record<string, unknown> = {}) => ({
  status,
  deadlineAt: later(4 * 60_000),
  listedPrintingMinor: 3600,
  product: { unit: "page", unitCount: 12 },
  offer: null,
  ...overrides,
});

const job = (overrides: Record<string, unknown> = {}, express: Record<string, unknown> = {}) =>
  ({
    id: "ord_x",
    orderType: "express",
    state: "awaiting_initial_payment",
    supplierPriceMinor: 3600,
    shopAcceptance: { status: "accepted" },
    payments: { initial: { amountMinor: 4350, status: "not_submitted", submittedAt: null } },
    expressOrder: { acceptFlow: 2, payBy: later(3 * 60_000), printSettings: [{ fileId: "f" }], ...express },
    ...overrides,
  }) as unknown as Order;

const on = { switchOn: true, staff: false, now, clockKnown: true };

it("explains a fixed-price refusal if a stale offer or extra reaches GRIDGO", () => {
  const refusal = new ApiError(409, { error: "express_fixed_price" });
  expect(priceDiscussionError(refusal, "send")).toMatch(/listed price/);
  expect(expressExtrasError(refusal)).toMatch(/can't add extras/);
});

describe("the switch", () => {
  it("is on only when GRIDGO says true; missing (an older GRIDGO) or false is off", () => {
    expect(priceLoweringSwitchedOn({ expressPriceLoweringEnabled: true })).toBe(true);
    expect(priceLoweringSwitchedOn({ expressPriceLoweringEnabled: false })).toBe(false);
    expect(priceLoweringSwitchedOn({})).toBe(false);
    expect(priceLoweringSwitchedOn(null)).toBe(false);
  });
});

describe("where a lower price can apply", () => {
  it("only lowers fixed prices after acceptance, even if chat still advertises a discussion", () => {
    const fixed = { priceMode: "fixed" };
    const stale = parsePriceDiscussion(discussion("discussing"));
    expect(lowerPriceWindow(job({ state: "supplier_assigned" }, fixed), { ...on, discussion: stale })).toBeNull();
    expect(lowerPriceWindow(job({}, fixed), { ...on, discussion: stale })).toBe("payment");
    expect(lowerPriceWindow(job({}, fixed), { ...on, staff: true })).toBeNull();
    expect(lowerPriceWindow(job({}, fixed), { ...on, switchOn: false })).toBeNull();
    expect(lowerPriceWindow(job({}, { ...fixed, payBy: later(-1) }), on)).toBeNull();
    expect(lowerPriceWindow(job({ state: "initial_payment_review" }, fixed), on)).toBeNull();
  });

  it("in the unpaid Pay window, before payBy", () => {
    expect(lowerPriceWindow(job(), on)).toBe("payment");
  });

  it("inside the five minutes, before and after the one card", () => {
    const talking = job({ state: "supplier_assigned", shopAcceptance: { status: "discussing" } }, { priceDiscussion: discussion("discussing") });
    expect(lowerPriceWindow(talking, on)).toBe("discussion");
    const sent = job({ state: "supplier_assigned", shopAcceptance: { status: "discussing" } }, { priceDiscussion: discussion("price_sent") });
    expect(lowerPriceWindow(sent, on)).toBe("discussion");
  });

  it("never with the switch off, for Staff, once locked, or after payBy", () => {
    expect(lowerPriceWindow(job(), { ...on, switchOn: false })).toBeNull();
    expect(lowerPriceWindow(job(), { ...on, staff: true })).toBeNull();
    expect(lowerPriceWindow(job(), { ...on, locked: true })).toBeNull();
    expect(lowerPriceWindow(job({}, { payBy: later(-1) }), on)).toBeNull();
  });

  it("never once the client has paid or sent a receipt", () => {
    expect(lowerPriceWindow(job({ state: "payment_authorized" }), on)).toBeNull();
    expect(lowerPriceWindow(job({ state: "initial_payment_review" }), on)).toBeNull();
    const receipt = { initial: { amountMinor: 4350, status: "pending_confirmation", submittedAt: later(-1000) } };
    expect(lowerPriceWindow(job({ payments: receipt }), on)).toBeNull();
  });

  it("never on Ask price, a group order or a rider-cash order", () => {
    expect(lowerPriceWindow(job({}, { askPrice: true }), on)).toBeNull();
    expect(lowerPriceWindow(job({ cash: { method: "rider" } }), on)).toBeNull();
    expect(lowerPriceWindow(job({ groupOrder: { id: "g" } }), on)).toBeNull();
  });

  it("without GRIDGO's time, the phone's clock closes nothing; GRIDGO refuses a late price", () => {
    expect(lowerPriceWindow(job({}, { payBy: later(-1) }), { ...on, clockKnown: false })).toBe("payment");
  });
});

describe("the form", () => {
  it("takes either way before the card, a lower price only after it or in the Pay window, and only up with the switch off", () => {
    expect(priceFormMode(parsePriceDiscussion(discussion("discussing")), "discussion")).toBe("either");
    expect(priceFormMode(parsePriceDiscussion(discussion("price_sent")), "discussion")).toBe("lower");
    expect(priceFormMode(null, "payment")).toBe("lower");
    expect(priceFormMode(parsePriceDiscussion(discussion("discussing")), null)).toBe("raise");
  });

  it("accepts a price at or below the listed one only when lowering", () => {
    expect(readPriceDraft("24", 3600, "lower")).toEqual({ minor: 2400, error: null, lower: true });
    expect(readPriceDraft("36", 3600, "lower").error).toBe("Make it lower than your current price of ₱36.00.");
    expect(readPriceDraft("0", 3600, "lower").error).toBe("Enter a price above ₱0.00.");
    expect(readPriceDraft("24", 3600, "either")).toEqual({ minor: 2400, error: null, lower: true });
    expect(readPriceDraft("54", 3600, "either")).toEqual({ minor: 5400, error: null, lower: false });
    expect(readPriceDraft("36", 3600, "either").error).toBe("Make it higher or lower than your listed price of ₱36.00.");
    expect(readPriceDraft("24", 3600).error).toBe("Make it higher than your listed price of ₱36.00.");
  });

  it("says the drop live, per page", () => {
    expect(priceChangeLine(2400, 3600, { unit: "page", unitCount: 12 }, "current")).toBe("₱2.00 per page · −₱12.00 from your current price");
  });

  it("reads the price in force in GRIDGO's order: the extras' printing, then the order's price, never a pending card", () => {
    const changes = [{ id: "m1", direction: "lowered", oldPrintingMinor: 3600, newPrintingMinor: 3000 }];
    expect(priceInForce(job({ supplierPriceMinor: 3000 }, { priceChanges: changes }))).toBe(3000);
    const pending = discussion("price_sent", { offer: { id: "o", oldPrice: { printingMinor: 3600 }, newPrice: { printingMinor: 5000 } } });
    expect(priceInForce(job({}, { priceDiscussion: pending }))).toBe(3600);
    // With extras, the order's price carries them too; GRIDGO compares the printing alone.
    expect(priceInForce(job({ supplierPriceMinor: 3800 }, { shopExtras: { printingMinor: 3600, extrasMinor: 200, items: [] } }))).toBe(3600);
  });
});

describe("words", () => {
  it("the chat line and the order say what the shop lowered it to", () => {
    const order = job({}, { priceChanges: [{ id: "m1", direction: "lowered", oldPrintingMinor: 3600, newPrintingMinor: 2400 }] });
    expect(loweredLine(lastLowered(order))).toBe("You lowered the price to ₱24.00");
    expect(loweredLine(null)).toBe("The shop lowered the price.");
  });

  it("a discussion closed by a lower price is the shop's job, said with the figure", () => {
    const closed = parsePriceDiscussion({
      ...discussion("lowered"),
      priceChanges: [{ id: "m1", direction: "lowered", newPrintingMinor: 2400 }],
    });
    expect(discussionResult(closed)).toEqual({ title: "You lowered the price to ₱24.00.", line: "It's on To do.", tone: "success" });
    expect(discussionResult(parsePriceDiscussion(discussion("lowered")))?.title).toBe("The price was lowered.");
  });

  it("names each refusal, and locks the job where nothing can change again", () => {
    const refusal = (code: string, message?: string) => new ApiError(409, { error: code, ...(message ? { message } : {}) });
    expect(priceDiscussionError(refusal("express_price_payment_started"), "lower")).toBe("The client has started paying. The price is locked now.");
    expect(priceDiscussionError(refusal("express_price_lower_voucher", "This order uses a voucher, so its price cannot be lowered."), "lower")).toBe(
      "This order uses a voucher, so its price cannot be lowered.",
    );
    expect(priceDiscussionError(refusal("shop_owner_required"), "lower")).toBe("Only the shop Owner can change the price.");
    expect(priceDiscussionError(refusal("express_price_below_minimum"), "lower")).toMatch(/too low/);
    expect(priceDiscussionError(refusal("express_delivery_minimum_not_met"), "lower")).toMatch(/delivery minimum/);
    expect(priceDiscussionError(refusal("express_price_discussion_closed"), "lower")).toBe(
      "The price talk is over, so this job is no longer open for a new price.",
    );
    for (const code of ["express_price_payment_started", "shop_owner_required"]) {
      expect(locksPrice(refusal(code))).toBe(true);
    }
    // A voucher refusal depends on the price tried: a smaller drop may still fit.
    expect(locksPrice(refusal("express_price_lower_voucher"))).toBe(false);
    expect(locksPrice(refusal("express_price_below_minimum"))).toBe(false);
    // The higher-price card keeps its own words.
    expect(priceDiscussionError(refusal("express_price_discussion_closed"), "send")).toMatch(/5 minutes/);
  });
});
