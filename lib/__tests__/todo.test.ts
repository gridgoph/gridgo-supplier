import { presentJobStatus } from "@/lib/jobState";
import type { Order } from "@/lib/api";
import { buildTodo } from "@/lib/homeBoard";
import { formatDueTime } from "@/lib/dates";
import {
  noCashAtCounterLine,
  paymentLineBeside,
  expressReadySteps,
  expressStage,
  fulfilmentLine,
  paymentLine,
  quickAction,
  settingsLine,
  todoTitle,
  workLine,
} from "@/lib/todo";

const NOW = new Date("2026-11-21T02:00:00.000Z");
const print = { fileId: "f", pages: { total: 24, range: null, printed: 24 }, copies: 1, colour: "bw", paper: "a4", sides: "one", layout: "fit_to_paper", note: "" };

function express(overrides: Partial<Order> & Record<string, unknown> = {}): Order {
  return {
    id: "ord_express",
    title: "Express documents",
    state: "supplier_assigned",
    orderType: "express",
    fulfillmentMode: "pickup",
    supplierPriceMinor: 7200,
    paymentMethod: "qr_manual",
    payments: { initial: { method: "qr_manual", status: "confirmed" } },
    expressOrder: { status: "sending", printSettings: [print], events: [] },
    shopAcceptance: { assignedAt: "2026-11-21T01:58:00.000Z", deadlineAt: "2026-11-21T02:03:00.000Z", workingMinutes: 5, status: "pending" },
    timeline: [],
    ...overrides,
  } as unknown as Order;
}

function regular(overrides: Partial<Order> & Record<string, unknown> = {}): Order {
  return {
    id: "ord_regular",
    title: "Flyers",
    state: "ready_for_dispatch",
    fulfillmentMode: "delivery",
    paymentMethod: "cash",
    payments: { initial: { method: "cash", status: "confirmed" } },
    timeline: [],
    readyBy: "2026-11-21T06:00:00.000Z",
    ...overrides,
  } as unknown as Order;
}

describe("how the client paid", () => {
  it.each([
    ["held", "Paid and held by GRIDGO"],
    ["disputed", "Payment disputed"],
    ["released", "Client payment hold ended"],
    ["refund_pending", "Client refund pending"],
    ["refunded", "Client refunded"],
    ["future_status", "Paid in app"],
  ])("uses the order's %s payment status independently of the payout", (status, label) => {
    const heldPayment = { status, releaseDueAt: "2020-01-01T00:00:00Z" };
    expect(paymentLine(express({ heldPayment }))).toBe(label);
    expect(paymentLine(regular({ paymentMethod: "qr_manual", payments: undefined, heldPayment }))).toBe(
      status === "future_status" ? "In-app payment" : label,
    );
  });

  it("does not turn a receipt, remaining balance or cash into a fully paid online job", () => {
    const heldPayment = { status: "held" };
    const initial = { method: "qr_manual", amountMinor: 3000, status: "confirmed" as const,
      submittedAt: null, confirmedAt: null, confirmationSource: null };
    expect(paymentLine(regular({ heldPayment }))).toBe("Cash to the rider");
    expect(paymentLine(express({ heldPayment, payments: { initial: { ...initial, status: "pending_confirmation" } } })))
      .toBe("Payment sent, awaiting confirmation");
    expect(paymentLine(express({ heldPayment, payments: { initial, final_online: { ...initial, status: "not_submitted" } } })))
      .toBe("Downpayment held by GRIDGO");
    expect(paymentLine(express({ heldPayment: { status: "refunded", simulated: true } }))).toBe("Test order · Client refunded");
  });

  it("names in-app, cash to the rider and voucher, and nothing it does not know", () => {
    expect(paymentLine(express())).toBe("Paid in app");
    expect(paymentLine(regular())).toBe("Cash to the rider");
    expect(paymentLine(express({ payments: { initial: { method: "gridgo_voucher", status: "confirmed" } } } as never))).toBe("Paid by voucher");
    expect(paymentLine(express({ paymentMethod: null, payments: {} } as never))).toBeNull();
  });

  it("says the payment was sent until GRIDGO confirms the receipt (gridgo-supplier#350)", () => {
    const sent = express({
      state: "payment_authorized",
      payments: { initial: { method: "qr_manual", status: "pending_confirmation" } },
      clientPayment: { methods: ["in_app_qr"], settlement: "daily" },
    } as never);
    expect(paymentLine(sent)).toBe("Payment sent, awaiting confirmation");
    const confirmed = express({
      state: "payment_authorized",
      payments: { initial: { method: "qr_manual", status: "confirmed" } },
      clientPayment: { methods: ["in_app_qr"], settlement: "daily" },
    } as never);
    expect(paymentLine(confirmed)).toBe("Paid in app");
  });

  it("says the in-app payment has not arrived after a rejected receipt", () => {
    const rejected = express({
      state: "payment_authorized",
      payments: { initial: { method: "qr_manual", status: "not_submitted" } },
      clientPayment: { methods: ["in_app_qr"], settlement: "daily" },
    } as never);
    expect(paymentLine(rejected)).toBe("Payment not received yet");
    const legacy = express({ payments: { downpayment: { method: "qr_manual", status: "pending_confirmation" } } } as never);
    expect(paymentLine(legacy)).toBe("Payment sent, awaiting confirmation");
  });

  it("keeps the cash instruction for cash not yet taken, never a paid line", () => {
    const cash = express({
      state: "payment_authorized",
      paymentMethod: "counter_cash",
      payments: { initial: { method: "cash", status: "not_submitted" } },
      clientPayment: { methods: ["counter_cash"], settlement: "daily" },
    } as never);
    expect(paymentLine(cash)).toBe("Cash to collect at pickup");
  });

  it("gives the chip and the payment line one cash decision, snapshot or not", () => {
    const counter = { state: "payment_authorized", paymentMethod: "counter_cash", payments: { initial: { method: "cash", status: "not_submitted" } } };
    const cases: [Order, string][] = [
      // Counter cash with and without GRIDGO's method snapshot.
      [express({ ...counter, clientPayment: { methods: ["counter_cash"], settlement: "daily" } } as never), "Cash to collect at pickup"],
      [express({ ...counter, clientPayment: undefined } as never), "Cash to collect at pickup"],
      // Rider cash on delivery.
      [regular({ state: "payment_authorized", payments: { initial: { method: "cash", status: "not_submitted" } } } as never), "Cash to the rider"],
      // Cash with no order-level method: one neutral label for both.
      [regular({ state: "payment_authorized", paymentMethod: null, payments: { initial: { method: "cash", status: "not_submitted" } } } as never), "Cash payment"],
    ];
    for (const [order, label] of cases) {
      expect(presentJobStatus(order).label).toBe(label);
      expect(paymentLine(order)).toBe(label);
    }
    // A known voucher part stays on the line.
    const mixed = express({ ...counter, clientPayment: { methods: ["counter_cash", "voucher"], settlement: "daily" } } as never);
    expect(paymentLine(mixed)).toBe("Cash to collect at pickup + voucher");
  });

  it("never reads an initial installment marked not_required as paid", () => {
    const odd = express({ payments: { initial: { method: "qr_manual", status: "not_required" } } } as never);
    expect(paymentLine(odd)).toBe("In-app payment");
  });

  it("names the method without claiming payment when the payload carries no status", () => {
    // Staff, Managers and shared phones get no payments from GRIDGO.
    const staffRead = express({ payments: undefined, paymentMethod: "qr_manual" } as never);
    expect(paymentLine(staffRead)).toBe("In-app payment");
    const recorded = express({
      payments: undefined,
      clientPayment: { methods: ["in_app_qr", "voucher"], settlement: "daily" },
    } as never);
    expect(paymentLine(recorded)).toBe("In-app payment + voucher");
    expect(paymentLine(express({ payments: { initial: { method: "gridgo_voucher" } } } as never))).toBe("Voucher payment");
  });

  it("says who takes the cash for every role, from the job's own pickup or delivery", () => {
    // The Owner's read carries the order's own method and the installment.
    const ownerPickup = express({
      state: "payment_authorized",
      paymentMethod: "counter_cash",
      payments: { initial: { method: "cash", status: "not_submitted" } },
    } as never);
    const ownerDelivery = regular({
      state: "payment_authorized",
      payments: { initial: { method: "cash", status: "not_submitted" } },
    } as never);
    // Staff, Manager and PIN-worker reads lose payments, and GRIDGO writes the
    // installment's generic cash over the order's method.
    const workerPickup = express({ state: "payment_authorized", paymentMethod: "cash", payments: undefined } as never);
    const workerDelivery = regular({ state: "payment_authorized", paymentMethod: "cash", payments: undefined } as never);
    for (const [order, label] of [
      [ownerPickup, "Cash to collect at pickup"],
      [workerPickup, "Cash to collect at pickup"],
      [ownerDelivery, "Cash to the rider"],
      [workerDelivery, "Cash to the rider"],
    ] as const) {
      expect(paymentLine(order)).toBe(label);
    }
    // Once the counter took the cash, nobody is told to collect it again.
    const workerCollected = express({
      state: "delivered",
      paymentMethod: "cash",
      payments: undefined,
      expressOrder: { status: "picked_up", printSettings: [print], events: [], pickedUpAt: "2026-11-21T03:00:00.000Z",
        handedOver: { at: "2026-11-21T03:00:00.000Z", method: "pickup_pin", cashReceived: true } },
    } as never);
    expect(paymentLine(workerCollected)).toBe("Cash payment");
    const workerHandedOver = express({
      paymentMethod: "cash",
      payments: undefined,
      expressOrder: { status: "picked_up", printSettings: [print], events: [], pickedUpAt: "2026-11-21T03:00:00.000Z" },
    } as never);
    expect(paymentLine(workerHandedOver)).toBe("Cash payment");
    // No fulfilment mode: a neutral cash label, never a guess at who collects.
    expect(paymentLine({ paymentMethod: "cash", payments: undefined } as never)).toBe("Cash payment");
  });

  it("agrees with the chip on a cash-on-delivery order not yet paid", () => {
    const cod = regular({ state: "payment_authorized", payments: { initial: { method: "cash", status: "not_submitted" } } } as never);
    expect(paymentLine(cod)).toBe("Cash to the rider");
  });

  it("only cash is collected; the counter names the method, never a payment", () => {
    expect(noCashAtCounterLine(express())).toBe("No cash to collect. The client pays in the app.");
    expect(noCashAtCounterLine(regular())).toBeNull();
    expect(noCashAtCounterLine(express({ payments: { initial: { method: "gridgo_voucher" } } } as never))).toBe(
      "No cash to collect. The client pays by voucher.",
    );
  });

  it("says nothing about cash when the method is missing or unknown", () => {
    expect(noCashAtCounterLine(express({ paymentMethod: null, payments: {} } as never))).toBeNull();
    expect(noCashAtCounterLine(express({ paymentMethod: "something_new", payments: { initial: { method: "something_new" } } } as never))).toBeNull();
  });
});

describe("what an Express card says", () => {
  it("reads pages and colour, paper, sides and copies", () => {
    expect(workLine(express())).toBe("24 pages · B&W");
    expect(settingsLine(express())).toBe("A4 · 1 side · 1 copy");
    expect(fulfilmentLine(express())).toBe("Client picks up");
    expect(workLine(regular())).toBe("Flyers");
  });

  it("knows each stage", () => {
    expect(expressStage(express())).toBe("offer");
    expect(expressStage(express({ state: "awaiting_initial_payment" }))).toBe("awaiting_payment");
    expect(expressStage(express({ state: "initial_payment_review" }))).toBe("awaiting_payment");
    expect(expressStage(express({ state: "payment_authorized" }))).toBe("working");
    expect(expressStage(express({ state: "ready_for_dispatch" }))).toBe("counter");
    expect(expressStage(regular())).toBeNull();
  });
});

describe("It's ready", () => {
  it("puts an accepted job on the press and marks it ready in one tap", () => {
    expect(expressReadySteps(express({ state: "payment_authorized" }), NOW)).toEqual([]);
    expect(expressReadySteps(express({ state: "production" }), NOW)).toEqual(["ready_for_dispatch"]);
  });

  it("sends nothing when GRIDGO wants a photo first", () => {
    const waiting = express({ state: "production", productionProgress: { status: "waiting_for_photo", required: true } } as never);
    expect(expressReadySteps(waiting, NOW)).toEqual([]);
  });

  it("sends nothing for an offer", () => {
    expect(expressReadySteps(express(), NOW)).toEqual([]);
  });
});

describe("row buttons", () => {
  it("offers Code for an Express job waiting at the counter", () => {
    expect(quickAction(express({ state: "ready_for_dispatch" }), NOW)?.label).toBe("Code");
  });

  it("offers Code before a photo owed: the client is standing at the counter", () => {
    const owed = express({
      state: "ready_for_dispatch",
      payoutMilestones: [{ code: "production_started", label: "Production started", status: "pending", amountMinor: 1440, releaseRequires: "supplier_evidence" }],
    } as never);
    expect(quickAction(owed, NOW)?.label).toBe("Code");
  });

  it("offers Ready for a regular job ready to pack, on today's handoff screen", () => {
    const quick = quickAction(regular({ state: "production" }), NOW);
    expect(quick).toMatchObject({ label: "Ready", route: "/job/[id]/handoff" });
  });

  it("offers nothing for a decision", () => {
    expect(quickAction(regular({ state: "supplier_assigned" }), NOW)).toBeNull();
  });
});

describe("To do", () => {
  it("puts Express offers then accepted Express jobs on top, and the rest after", () => {
    const offer = express();
    const working = express({ id: "ord_working", state: "payment_authorized", shopAcceptance: null } as never);
    const awaiting = express({ id: "ord_awaiting", state: "awaiting_initial_payment", shopAcceptance: { status: "accepted" } } as never);
    const counter = express({ id: "ord_counter", state: "ready_for_dispatch", shopAcceptance: null } as never);
    const board = buildTodo([awaiting, counter, working, regular({ state: "production" }), offer], NOW);
    expect(board.express.map((job) => job.id)).toEqual(["ord_express", "ord_working", "ord_awaiting"]);
    expect(board.after.map((row) => row.orderId).sort()).toEqual(["ord_counter", "ord_regular"]);
  });

  it("says an Express job at the counter in Express words, with its day, never 'Due in 42 hours'", () => {
    // e2e dev run, 6 Dec (shot 122): an Express pickup read "Due in 42 hours".
    const readyBy = new Date(NOW.getTime() + 42 * 3_600_000).toISOString();
    const counter = express({ id: "ord_counter", state: "ready_for_dispatch", shopAcceptance: null, readyBy } as never);
    const row = buildTodo([counter], NOW).after[0];
    expect(row.detail).not.toMatch(/Due in/);
    expect(row.detail).toBe(`Express · Client at ${formatDueTime(readyBy, NOW)}`);
  });

  it("ranks a replacement review by its answer deadline and shows the card once", () => {
    const paid = express({ id: "paid", state: "payment_authorized", shopAcceptance: null });
    const review = { ...paid, id: "review", expressOrder: { fileReplacement: { pending: {
      id: "change", answerBy: "2026-11-21T02:01:00.000Z",
    } } } };
    expect(buildTodo([paid, express(), review], NOW).express.map((job) => job.id)).toEqual(["review", "ord_express", "paid"]);
  });

  it("drops an offer whose five minutes ran out", () => {
    const late = new Date("2026-11-21T02:06:00.000Z");
    expect(buildTodo([express()], late).express).toEqual([]);
  });

  it("counts the things to do in the title", () => {
    expect(todoTitle(0)).toBe("All done for now");
    expect(todoTitle(1)).toBe("1 thing to do");
    expect(todoTitle(3)).toBe("3 things to do");
  });
});

describe("the payment line beside a status chip", () => {
  it("drops a line that only repeats the chip, and keeps one that adds to it", () => {
    const sent = { paymentMethod: "qr_manual", payments: { initial: { method: "qr_manual", status: "pending_confirmation" } } } as never;
    expect(paymentLineBeside(sent, "Payment sent, awaiting confirmation")).toBeNull();
    expect(paymentLineBeside(sent, "In production")).toBe("Payment sent, awaiting confirmation");
  });
});
