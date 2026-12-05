import {
  ASK_PRICE_CLOSED,
  askPriceStanding,
  earningsPreview,
  fieldLine,
  groupTitle,
  initialDraft,
  isAwaitingPrices,
  noPricesYet,
  parseAskPriceForm,
  pricesMinorOf,
  readRate,
  savedOutcome,
} from "@/lib/askPrice";
import { parsePushData, pushTargetRoute } from "@/lib/push";
import type { Order } from "@/lib/api";
import { actionsForJob } from "@/lib/jobState";
import { parsePriceOffer } from "@/lib/priceDiscussion";

const documents = { type: "documents", code: "documents", name: "Documents", unit: "page" };
const plans = { type: "plans", code: "plans", name: "Plans", unit: "sheet" };

const form = parseAskPriceForm({
  orderId: "ord_1",
  acceptBy: "2026-12-05T01:00:00Z",
  product: documents,
  priceGroups: [
    {
      key: "documents", product: documents, paper: null, planType: null, ink: null,
      fields: [
        { key: "bwMinor", label: "Black & white", unit: "page" },
        { key: "colourMinor", label: "Colour", unit: "page" },
      ],
      unitCounts: { bwMinor: 10, colourMinor: 0 },
      valuesMinor: { bwMinor: 300, colourMinor: null },
    },
    {
      key: "whiteprint:20x30:bw", product: plans, paper: "20x30", planType: "whiteprint", ink: "bw",
      fields: [{ key: "sheetMinor", label: "Per sheet", unit: "sheet" }],
      unitCounts: { sheetMinor: 2 },
      valuesMinor: { sheetMinor: null },
    },
  ],
});

describe("Ask price form", () => {
  it("reads every group, field and unit GRIDGO sends", () => {
    expect(form?.priceGroups.map((group) => group.key)).toEqual(["documents", "whiteprint:20x30:bw"]);
    expect(form?.priceGroups[1].fields[0]).toEqual({ key: "sheetMinor", label: "Per sheet", unit: "sheet" });
    expect(parseAskPriceForm({ orderId: "x", priceGroups: [] })).toBeNull();
    expect(parseAskPriceForm(null)).toBeNull();
  });

  it("names a group without inventing a size for Documents", () => {
    expect(groupTitle(form!.priceGroups[0])).toBe("Documents");
    expect(groupTitle(form!.priceGroups[1])).toBe("Plans · Whiteprint · 20×30 · Black & white");
  });

  it("takes whole pesos above zero only", () => {
    expect(readRate("5")).toEqual({ minor: 500, error: null });
    expect(readRate("5.00").minor).toBe(500);
    expect(readRate("").error).toBeNull();
    expect(readRate("5.50").error).toBe("Use whole pesos, like 5.");
    expect(readRate("0").error).toBe("Enter a price above ₱0.");
    // Commas only as thousands marks.
    expect(readRate("1,250")).toEqual({ minor: 125000, error: null });
    expect(readRate("5,50")).toEqual({ minor: null, error: "Enter the price in pesos, like 5." });
    expect(readRate("1,23,4").minor).toBeNull();
  });

  it("previews units × rate and builds exactly the fields sent", () => {
    const groups = form!.priceGroups;
    const draft = initialDraft(groups);
    expect(draft).toEqual({ documents: { bwMinor: "3", colourMinor: "" }, "whiteprint:20x30:bw": { sheetMinor: "" } });
    expect(earningsPreview(groups, draft)).toEqual({ minor: 3000, complete: false });
    expect(pricesMinorOf(groups, draft)).toBeNull();
    const filled = { documents: { bwMinor: "3", colourMinor: "8" }, "whiteprint:20x30:bw": { sheetMinor: "35" } };
    expect(earningsPreview(groups, filled)).toEqual({ minor: 3000 + 7000, complete: true });
    expect(pricesMinorOf(groups, filled)).toEqual({
      documents: { bwMinor: 300, colourMinor: 800 },
      "whiteprint:20x30:bw": { sheetMinor: 3500 },
    });
    expect(fieldLine(groups[1], groups[1].fields[0], "35")).toBe("₱35 × 2 sheets = ₱70");
  });

  it("is waiting on prices only while the offer is open", () => {
    const job = (status: string, accept = "pending") =>
      ({
        state: "supplier_assigned",
        shopAcceptance: { status: accept },
        expressOrder: { askPrice: true, priceDiscussion: { status } },
      }) as unknown as Order;
    expect(isAwaitingPrices(job("awaiting_prices"))).toBe(true);
    expect(isAwaitingPrices(job("price_sent"))).toBe(false);
    expect(isAwaitingPrices(job("awaiting_prices", "accepted"))).toBe(false);
    expect(isAwaitingPrices({ ...job("awaiting_prices"), expressOrder: { priceDiscussion: { status: "awaiting_prices" } } } as unknown as Order)).toBe(false);
  });

  it("says what a save did without promising the job", () => {
    expect(savedOutcome({ listingStatus: "live" }).title).toBe("Prices sent");
    expect(savedOutcome({ listingStatus: "pending_review" }).line).toMatch(/this client will choose another shop/);
  });
});

describe("Ask price banner and notices", () => {
  it("shows the banner only when GRIDGO says so", () => {
    expect(noPricesYet({ askPrice: { noPricesYet: true } })).toBe(true);
    expect(noPricesYet({ askPrice: { noPricesYet: false } })).toBe(false);
    expect(noPricesYet({ expressEnabled: true })).toBe(false);
  });

  it("opens Jobs for a missed Ask price job, which is another shop's now", () => {
    expect(pushTargetRoute(parsePushData({ type: "express_ask_price_missed", orderId: "ord_1" }))).toBe("/(tabs)/home");
  });
});

describe("Ask price elsewhere in the app", () => {
  const job = (status: string) =>
    ({
      state: "supplier_assigned",
      orderType: "express",
      shopAcceptance: { status: "pending" },
      expressOrder: { version: 1, askPrice: true, priceDiscussion: { status } },
    }) as unknown as Order;

  it("job details name the step Set your prices, not Accept", () => {
    const [first] = actionsForJob(job("awaiting_prices"));
    expect(first.label).toBe("Set your prices");
    expect(first.consequence).toBe("At 0:00 the client chooses another shop.");
  });

  it("reads GRIDGO's latest word while the form is up", () => {
    expect(askPriceStanding(job("awaiting_prices"), false)).toBeNull();
    expect(askPriceStanding({ ...job("price_sent"), shopAcceptance: { status: "discussing" } } as Order, false)?.title).toBe("Prices sent");
    expect(askPriceStanding(job("declined"), false)).toEqual(ASK_PRICE_CLOSED);
    expect(askPriceStanding(null, true)).toEqual(ASK_PRICE_CLOSED);
  });

  it("reads an Ask price card, which has no earlier price", () => {
    const card = parsePriceOffer({
      id: "pof_1", source: "ask_price", oldPrice: null, reason: null, note: null, sentAt: "2026-12-05T10:00:00Z",
      newPrice: { printingMinor: 6000, perUnitMinor: 1500, gridgoFeeMinor: 1200 },
    });
    expect(card).toMatchObject({ source: "ask_price", oldPrice: null, newPrice: { printingMinor: 6000 } });
    // Any other card still needs the price it replaces.
    expect(parsePriceOffer({ id: "pof_2", oldPrice: null, newPrice: { printingMinor: 6000 } })).toBeNull();
  });
});
