import type { Order } from "@/lib/api";
import { awaitsCounterCode, clientOnTheWay, confirmsCash, pinHandover } from "@/lib/expressOrder";
import { actionsForJob, presentJobStatus } from "@/lib/jobState";
import { shopPaidInCash } from "@/lib/payment";
import { quickAction } from "@/lib/todo";
import { voucherCashBlocked, VOUCHER_CASH_BLOCKED_SHOP_MESSAGE } from "@/lib/voucherCashBlocked";

const MESSAGE =
  "Do not take cash or hand this order over: the voucher pays part of the printing. GRIDGO will close it. This does not count against your shop.";
const FIELD = { reason: "voucher_pays_shop", code: "express_voucher_cash_unavailable", nextStep: "do_not_hand_over", recovery: null, message: MESSAGE };

/**
 * Astra, 18 Dec: an Express pickup whose client chose cash before cash closed for a voucher that pays
 * part of the shop's price. `stale` keeps the on-the-way, PIN and cash facts an older copy still carries.
 */
const blocked = (pin: boolean, stale = true, where: "order" | "tracker" = "order") =>
  ({
    id: "ord_1", title: "Express print", state: "ready_for_dispatch", orderType: "express", fulfillmentMode: "pickup",
    timeline: [], payments: {},
    expressOrder: {
      status: "ready", printSettings: [], pickupHandover: "on_my_way_pin",
      ...(where === "order" ? { voucherCashBlocked: FIELD } : {}),
      ...(stale && pin
        ? { onMyWay: { at: "2026-12-18T07:20:00Z", walkMinutes: 6, clientLabel: "Mara L." }, pickupPinIssued: true, pickupPinLocked: false, counterCollection: { amountMinor: 2350 } }
        : { onMyWay: null, pickupPinIssued: false }),
    },
    ...(where === "tracker" ? { tracker: { pickup: { handover: "on_my_way_pin", voucherCashBlocked: FIELD } } } : {}),
  }) as unknown as Order;

describe("a voucher order that cannot be paid in cash", () => {
  it("reads GRIDGO's field from the order or the tracker, and has its own words when none came", () => {
    expect(voucherCashBlocked(blocked(false))?.message).toBe(MESSAGE);
    expect(voucherCashBlocked(blocked(false, false, "tracker"))?.nextStep).toBe("do_not_hand_over");
    const bare = blocked(false);
    (bare.expressOrder as Record<string, unknown>).voucherCashBlocked = { nextStep: "do_not_hand_over" };
    expect(voucherCashBlocked(bare)?.message).toBe(VOUCHER_CASH_BLOCKED_SHOP_MESSAGE);
    expect(voucherCashBlocked({ ...blocked(false), state: "cancelled" })).toBeNull();
  });

  for (const pin of [false, true]) {
    it(`shows no client on the way, no PIN entry and no cash to collect, ${pin ? "after" : "before"} the client tapped I'm on my way`, () => {
      const job = blocked(pin);
      expect(awaitsCounterCode(job)).toBe(false);
      expect(clientOnTheWay(job)).toBe(false);
      expect(pinHandover(job)).toEqual({ onTheWay: null, issued: false, locked: false, retryAfter: null, collectMinor: null });
      expect(confirmsCash(pinHandover(job))).toBe(false);
      expect(actionsForJob(job).some((action) => action.kind === "enter_counter_code")).toBe(false);
      expect(quickAction(job)).toBeNull();
      expect(presentJobStatus(job)).toEqual({ label: "Do not hand over", tone: "warning", icon: "triangle-alert" });
      expect(shopPaidInCash(job)).toBe(false);
    });
  }

  it("keeps the To do board from carding a client on the way", () => {
    const { buildTodo } = jest.requireActual("@/lib/homeBoard") as typeof import("@/lib/homeBoard");
    const todo = buildTodo([blocked(true)], new Date("2026-12-18T07:21:00Z"));
    expect(todo.after.some((row) => row.orderId === "ord_1" && /PIN|Code/.test(JSON.stringify(row)))).toBe(false);
  });
});
