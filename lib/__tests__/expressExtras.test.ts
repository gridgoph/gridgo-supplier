import type { ClientChatMessage } from "@/lib/clientChat";
import {
  acceptTotalMinor,
  agreementCandidates,
  canEditExtras,
  extraKey,
  nextExtras,
  shopExtrasOf,
} from "@/lib/expressExtras";

const pending = {
  orderType: "express",
  state: "supplier_assigned",
  shopAcceptance: { status: "pending" },
  expressOrder: {
    acceptFlow: 2,
    shopExtras: {
      version: 2,
      applied: false,
      printingMinor: 10800,
      extrasMinor: 300,
      totalMinor: 13350,
      items: [{ label: "Staple by set", quantity: 3, unitPriceMinor: 100, amountMinor: 300, addedBy: "shop", marker: "added by shop" }],
    },
  },
};

const message = (id: string, body: string, senderLabel: ClientChatMessage["senderLabel"] = "Client"): ClientChatMessage => ({
  id, senderLabel, senderFirstName: null, systemEvent: null, hiddenAttachments: 0, body, mine: false,
  createdAt: "2026-11-30T06:41:00.000Z", attachments: [],
});

describe("extras agreed in chat", () => {
  it("reads GRIDGO's proposal", () => {
    expect(shopExtrasOf(pending)).toEqual({
      version: 2,
      applied: false,
      printingMinor: 10800,
      extrasMinor: 300,
      items: [{ label: "Staple by set", quantity: 3, unitPriceMinor: 100, amountMinor: 300 }],
    });
    expect(shopExtrasOf({ expressOrder: {} })).toBeNull();
  });

  it("adds the extras to what the shop gets for accepting", () => {
    expect(acceptTotalMinor(10800, shopExtrasOf(pending))).toBe(11100);
    expect(acceptTotalMinor(10800, null)).toBe(10800);
    expect(acceptTotalMinor(null, shopExtrasOf(pending))).toBeNull();
  });

  it("is open only on an accept-first job still waiting for the shop", () => {
    expect(canEditExtras(pending)).toBe(true);
    expect(canEditExtras({ ...pending, shopAcceptance: { status: "accepted" } })).toBe(false);
    expect(canEditExtras({ ...pending, expressOrder: { acceptFlow: 1 } })).toBe(false);
    expect(
      canEditExtras({ ...pending, expressOrder: { ...pending.expressOrder, shopExtras: { ...pending.expressOrder.shopExtras, applied: true } } }),
    ).toBe(false);
  });

  it("re-sends every extra that stays, with the message that agreed it", () => {
    const items = shopExtrasOf(pending)!.items;
    const known = { [extraKey(items[0])]: "msg-staple" };
    expect(nextExtras(items, { add: { label: "Binding", quantity: 1, unitPriceMinor: 2500 } }, "msg-new", known)).toEqual([
      { label: "Staple by set", quantity: 3, unitPriceMinor: 100, agreedMessageId: "msg-staple" },
      { label: "Binding", quantity: 1, unitPriceMinor: 2500, agreedMessageId: "msg-new" },
    ]);
    expect(nextExtras(items, { removeAt: 0 }, "msg-new")).toEqual([]);
    // An extra another phone added is attested again against the chosen message.
    expect(nextExtras(items, { add: { label: "Lamination", quantity: 2, unitPriceMinor: 1000 } }, "msg-new")[0].agreedMessageId).toBe(
      "msg-new",
    );
  });

  it("offers only the client's own written messages as the agreement, newest first", () => {
    const candidates = agreementCandidates([
      message("1", "Pwede ba i-staple by set?"),
      message("2", "Yes po", "Print shop"),
      message("3", "Text me at [number hidden]"),
      message("4", "Colour cover only"),
    ]);
    expect(candidates.map((row) => row.id)).toEqual(["4", "1"]);
  });
});
