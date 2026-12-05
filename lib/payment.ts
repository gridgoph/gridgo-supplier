import type { Order } from "@/lib/api";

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
 * - `confirmed`: GRIDGO has the money.
 * - `sent`: a receipt waits for Operations.
 * - `not_received`: an in-app payment that has not arrived (or was rejected).
 * - `cash_due`: cash the shop collects at pickup — only on the order's own
 *   `counter_cash` method, since a rider's cash-on-delivery order carries the
 *   same unpaid cash installment.
 * - `cash_to_rider`: any other cash not yet taken.
 * - `null`: the payload says nothing usable (Staff reads carry no `payments`).
 *   Nothing is paid until it is known to be, so callers name the work or the
 *   method, never a payment.
 */
export type ClientPaymentStanding = "confirmed" | "sent" | "not_received" | "cash_due" | "cash_to_rider";

const SETTLED = new Set(["confirmed", "legacy_confirmed", "not_required"]);

export function clientPaymentStanding(
  order: Partial<Pick<Order, "payments" | "paymentMethod">>,
): ClientPaymentStanding | null {
  const initial = order.payments?.initial ?? order.payments?.downpayment;
  const status = initial?.status;
  if (!status) return null;
  if (SETTLED.has(status)) return "confirmed";
  if (status === "pending_confirmation") return "sent";
  const method = initial.method ?? order.paymentMethod ?? null;
  if (order.paymentMethod === "counter_cash") return "cash_due";
  if (method === "cash" || method === "counter_cash") return "cash_to_rider";
  if (method === "qr_manual") return "not_received";
  return null;
}

/** The words for a payment still on its way, on the status chip and the payment line alike. */
export const PAYMENT_SENT_LABEL = "Payment sent, awaiting confirmation";
export const PAYMENT_NOT_RECEIVED_LABEL = "Payment not received yet";
export const CASH_DUE_LABEL = "Cash to collect at pickup";
export const CASH_TO_RIDER_LABEL = "Cash to the rider";
