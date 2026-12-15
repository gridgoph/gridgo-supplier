/*
  A shop lowers its price before the client pays (report 7E79F1DC,
  gridgoph/gridgo-api#570; the contract is gridgo-api `docs/EXPRESS_API.md`,
  "Lowering the price"). The only place `expressOrder.priceChanges`, a chat
  line's `priceChange` and the rollout switch are read.

  It is the same form and the same `POST …/express/price-offer` as the higher
  price card, and GRIDGO decides which it is by comparing the price with the
  one in force. Four rules the screens are built on:

  - **Only while GRIDGO says so.** `GET /settings` `expressPriceLoweringEnabled`
    must be `true`. Off, missing (an older GRIDGO) or unread: the form only
    goes up, exactly as before, and nothing lower is ever sent.
  - **A lower price applies at once.** No card, no Agree: the client sees the
    new total. Inside the five minutes it is also the shop's acceptance; in the
    unpaid Pay window it only lowers what the client pays.
  - **Any number of times, until the client starts paying.** After that the
    price is locked both ways. A shop cannot see the client's tap on Pay, so a
    `409 express_price_payment_started` is how this phone learns it, and the
    job is then held locked here (`store/priceLock.ts`).
  - **The Owner only.** Staff and Managers never see the shop's money and
    GRIDGO answers them `403 shop_owner_required`.
*/

import type { Order } from "@/lib/api";
import { shopExtrasOf } from "@/lib/expressExtras";
import { isAcceptFirstExpress, isFixedPriceExpress } from "@/lib/expressOrder";
import { formatPhp } from "@/lib/money";
import { priceDiscussionOf, type PriceDiscussion } from "@/lib/priceDiscussion";
import { serverClockKnown } from "@/lib/serverClock";

export type PriceChange = {
  id: string;
  at: string | null;
  direction: "lowered" | "raised";
  oldPrintingMinor: number | null;
  newPrintingMinor: number;
};

type Raw = Record<string, unknown>;
const obj = (value: unknown): Raw | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null;
const minor = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;

/** GRIDGO's rollout switch. Only an explicit `true` turns lowering on. */
export function priceLoweringSwitchedOn(settings: unknown): boolean {
  return obj(settings)?.expressPriceLoweringEnabled === true;
}

/** One applied change, from the order or a chat line; null when unreadable. */
export function parsePriceChange(raw: unknown): PriceChange | null {
  const row = obj(raw);
  const id = typeof row?.id === "string" && row.id ? row.id : null;
  const direction = row?.direction === "lowered" || row?.direction === "raised" ? row.direction : null;
  const next = minor(row?.newPrintingMinor);
  if (!row || !id || !direction || next == null) return null;
  return { id, at: typeof row.at === "string" ? row.at : null, direction, oldPrintingMinor: minor(row.oldPrintingMinor), newPrintingMinor: next };
}

/** Every applied change on the job, oldest first. Empty for Staff, who are never sent them. */
export function priceChangesOf(order: { expressOrder?: unknown } | null | undefined): PriceChange[] {
  const raw = obj(order?.expressOrder)?.priceChanges;
  return Array.isArray(raw) ? raw.map(parsePriceChange).filter((row): row is PriceChange => row !== null) : [];
}

/** The latest change, when it was a lower price. */
export function lastLowered(order: { expressOrder?: unknown } | null | undefined): PriceChange | null {
  const last = priceChangesOf(order).at(-1);
  return last?.direction === "lowered" ? last : null;
}

/**
 * The printing price GRIDGO compares a new price with, read in GRIDGO's own
 * order (`currentPrintingMinor`): the printing on the extras, else the shop's
 * price on the order. Both move with every applied change; a pending card
 * never moves them.
 */
export function priceInForce(order: Pick<Order, "supplierPriceMinor"> & { expressOrder?: unknown }): number | null {
  return shopExtrasOf(order)?.printingMinor ?? order.supplierPriceMinor ?? null;
}

/** Where a lower price can apply: inside the five minutes, or in the unpaid Pay window. */
export type LowerWindow = "discussion" | "payment";

type Lowerable = Pick<Order, "state" | "supplierPriceMinor" | "payments"> & {
  orderType?: string;
  expressOrder?: unknown;
  shopAcceptance?: { status?: string; deadlineAt?: string | null } | null;
  groupOrder?: unknown;
  basketId?: unknown;
  /** A rider collects cash: GRIDGO never lowers these. */
  cash?: unknown;
};

/** The client has started paying, as far as the shop's own read can tell. */
export function paymentStartedOnRead(order: Pick<Order, "payments" | "state">): boolean {
  if (order.state === "payment_authorized" || order.state === "initial_payment_review") return true;
  const initial = order.payments?.initial;
  return Boolean(initial && (initial.status !== "not_submitted" || initial.submittedAt));
}

/**
 * Whether this phone may offer a lower price, and where. Null whenever the
 * switch is off, for Staff and Managers, once the price is locked, and on any
 * job GRIDGO would refuse (Ask price, group orders, baskets). The deadline is
 * GRIDGO's: without its clock the phone's own decides nothing, and GRIDGO
 * refuses a late price.
 */
export function lowerPriceWindow(
  order: Lowerable | null | undefined,
  {
    switchOn,
    staff,
    locked = false,
    discussion = priceDiscussionOf(order),
    now = new Date(),
    clockKnown = serverClockKnown(),
  }: {
    switchOn: boolean;
    staff: boolean;
    locked?: boolean;
    /** A fresher discussion than the job's own, such as the chat's. */
    discussion?: PriceDiscussion | null;
    now?: Date;
    clockKnown?: boolean;
  },
): LowerWindow | null {
  if (!order || !switchOn || staff || locked) return null;
  if (!isAcceptFirstExpress(order) || order.groupOrder || order.basketId || order.cash) return null;
  const express = obj(order.expressOrder);
  if (express?.askPrice === true || paymentStartedOnRead(order)) return null;
  const before = (at: unknown) => {
    const deadline = Date.parse(typeof at === "string" ? at : "");
    return !Number.isNaN(deadline) && (!clockKnown || deadline > now.getTime());
  };
  if (!isFixedPriceExpress(order) && (discussion?.status === "discussing" || discussion?.status === "price_sent") && before(discussion.deadlineAt)) {
    return "discussion";
  }
  if (order.state === "awaiting_initial_payment" && order.shopAcceptance?.status === "accepted" && before(express?.payBy)) {
    return "payment";
  }
  return null;
}

/**
 * What the form takes, given where it is: `raise` is today's card only,
 * `lower` a lower price only (the one card is sent, or the job is accepted),
 * `either` the five minutes before a card with lowering on.
 */
export type PriceFormMode = "raise" | "lower" | "either";

export function priceFormMode(discussion: PriceDiscussion | null, window: LowerWindow | null): PriceFormMode {
  if (!window) return "raise";
  return window === "discussion" && discussion?.status === "discussing" ? "either" : "lower";
}

/** The chat line a lower price posts: "You lowered the price to ₱24.00". */
export function loweredLine(change: PriceChange | null): string {
  return change ? `You lowered the price to ${formatPhp(change.newPrintingMinor)}` : "The shop lowered the price.";
}

/** What the form says before the shop sends a lower price. */
/**
 * The question before a lower price goes out (it cannot be raised again).
 * Inside the five minutes it is also the shop's acceptance of the job.
 */
export function lowerPriceConfirm(oldMinor: number, newMinor: number, window: LowerWindow | null) {
  const next = formatPhp(newMinor);
  return {
    question: `Lower your price from ${formatPhp(oldMinor)} to ${next}?`,
    consequence:
      window === "discussion"
        ? `This also accepts the job at ${next}. It applies at once, and you can't raise the price again.`
        : `The client pays the new total. It applies at once, and you can't raise the price again.`,
    confirmLabel: `Lower to ${next}`,
    cancelLabel: "Keep my price",
  };
}

export const LOWER_PRICE_NOTE =
  "A lower price applies at once. The client sees the new total and does not need to agree. You can lower it again until the client starts paying.";
