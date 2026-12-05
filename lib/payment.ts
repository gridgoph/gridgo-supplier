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
 * The client sent its payment and GRIDGO has not confirmed it yet
 * (gridgo-supplier#350). An Express receipt under the review limit lets the
 * shop start printing before Operations checks it, so the order reads
 * `payment_authorized` while the installment still says `pending_confirmation`
 * — the installment, not the order state, is what says the money is confirmed.
 */
export function paymentAwaitsConfirmation(order: Partial<Pick<Order, "payments">>): boolean {
  return order.payments?.initial?.status === "pending_confirmation";
}

/** The words for that wait, on the status chip and the payment line alike. */
export const PAYMENT_SENT_LABEL = "Payment sent, awaiting confirmation";
