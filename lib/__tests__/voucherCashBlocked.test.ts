import type { Order } from "@/lib/api";
import { awaitsCounterCode, clientOnTheWay, confirmsCash, pinHandover } from "@/lib/expressOrder";
import { stillDue } from "@/lib/jobBoard";
import { actionsForJob, presentJobStatus } from "@/lib/jobState";
import { shopPaidInCash } from "@/lib/payment";
import { paymentLine, quickAction } from "@/lib/todo";
import { voucherCashBlocked, VOUCHER_CASH_BLOCKED_SHOP_MESSAGE } from "@/lib/voucherCashBlocked";

const MESSAGE =
  "Do not take cash or hand this order over: the voucher pays part of the printing. GRIDGO will close it. This does not count against your shop.";
const FIELD = { reason: "voucher_pays_shop", code: "express_voucher_cash_unavailable", nextStep: "do_not_hand_over", recovery: null, message: MESSAGE };

/** What gridgo-api 34e11bb sends a shop Owner and a shop Staff reader for this order (review of #444, S1). */
const OWNER_PAYMENT = {
  paymentMethod: "counter_cash", paymentStatus: "cash_due",
  payments: { initial: { method: "cash", status: "not_submitted", amountMinor: 2350 } },
  clientPayment: { methods: ["counter_cash", "voucher"], settlement: "daily" },
};
const STAFF_PAYMENT = { paymentMethod: "cash", paymentClassification: "cash" };

/**
 * Astra, 18 Dec: an Express pickup whose client chose cash before cash closed for a voucher that pays
 * part of the shop's price. `stale` keeps the on-the-way, PIN and cash facts an older copy still carries.
 */
const blocked = ({ pin = false, stale = true, where = "order", state = "ready_for_dispatch", reader = "owner" }: {
  pin?: boolean; stale?: boolean; where?: "order" | "tracker"; state?: string; reader?: "owner" | "staff";
} = {}) =>
  ({
    id: "ord_1", title: "Express print", state, orderType: "express", fulfillmentMode: "pickup",
    timeline: [], readyBy: "2026-12-17T08:00:00Z", supplierPromiseBy: "2026-12-17T08:00:00Z",
    ...(reader === "owner" ? OWNER_PAYMENT : STAFF_PAYMENT),
    expressOrder: {
      status: state === "ready_for_dispatch" ? "ready" : "printing", printSettings: [], pickupHandover: "on_my_way_pin",
      ...(where === "order" ? { voucherCashBlocked: FIELD } : {}),
      ...(stale && pin
        ? { onMyWay: { at: "2026-12-18T07:20:00Z", walkMinutes: 6, clientLabel: "Mara L." }, pickupPinIssued: true, pickupPinLocked: false, counterCollection: { amountMinor: 2350 } }
        : { onMyWay: null, pickupPinIssued: false }),
    },
    ...(where === "tracker" ? { tracker: { pickup: { handover: "on_my_way_pin", voucherCashBlocked: FIELD } } } : {}),
  }) as unknown as Order;

describe("a voucher order that cannot be paid in cash", () => {
  it("reads GRIDGO's field from the order or the tracker, and has its own words when none came", () => {
    expect(voucherCashBlocked(blocked())?.message).toBe(MESSAGE);
    expect(voucherCashBlocked(blocked({ stale: false, where: "tracker" }))?.nextStep).toBe("do_not_hand_over");
    const bare = blocked();
    (bare.expressOrder as Record<string, unknown>).voucherCashBlocked = { nextStep: "do_not_hand_over" };
    expect(voucherCashBlocked(bare)?.message).toBe(VOUCHER_CASH_BLOCKED_SHOP_MESSAGE);
    expect(voucherCashBlocked({ ...blocked(), state: "cancelled" })).toBeNull();
  });

  for (const pin of [false, true]) {
    it(`shows no client on the way, no PIN entry and no cash to collect, ${pin ? "after" : "before"} the client tapped I'm on my way`, () => {
      const job = blocked({ pin });
      expect(awaitsCounterCode(job)).toBe(false);
      expect(clientOnTheWay(job)).toBe(false);
      expect(pinHandover(job)).toEqual({ onTheWay: null, issued: false, locked: false, retryAfter: null, collectMinor: null });
      expect(confirmsCash(pinHandover(job))).toBe(false);
      expect(quickAction(job)).toBeNull();
      expect(presentJobStatus(job)).toEqual({ label: "Do not hand over", tone: "warning", icon: "triangle-alert" });
    });
  }

  // Review of #444, S1: the real payment fields made every line say "Cash to collect at pickup".
  for (const reader of ["owner", "staff"] as const) {
    it(`never tells the ${reader} to collect cash`, () => {
      const job = blocked({ pin: true, reader });
      expect(paymentLine(job)).toBe("No cash to collect");
      expect(shopPaidInCash(job)).toBe(false);
    });
  }

  // Review of #444, S4: nothing to start, ready, hand over or cancel, and never late on the shop.
  for (const state of ["payment_authorized", "production", "supplier_self_qc", "ready_for_dispatch"]) {
    it(`asks for no step and is not due in ${state}`, () => {
      const job = blocked({ state });
      expect(actionsForJob(job)).toEqual([]);
      expect(stillDue(job)).toBe(false);
      expect(presentJobStatus(job).label).toBe("Do not hand over");
    });
  }

  // Review of #444, S2: a ready blocked job fell through to "Packed and waiting on a rider".
  it("is carded with GRIDGO's message on To do, never as a rider pickup", () => {
    const { buildTodo } = jest.requireActual("@/lib/homeBoard") as typeof import("@/lib/homeBoard");
    for (const state of ["production", "ready_for_dispatch"]) {
      const todo = buildTodo([blocked({ pin: true, state })], new Date("2026-12-18T07:21:00Z"));
      expect(todo.express.map((job) => job.id)).toEqual(["ord_1"]);
      expect(todo.after).toEqual([]);
    }
  });

  it("leaves an ordinary cash pickup as it was", () => {
    const job = blocked({ pin: true });
    delete (job.expressOrder as Record<string, unknown>).voucherCashBlocked;
    expect(paymentLine(job)).toBe("Cash to collect at pickup + voucher");
    expect(shopPaidInCash(job)).toBe(true);
    expect(awaitsCounterCode(job)).toBe(true);
    expect(pinHandover(job)?.collectMinor).toBe(2350);
  });
});
