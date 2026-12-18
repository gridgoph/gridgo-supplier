/**
 * An Express pickup whose client chose cash before cash was closed for
 * vouchers that pay part of the shop's price (gridgo-api
 * `docs/EXPRESS_API.md#voucher-cash-blocked`). The client's cash would not
 * cover the shop's price, so the shop must not take cash or hand it over;
 * GRIDGO closes it, and it does not count against the shop.
 *
 * GRIDGO marks it with `expressOrder.voucherCashBlocked` (and the tracker's
 * copy). While it is present the shop sees its message and nothing that
 * invites a hand-over: no client on the way, no PIN entry, no amount to
 * collect. The marker is read first, so a copy read before GRIDGO stopped
 * sending those fields is still drawn as blocked.
 */
import type { Order } from "@/lib/api";

export type VoucherCashBlocked = {
  reason: string;
  code: string;
  /** `do_not_hand_over` for a shop. */
  nextStep: string;
  message: string;
};

/** The shop's words when a field arrives without a message (they match GRIDGO's own). */
export const VOUCHER_CASH_BLOCKED_SHOP_MESSAGE =
  "Do not take cash or hand this order over: the voucher pays part of the printing. GRIDGO will close it. This does not count against your shop.";
/** The job chip for a blocked order. */
export const VOUCHER_CASH_BLOCKED_CHIP = "Do not hand over";
/** The payment line in place of "Cash to collect at pickup". */
export const VOUCHER_CASH_BLOCKED_PAYMENT = "No cash to collect";
/** The ready step's name while blocked: printed, but nobody may collect it. */
export const VOUCHER_CASH_ON_HOLD = "On hold";
/** The earnings row while blocked: no payout is promised, and no rider evidence is asked for. */
export const VOUCHER_CASH_EARNINGS_LINE = "Nothing is released while GRIDGO closes this order.";
/** The headline over GRIDGO's message. */
export const VOUCHER_CASH_BLOCKED_HEADING = "Do not take cash or hand this over";

type Raw = Record<string, unknown>;
const obj = (value: unknown): Raw | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null;
const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

function read(raw: unknown): VoucherCashBlocked | null {
  const field = obj(raw);
  if (!field) return null;
  return {
    reason: str(field.reason) ?? "voucher_pays_shop",
    code: str(field.code) ?? "express_voucher_cash_unavailable",
    nextStep: str(field.nextStep) ?? "do_not_hand_over",
    message: str(field.message) ?? VOUCHER_CASH_BLOCKED_SHOP_MESSAGE,
  };
}

type BlockedOrder = Partial<Pick<Order, "state" | "expressOrder">> & { tracker?: unknown };

/** The blocked state of this job, or null. A cancelled or handed-over job is never blocked. */
export function voucherCashBlocked(order: BlockedOrder | null | undefined): VoucherCashBlocked | null {
  if (!order || order.state === "cancelled") return null;
  const express = obj(order.expressOrder);
  if (express?.handedOver || express?.pickedUpAt) return null;
  return read(express?.voucherCashBlocked) ?? read(obj(obj(order.tracker)?.pickup)?.voucherCashBlocked);
}
