import type { Order } from "@/lib/api";
import { formatDueFull } from "@/lib/dates";
import { voucherCashBlocked } from "@/lib/voucherCashBlocked";

function hasOutstandingBalance(order: Partial<Pick<Order, "payments">>): boolean {
  const balance = order.payments?.final_online ?? order.payments?.balance;
  return balance?.status === "not_submitted" || balance?.status === "pending_confirmation";
}

/** Only the order snapshot can report release. A deadline alone never pays the shop. */
export function heldPaymentView(order: Partial<Pick<Order, "heldPayment" | "payments" | "paymentMethod">>) {
  const raw = order.heldPayment;
  if (!raw || typeof raw !== "object") return null;
  const { status, releaseDueAt, releasedBy, simulated } = raw as Record<string, unknown>;
  const prefix = simulated === true ? "Test order · " : "";
  switch (status) {
    case "held": {
      const method = order.payments?.initial?.method;
      if ([order.paymentMethod, method].some((value) => value === "counter_cash" || value === "cash")) return null;
      const standing = clientPaymentStanding(order);
      if (standing && standing !== "confirmed") return null;
      const partial = hasOutstandingBalance(order);
      const due = typeof releaseDueAt === "string" && Number.isFinite(Date.parse(releaseDueAt)) ? releaseDueAt : null;
      return {
        status,
        label: prefix + (partial ? "Downpayment held by GRIDGO" : "Paid and held by GRIDGO"),
        // Only job details need a formatted timestamp. List rows use the label alone.
        get detail() {
          return due
            ? `The hold ends when the client confirms receipt or on ${formatDueFull(due)}, unless they report a problem.`
            : "The hold ends when the client confirms receipt or 24 hours after pickup or delivery, unless they report a problem.";
        },
      };
    }
    case "disputed":
      return { status, label: prefix + "Payment disputed", detail: "Your shop’s share is on hold while Operations reviews the report." };
    case "released":
      return {
        status,
        label: prefix + "Client payment hold ended",
        detail: releasedBy === "client"
          ? "The client confirmed receipt. Your shop’s payout follows its own schedule."
          : "The payment hold ended. Your shop’s payout follows its own schedule.",
      };
    case "refund_pending":
      return { status, label: prefix + "Client refund pending", detail: null };
    case "refunded":
      return { status, label: prefix + "Client refunded", detail: null };
    default:
      return null;
  }
}

/**
 * Whether the client paid this job in one transfer, with no balance to come.
 *
 * New orders are paid 100% up front; older ones were split 75/25. The client's
 * money is not this app's business, but a chip that says "Downpayment in" on a
 * job the client paid in full contradicts what the client's own app tells them.
 * Same rule as gridgo-client `lib/payment.ts`: any one signal is enough — the
 * snapshotted percentage, a zero balance, or a balance marked `not_required`.
 */
export function paysInFull(
  order: Partial<Pick<Order, "payments" | "downpaymentPercent" | "balanceMinor">>,
): boolean {
  if (order.downpaymentPercent === 100) return true;
  if (order.balanceMinor === 0) return true;
  const balance = order.payments?.final_online ?? order.payments?.balance;
  return balance?.status === "not_required";
}

/**
 * Where the client's first payment stands, from the installment itself
 * (gridgo-supplier#350). An Express QR receipt under the review limit lets the
 * shop print before Operations checks it, and a rejected receipt goes back to
 * `not_submitted`, while the order stays `payment_authorized` throughout — so
 * the order state never says the money is in; only a confirmed installment does.
 *
 * - `confirmed`: GRIDGO has the money (`confirmed`, or `legacy_confirmed` on a
 *   backfilled order). `not_required` describes a zero balance, never a first
 *   payment, so on the initial installment it confirms nothing.
 * - `sent`: a receipt waits for Operations.
 * - `not_received`: an in-app payment that has not arrived (or was rejected).
 * - `cash_due`: cash the shop collects at pickup — only on the order's own
 *   `counter_cash` method, since a rider's cash-on-delivery order carries the
 *   same unpaid cash installment.
 * - `cash_to_rider`: unpaid cash on an order whose own method is `cash`.
 * - `cash`: unpaid cash with no order-level method to say who collects it.
 * - `null`: the payload says nothing usable (Staff reads carry no `payments`).
 *   Nothing is paid until it is known to be, so callers name the work or the
 *   method, never a payment.
 */
export type ClientPaymentStanding =
  | "confirmed"
  | "sent"
  | "not_received"
  | "cash_due"
  | "cash_to_rider"
  | "cash";

const CONFIRMED = new Set(["confirmed", "legacy_confirmed"]);

export function clientPaymentStanding(
  order: Partial<Pick<Order, "payments" | "paymentMethod">>,
): ClientPaymentStanding | null {
  const initial = order.payments?.initial ?? order.payments?.downpayment;
  const status = initial?.status;
  if (!status) return null;
  if (CONFIRMED.has(status)) return "confirmed";
  if (status === "pending_confirmation") return "sent";
  // A zero balance's code on a first payment is unexpected data: say nothing.
  if (status === "not_required") return null;
  if (order.paymentMethod === "counter_cash") return "cash_due";
  const method = initial.method ?? order.paymentMethod ?? null;
  if (method === "cash" || method === "counter_cash") {
    return order.paymentMethod === "cash" ? "cash_to_rider" : "cash";
  }
  if (method === "qr_manual") return "not_received";
  return null;
}

/**
 * The one set of words for a payment GRIDGO does not hold yet. The status chip
 * and the payment line both read it, from the same standing, so the two on one
 * card can never disagree.
 */
const UNCONFIRMED_LABEL: Record<Exclude<ClientPaymentStanding, "confirmed">, string> = {
  sent: "Payment sent, awaiting confirmation",
  not_received: "Payment not received yet",
  cash_due: "Cash to collect at pickup",
  cash_to_rider: "Cash to the rider",
  cash: "Cash payment",
};

export function unconfirmedPaymentLabel(standing: ClientPaymentStanding | null): string | null {
  return standing && standing !== "confirmed" ? UNCONFIRMED_LABEL[standing] : null;
}

/**
 * Payment alerts that stay true when read later (gridgo-supplier#350).
 * GRIDGO writes "Start printing / The client sent the payment" when a QR
 * receipt under the review limit lets the shop print, "GRIDGO is checking the
 * payment / Hold the slot" when Operations checks it first, and "Payment is
 * clear" on any job that may start — which an Express receipt still with
 * Operations is not. A stored alert is read again after Operations may have
 * rejected or confirmed the receipt, so both receipt alerts name the event
 * and send the shop to the job, whose chip says where the payment stands.
 */
const RECEIPT_BODIES = new Set(["The client sent the payment.", "Hold the slot; GRIDGO confirms within minutes."]);
const RECEIPT = {
  title: "Payment receipt sent",
  body: "The client submitted a payment receipt. Open the job to check its status.",
};

export function presentPaymentAlert(alert: {
  type?: string | null;
  title: string;
  body: string;
}): { title: string; body: string } | null {
  const body = alert.body.trim();
  if (alert.type === "express_order" && RECEIPT_BODIES.has(body)) return RECEIPT;
  if (alert.type === "shop_job_may_start" && body.startsWith("Payment is clear. ")) {
    return { title: alert.title, body: body.slice("Payment is clear. ".length) };
  }
  return null;
}

/**
 * Whether GRIDGO will refuse "It's ready" for want of a confirmed payment
 * (gridgo-api `docs/EXPRESS_API.md`, accept-first delivery: `409
 * payment_required`). A receipt under the review limit lets the shop print an
 * accept-first Express delivery, but a rider is called only once Operations
 * confirms the payment. This only lets the screen say so before the tap;
 * GRIDGO's refusal is what the card trusts, and a read without payments
 * (Staff) or without `acceptFlow` (older orders) predicts nothing.
 */
export function readyWaitsOnPayment(
  order: Partial<Pick<Order, "payments" | "paymentMethod" | "fulfillmentMode" | "expressOrder">>,
): boolean {
  const express = order.expressOrder as { acceptFlow?: unknown } | null | undefined;
  if (express?.acceptFlow !== 2 || order.fulfillmentMode !== "delivery") return false;
  const standing = clientPaymentStanding(order);
  return standing === "sent" || standing === "not_received";
}

/** What the shop is told while "It's ready" waits on GRIDGO's payment check. */
export const READY_WAITS_ON_PAYMENT =
  "Waiting on GRIDGO's payment check. You can mark this ready as soon as the client's payment is confirmed. This updates by itself.";

/** The same wait when the client's receipt was turned back and the payment has not arrived. */
export const READY_WAITS_ON_RESEND =
  "The client's payment has not arrived yet. You can mark this ready once GRIDGO confirms it. This updates by itself.";

/**
 * GRIDGO's last answer, when the job's own record cannot say the wait is over:
 * Staff, Managers and PIN workers are never sent payment fields, so for them
 * nothing on the phone can clear this by itself. It says only what the phone
 * knows — the payment is not confirmed — never that a check is under way: a
 * receipt Operations turned back is waiting on the client, not on GRIDGO. The
 * shop taps Check again; it promises no automatic update. (When GRIDGO adds a
 * payment-free readiness signal to the work projection, this reads that.)
 */
export const READY_REFUSED_FOR_PAYMENT =
  "The client's payment is not confirmed yet, so this job can't be marked ready.";

/**
 * How "It's ready" waits on the payment, if it does:
 * - `auto`: the job's own record shows the wait (an Owner read), and a later
 *   read clears it — `text` says which wait.
 * - `retry`: GRIDGO refused for want of payment and the record cannot say when
 *   that ends, so the shop is offered Check again.
 */
export type ReadyPaymentWait = { kind: "auto"; text: string } | { kind: "retry"; text: string };

export function readyPaymentWait(
  order: Partial<Pick<Order, "payments" | "paymentMethod" | "fulfillmentMode" | "expressOrder">>,
  refused: boolean,
): ReadyPaymentWait | null {
  if (readyWaitsOnPayment(order)) {
    const resend = clientPaymentStanding(order) === "not_received";
    return { kind: "auto", text: resend ? READY_WAITS_ON_RESEND : READY_WAITS_ON_PAYMENT };
  }
  return refused ? { kind: "retry", text: READY_REFUSED_FOR_PAYMENT } : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/**
 * Whether the shop gets its share of this job in cash — from the client at its
 * counter, or from the rider of a cash delivery — so GRIDGO never pays the base.
 * The same rule as gridgo-api `shopPaidInCash` (`src/shop-payment-method.js`),
 * read from the fields the Owner's projection carries: a confirmed first
 * payment decides first, then the method chosen last, since an order that moved
 * shops can still name cash the client never paid.
 *
 * It decides how an online extra is paid (gridgo-api `docs/SHOP_MONEY_API.md`
 * "Extras the client paid online"): on such a job GRIDGO pays the extra alone,
 * separately, never with a payout part.
 */
export function shopPaidInCash(
  order: Partial<Pick<Order, "cash" | "payments" | "paymentMethod" | "clientPayment" | "expressOrder">>,
): boolean {
  // No cash is taken for a voucher order that cannot be paid in cash, whatever its method says.
  if (voucherCashBlocked(order)) return false;
  if (record(order.cash)) return true;
  const initial = order.payments?.initial;
  if (initial?.status === "confirmed" && initial.confirmationSource) return initial.confirmationSource === "counter_cash";
  if (order.paymentMethod === "qr_manual") return false;
  if (order.paymentMethod === "counter_cash") return true;
  const methods = record(order.clientPayment)?.methods;
  if (Array.isArray(methods) && methods.includes("counter_cash")) return true;
  // An Express cash pickup: GRIDGO sends the shop the cash to collect while the
  // client is on the way, and whether cash was taken at the hand-over. The
  // server's own `paymentRelease` is never projected to a shop.
  const express = record(order.expressOrder);
  const collect = record(express?.counterCollection)?.amountMinor;
  if (typeof collect === "number" && collect > 0) return true;
  return record(express?.handedOver)?.cashReceived === true;
}

type AcceptPayment = Partial<Pick<Order,
  "cash" | "payments" | "paymentMethod" | "heldPayment" | "fulfillmentMode" | "clientPayment" | "expressOrder"
>>;

const RIDER_COLLECTION = "The rider pays your shop in cash when they collect the job.";

/** Express can reach acceptance before the client chooses how to pay. Pickup alone never means cash. */
export function acceptCashLine(order: AcceptPayment, view: "owner" | "staff" | "express"): string | null {
  const standing = clientPaymentStanding(order);
  if (standing === "confirmed" || standing === "sent" || standing === "not_received") return null;
  const method = order.payments?.initial?.method ?? order.paymentMethod ?? null;
  const cash = standing === "cash_due" || standing === "cash_to_rider" || standing === "cash"
    || method === "cash" || method === "counter_cash" || shopPaidInCash(order);
  if (!cash) return null;
  if (standing === "cash_due" || order.paymentMethod === "counter_cash" || order.fulfillmentMode === "pickup") {
    return view === "express" ? "Collect cash from the client at pickup." : "The client pays in cash at pickup.";
  }
  if (standing === "cash_to_rider" || order.fulfillmentMode === "delivery") {
    // Only the regular Owner screen has a separate "How it reaches you" panel.
    const delivery = "The client pays in cash when the rider delivers it.";
    return view === "owner" ? delivery : `${RIDER_COLLECTION} ${delivery}`;
  }
  return "The client pays in cash.";
}

/** A hold confirms a payment, not the entire balance or the shop's payout. */
export function acceptPaymentLine(order: AcceptPayment, staff = false): string | null {
  const standing = clientPaymentStanding(order);
  if (standing === "sent") return "The client's payment is being checked.";
  if (standing === "not_received") return "GRIDGO is waiting for the client's payment.";
  const cash = acceptCashLine(order, staff ? "staff" : "owner");
  if (cash) return cash;

  // Staff and Managers receive no installments. Without a hold, their QR method alone says nothing.
  const installment = order.payments?.initial ?? order.payments?.downpayment;
  if (installment && standing !== "confirmed") return null;
  const held = heldPaymentView(order)?.status === "held";
  if (hasOutstandingBalance(order)) {
    if (held) return "GRIDGO is holding the client's downpayment. A balance is still due.";
    return standing === "confirmed" ? "The client's downpayment is confirmed. A balance is still due." : null;
  }
  if (held) return "GRIDGO is holding the client's payment.";
  return standing === "confirmed" ? "The client has paid." : null;
}

/** The lede on "Accept this job": what was ordered, the payment as far as it is known, the promise. */
export function acceptLede(order: AcceptPayment, staff: boolean): string {
  const payment = acceptPaymentLine(order, staff);
  return staff
    ? [payment, "Accepting confirms the shop can run it by the date below."].filter(Boolean).join(" ")
    : ["The client chose this from your board, at your price.", payment, "Accepting confirms your shop can run it by the date below."]
        .filter(Boolean)
        .join(" ");
}

/**
 * "How it reaches you" on a job the shop takes in cash, or null for a job
 * GRIDGO pays out in parts. A cash delivery (payout plan 3, one `cash_shop`
 * stage) is paid by the rider before pickup (gridgo-api
 * `docs/CASH_ON_DELIVERY_API.md`); counter cash is taken at the shop. Neither
 * is a GRIDGO payout, so the plan's parts must not be described.
 */
export function cashPayoutLine(
  order: Partial<Pick<Order, "cash" | "payments" | "paymentMethod" | "clientPayment" | "expressOrder" | "fulfillmentMode">>,
): string | null {
  if (!shopPaidInCash(order)) return null;
  return record(order.cash) || order.fulfillmentMode === "delivery"
    ? `${RIDER_COLLECTION} GRIDGO sends no payout for it.`
    : "Your shop takes the client's cash when they collect the job. GRIDGO sends no payout for it.";
}
