import type { Order } from "@/lib/api";
import { formatDueTime, shopDueAt } from "@/lib/dates";
import { printColourLabel, awaitsCounterCode, expressView, isExpressDocumentOrder, usesPickupPin } from "@/lib/expressOrder";
import { clientPaymentStanding, heldPaymentView, unconfirmedPaymentLabel } from "@/lib/payment";
import { clientPaymentLine, paymentMethodsLine, readClientPayment } from "@/lib/shopMoney";
import { actionsForJob, primaryAction, type SupplierActionKind, type SupplierActionRoute } from "@/lib/jobState";
import { VOUCHER_CASH_BLOCKED_PAYMENT, voucherCashBlocked } from "@/lib/voucherCashBlocked";

/**
 * The words To do puts on a job (gridgo-supplier#269): how the client paid,
 * who collects it, how many pages, and the one button a row may carry.
 *
 * Ranking is not here. `lib/homeBoard.ts` decides what comes first; this file
 * only says what each card and row reads.
 */

/* -------------------------------------------------------------------------- */
/* How the client paid                                                         */

export type PaymentKind = "in_app" | "cash" | "voucher";

/**
 * How the client paid, from the method GRIDGO recorded on the first payment.
 *
 * The shop never sees the client's reference or proof — only the method, which
 * is what tells it whether cash changes hands at all. A method this app does
 * not know reads as nothing rather than a guess.
 */
export function paymentKind(order: Pick<Order, "paymentMethod" | "payments">): PaymentKind | null {
  const method = order.payments?.initial?.method ?? order.paymentMethod ?? null;
  if (method === "cash") return "cash";
  if (method === "gridgo_voucher") return "voucher";
  if (method === "qr_manual") return "in_app";
  return null;
}

const PAYMENT_LINE: Record<PaymentKind, string> = {
  in_app: "Paid in app",
  cash: "Cash to the rider",
  voucher: "Paid by voucher",
};

export function paymentLine(
  order: Pick<Order, "paymentMethod" | "payments"> &
    Partial<Pick<Order, "clientPayment" | "fulfillmentMode" | "expressOrder" | "heldPayment">>,
): string | null {
  const hold = heldPaymentView(order);
  if (hold) return hold.label;
  // Cash cannot be taken for it, whatever the method says: never "Cash to collect at pickup".
  if (voucherCashBlocked(order)) return VOUCHER_CASH_BLOCKED_PAYMENT;
  // A payment GRIDGO does not hold yet reads exactly as the status chip does
  // (`unconfirmedPaymentLabel`), plus a voucher part GRIDGO recorded.
  const standing = clientPaymentStanding(order);
  const waiting = unconfirmedPaymentLabel(standing);
  if (waiting) {
    const voucher = readClientPayment(order.clientPayment)?.methods.includes("voucher");
    return voucher && standing !== "sent" && standing !== "not_received" ? `${waiting} + voucher` : waiting;
  }
  // Without a known confirmation (Staff reads carry no payments) the line
  // names the method and claims nothing.
  const paid = standing === "confirmed";
  // GRIDGO's own record of every method the client used wins: it is the only
  // one that says a job was paid partly by voucher and partly in the app.
  const recorded = readClientPayment(order.clientPayment);
  const line = paid ? clientPaymentLine(recorded) : paymentMethodsLine(recorded);
  if (line) return line;
  const kind = paymentKind(order);
  if (!kind) return null;
  if (paid) return PAYMENT_LINE[kind];
  return kind === "cash" ? unpaidCashLine(order) : METHOD_ONLY_LINE[kind];
}

/**
 * Unpaid cash on a read with no installment (Staff, Managers, shared phones):
 * GRIDGO writes the installment's generic `cash` over the order's own method,
 * so the job's pickup or delivery is what says who takes the money — the
 * Owner's words for each, and a neutral one when the mode is missing. Once
 * the client collected (`pickedUpAt`, or GRIDGO's `handedOver` record), the
 * counter already took the cash, so the line names the method only.
 */
function unpaidCashLine(order: Partial<Pick<Order, "fulfillmentMode" | "expressOrder">>): string {
  const express = order.expressOrder as Record<string, unknown> | null | undefined;
  if (express?.pickedUpAt || express?.handedOver) return "Cash payment";
  if (order.fulfillmentMode === "pickup") return "Cash to collect at pickup";
  if (order.fulfillmentMode === "delivery") return "Cash to the rider";
  return "Cash payment";
}

/**
 * The payment line where a status chip sits above it: null when it would only
 * repeat the chip ("Payment sent, awaiting confirmation" twice on one card).
 */
export function paymentLineBeside(
  order: Parameters<typeof paymentLine>[0],
  chipLabel: string | null | undefined,
): string | null {
  const line = paymentLine(order);
  return line && line !== chipLabel ? line : null;
}

const METHOD_ONLY_LINE: Record<Exclude<PaymentKind, "cash">, string> = {
  in_app: "In-app payment",
  voucher: "Voucher payment",
};

/**
 * Nothing to collect at the counter: only when GRIDGO says the client pays in
 * the app or by voucher. A missing or unknown method says nothing, because
 * "No cash to collect" on a guess could cost the shop the job's money. It
 * names the method, never a payment: an in-app receipt may still be with
 * Operations when the client arrives.
 */
export function noCashAtCounterLine(order: Pick<Order, "paymentMethod" | "payments">): string | null {
  const kind = paymentKind(order);
  if (kind === "in_app") return "No cash to collect. The client pays in the app.";
  if (kind === "voucher") return "No cash to collect. The client pays by voucher.";
  return null;
}

/**
 * "12 pages · A4 · B&W": the work as the counter checks it against the
 * client's bundle (report 83C6494A). The paper is named only when every file
 * uses the same one.
 */
export function counterWorkLine(
  order: Pick<Order, "title"> & Partial<Pick<Order, "orderType" | "expressOrder" | "fulfillmentMode">>,
): string {
  const view = expressView(order);
  if (!view) return order.title;
  const pages = view.totalPages == null ? null : view.totalPages === 1 ? "1 page" : `${view.totalPages} pages`;
  const papers = new Set(view.prints.map((print) => print.paper).filter(Boolean));
  const paper = papers.size === 1 ? ({ a4: "A4", short: "Short", long: "Long" }[[...papers][0]] ?? null) : null;
  const colours = new Set(view.prints.map((print) => print.colour).filter(Boolean));
  const colour =
    colours.size === 1 ? printColourLabel([...colours][0]) : colours.size > 1 && !colours.has("as_prepared") ? "B&W and colour" : null;
  return [pages, paper, colour].filter(Boolean).join(" · ") || order.title;
}

/* -------------------------------------------------------------------------- */
/* Who collects it, and what it is                                             */

export function fulfilmentLine(order: Pick<Order, "fulfillmentMode">): string {
  return order.fulfillmentMode === "delivery" ? "Rider delivers" : "Client picks up";
}

/** "24 pages · B&W" for an Express order; the job's own title for any other. */
export function workLine(
  order: Pick<Order, "title"> & Partial<Pick<Order, "orderType" | "expressOrder" | "fulfillmentMode">>,
): string {
  const view = expressView(order);
  if (!view) return order.title;
  const pages = view.totalPages == null ? null : view.totalPages === 1 ? "1 page" : `${view.totalPages} pages`;
  const colours = new Set(view.prints.map((print) => print.colour).filter(Boolean));
  const colour =
    colours.size === 1 ? printColourLabel([...colours][0]) : colours.size > 1 && !colours.has("as_prepared") ? "B&W and colour" : null;
  const line = [pages, colour].filter(Boolean).join(" · ");
  return line || order.title;
}

/** Paper, sides and copies under the headline, when every file shares them. */
export function settingsLine(order: Partial<Pick<Order, "orderType" | "expressOrder" | "fulfillmentMode">>): string | null {
  const view = expressView(order);
  if (!view || !view.prints.length) return null;
  const prints = view.prints;
  const same = <T,>(pick: (p: (typeof prints)[number]) => T): T | null => {
    const first = pick(prints[0]);
    return prints.every((p) => pick(p) === first) ? first : null;
  };
  const paper = same((p) => p.paper);
  const sides = same((p) => p.sides);
  const copies = same((p) => p.copies);
  return (
    [
      paper ? ({ a4: "A4", short: "Short", long: "Long" } as Record<string, string>)[paper] ?? paper : null,
      sides === "two" ? "2 sides" : sides === "one" ? "1 side" : null,
      copies != null ? (copies === 1 ? "1 copy" : `${copies} copies`) : null,
    ]
      .filter(Boolean)
      .join(" · ") || null
  );
}

/* -------------------------------------------------------------------------- */
/* The one button a To do row may carry                                        */

export type QuickAction = {
  label: "Ready" | "Code" | "PIN" | "Photos";
  route: SupplierActionRoute;
  kind: SupplierActionKind;
};

const PHOTO_STEPS: SupplierActionKind[] = [
  "add_production_photo",
  "add_packing_photo",
  "send_finished_photos",
  "add_proof",
];

/**
 * Ready, Code or Photos, straight from the row (gridgo-supplier#269).
 *
 * Only these three: each opens the same step the job screen would, so nothing
 * on a row commits anything a shop has not seen. Accepting, declining and
 * every other step stay on the job.
 */
export function quickAction(order: Order, now: Date = new Date()): QuickAction | null {
  // The client is at the counter: the code comes before any photo owed, which waits for no one.
  // An on-my-way order is handed over with the client's PIN; older ones with the counter code.
  const code = usesPickupPin(order) ? "PIN" : "Code";
  if (awaitsCounterCode(order)) return { label: code, route: "/job/[id]/counter-code", kind: "enter_counter_code" };
  const action = primaryAction(order, now);
  if (!action) return null;
  if (action.kind === "enter_counter_code") return { label: code, route: "/job/[id]/counter-code", kind: action.kind };
  if (action.kind === "ready_for_pickup") return { label: "Ready", route: "/job/[id]/handoff", kind: action.kind };
  if (PHOTO_STEPS.includes(action.kind)) {
    const route: SupplierActionRoute =
      action.kind === "add_production_photo"
        ? "/job/[id]/progress-photo"
        : action.kind === "send_finished_photos"
          ? "/job/[id]/finished"
          : action.kind === "add_proof"
            ? "/job/[id]/fulfilment"
            : "/job/[id]/handoff";
    return { label: "Photos", route, kind: action.kind };
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Express: the card on top                                                    */

export type ExpressStage = "offer" | "awaiting_payment" | "working" | "counter";

/**
 * Where an Express job stands for its card: still an offer, accepted and
 * waiting on the client's payment, on the press, or ready and waiting for the
 * client's code.
 */
export function expressStage(order: Order): ExpressStage | null {
  if (!isExpressDocumentOrder(order)) return null;
  if (order.state === "supplier_assigned") return "offer";
  if (order.state === "awaiting_initial_payment" || order.state === "initial_payment_review") {
    return "awaiting_payment";
  }
  if (["payment_authorized", "production", "supplier_self_qc"].includes(order.state)) return "working";
  if (awaitsCounterCode(order)) return "counter";
  return null;
}

/**
 * The transitions behind "It's ready", in order.
 *
 * Only a job already on the press can be marked ready. Photo and QA gates still apply.
 */
export function expressReadySteps(order: Order, now: Date = new Date()): string[] {
  if (expressStage(order) !== "working") return [];
  const actions = actionsForJob(order, now);
  // A photo owed for pay takes the job's yellow, but It's ready still means ready.
  return actions.some((a) => a.kind === "ready_for_pickup") ? ["ready_for_dispatch"] : [];
}

/**
 * When It's ready cannot send anything yet, the photo step GRIDGO wants on
 * the way to ready — never the pay evidence, which is a different errand.
 */
export function expressReadyPhotoStep(order: Order, now: Date = new Date()): SupplierActionKind | null {
  const kinds = actionsForJob(order, now).map((a) => a.kind);
  return (["send_finished_photos", "add_production_photo"] as const).find((kind) => kinds.includes(kind)) ?? null;
}

/**
 * When an Express job is promised, in the words of who comes for it: "Rider
 * at 9:38 PM tomorrow", "Client at 7:09 AM". GRIDGO's own time, with its day
 * when that is not today. Null without a time.
 */
export function expressDueLine(
  order: Pick<Order, "fulfillmentMode"> & { readyBy?: string | null },
  now: Date = new Date(),
): string | null {
  const due = formatDueTime(shopDueAt(order), now);
  if (!due) return null;
  return `${order.fulfillmentMode === "delivery" ? "Rider" : "Client"} at ${due}`;
}

/** The timeline note each step leaves on the client's order. */
export const EXPRESS_STEP_NOTE: Record<string, string> = {
  production: "Printing",
  ready_for_dispatch: "Ready",
};

/** Things on To do, said as a count in the title. */
export function todoTitle(count: number): string {
  if (count === 0) return "All done for now";
  return count === 1 ? "1 thing to do" : `${count} things to do`;
}
