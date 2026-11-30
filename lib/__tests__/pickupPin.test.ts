import { ApiError, type Order } from "@/lib/api";
import {
  clientOnTheWay,
  confirmsCash,
  handOverLabel,
  onTheWayLine,
  pinHandover,
  pinOutcome,
  usesPickupPin,
  wrongPinLine,
} from "@/lib/expressOrder";
import { actionsForJob } from "@/lib/jobState";
import { counterWorkLine, quickAction } from "@/lib/todo";

const order = (express: Record<string, unknown>, extra: Partial<Order> = {}) =>
  ({
    id: "ord_1", title: "Express print", state: "ready_for_dispatch", orderType: "express", fulfillmentMode: "pickup",
    timeline: [], payments: {},
    expressOrder: { status: "ready", printSettings: [], ...express },
    ...extra,
  }) as unknown as Order;

const coming = {
  pickupHandover: "on_my_way_pin",
  onMyWay: { at: "2026-11-27T07:20:00Z", walkMinutes: 6.4, clientLabel: "Mara L." },
  pickupPinIssued: true,
  counterCollection: { amountMinor: 4350 },
};

describe("which hand-over an order uses", () => {
  it("is the PIN only on orders the client opted in for", () => {
    expect(usesPickupPin(order(coming))).toBe(true);
    expect(usesPickupPin(order({ pickupHandover: "counter_code" }))).toBe(false);
    expect(usesPickupPin(order({}))).toBe(false);
    expect(pinHandover(order({}))).toBeNull();
  });

  it("knows the client is on the way only once they tapped it", () => {
    expect(clientOnTheWay(order(coming))).toBe(true);
    expect(clientOnTheWay(order({ ...coming, onMyWay: null }))).toBe(false);
    expect(clientOnTheWay(order(coming, { state: "production" }))).toBe(false);
  });
});

describe("the on-the-way card", () => {
  it("rounds the walk and names the cash to collect", () => {
    const handover = pinHandover(order(coming))!;
    expect(handover.onTheWay).toEqual({ label: "Mara L.", walkMinutes: 6, at: "2026-11-27T07:20:00Z" });
    expect(onTheWayLine(handover.onTheWay!, "12 pages · A4 · B&W", "₱43.50")).toBe(
      "~6 min · 12 pages · A4 · B&W · collect ₱43.50 cash",
    );
    expect(onTheWayLine({ label: null, walkMinutes: null, at: null }, "12 pages", null)).toBe("12 pages");
  });

  it("names the paper only when every file uses it", () => {
    const a4 = { fileId: "f", copies: 1, paper: "a4", colour: "bw", pages: { printed: 12 } };
    expect(counterWorkLine(order({ printSettings: [a4] }))).toBe("12 pages · A4 · B&W");
    expect(counterWorkLine(order({ printSettings: [a4, { ...a4, paper: "long" }] }))).toBe("24 pages · B&W");
  });
});

describe("cash at the counter", () => {
  it("says cash received only when GRIDGO names an amount to collect", () => {
    expect(handOverLabel(4350)).toBe("Hand over · cash received");
    expect(handOverLabel(0)).toBe("Hand over");
    expect(handOverLabel(null)).toBe("Hand over");
    expect(confirmsCash(pinHandover(order(coming)))).toBe(true);
    expect(confirmsCash(pinHandover(order({ ...coming, counterCollection: { amountMinor: 0 } })))).toBe(false);
    expect(confirmsCash(pinHandover(order({ ...coming, counterCollection: undefined })))).toBe(false);
  });
});

describe("a refused PIN", () => {
  it("reads every refusal GRIDGO names", () => {
    expect(pinOutcome(new ApiError(409, { error: "express_pickup_code_mismatch", attemptsLeft: 3 }))).toEqual({
      kind: "wrong",
      attemptsLeft: 3,
    });
    expect(pinOutcome(new ApiError(423, { error: "express_pickup_pin_locked" })).kind).toBe("locked");
    expect(pinOutcome(new ApiError(409, { error: "express_pickup_pin_not_issued" })).kind).toBe("not_issued");
    expect(pinOutcome(new ApiError(409, { error: "express_cash_confirmation_required" })).kind).toBe("cash_required");
    const now = new Date("2026-11-27T07:00:00Z");
    expect(
      pinOutcome(new ApiError(429, { error: "express_pickup_attempts_exceeded", retryAfter: "2026-11-27T07:15:00Z" }), now),
    ).toEqual({ kind: "throttled", until: new Date("2026-11-27T07:15:00Z") });
  });

  it("always says nothing was handed over", () => {
    expect(wrongPinLine(4)).toBe("Wrong PIN. Nothing was handed over. 4 tries left.");
    expect(wrongPinLine(1)).toBe("Wrong PIN. Nothing was handed over. 1 try left.");
    expect(wrongPinLine(null)).toBe("Wrong PIN. Nothing was handed over. Check it with the client.");
  });
});

describe("the job's step", () => {
  it("is Hand over with the PIN, and the row's button says PIN", () => {
    const step = actionsForJob(order(coming)).find((action) => action.kind === "enter_counter_code");
    expect(step?.label).toBe("Hand over");
    expect(quickAction(order(coming))?.label).toBe("PIN");
    expect(quickAction(order({ pickupHandover: "counter_code" }))?.label).toBe("Code");
  });
});

describe("To do", () => {
  it("cards a client on the way after the offers and before the jobs on the press", () => {
    const { buildTodo } = jest.requireActual("@/lib/homeBoard") as typeof import("@/lib/homeBoard");
    const now = new Date("2026-11-27T07:21:00Z");
    const near = order({ ...coming, onMyWay: { at: "2026-11-27T07:20:00Z", walkMinutes: 2, clientLabel: "Ana B." } }, { id: "near" });
    const far = order(coming, { id: "far" });
    const notYet = order({ ...coming, onMyWay: null }, { id: "not_yet" });
    const working = order({ status: "printing" }, { id: "working", state: "production" });
    const todo = buildTodo([working, far, notYet, near], now);
    expect(todo.express.map((job) => job.id)).toEqual(["near", "far", "working"]);
    expect(todo.after.map((row) => row.orderId)).toContain("not_yet");
  });
});
