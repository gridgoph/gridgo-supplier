/*
  Express price discussion (report 14BC3220, gridgoph/gridgo-api#529; the
  contract is gridgo-api `docs/EXPRESS_API.md`, "Price discussion"). The only
  place `expressOrder.priceDiscussion` and a chat line's `priceOffer` are read.

  Some files cost more to print than the shop's listed price — a thesis with
  eight full-page photos. Instead of declining, the shop taps Discuss price:
  GRIDGO pauses the one-minute clock, gives both sides five minutes in the
  Express chat, and the shop sends one agreed price as a card the client
  agrees or disagrees with. Four rules the screens are built on:

  - **One discussion and one card per shop per order.** Once started it is
    never offered again, and once a card is sent the sheet is gone.
  - **The card only goes up**, with no ceiling. It is the shop's printing
    price (what it gets); GRIDGO's fee is the server's arithmetic, not ours.
    A lower price takes the same form but no card (`lib/priceLowering.ts`).
  - **The server owns both clocks.** `deadlineAt` is drawn, never computed.
  - **The result never touches the accept rate**, so it is said without blame:
    "Client agreed. It's on To do." or "No deal. It went to another shop."

  Prices are said in the product's own unit — per page for documents and A3,
  per sheet for plans — from `product.unit`, never a product name.
*/

import type { Order } from "@/lib/api";
import { isFixedPriceExpress } from "@/lib/expressOrder";
import { formatPhp } from "@/lib/money";
import { serverClockKnown } from "@/lib/serverClock";

export type PriceDiscussionStatus =
  | "discussing"
  | "price_sent"
  | "agreed"
  | "disagreed"
  | "timed_out"
  | "declined"
  | "cancelled"
  /** The shop lowered the price instead (`lib/priceLowering.ts`): accepted at once, no Agree. */
  | "lowered";

export type PriceReason = "heavy_ink_or_photos" | "special_paper" | "file_needs_fixing" | "other";

export type ExpressProduct = {
  /** "page" or "sheet": the word every per-unit price uses. */
  unit: string;
  /** Billable units across every file and copy; null when GRIDGO sent none. */
  unitCount: number | null;
};

export type PriceSide = {
  printingMinor: number;
  perUnitMinor: number | null;
  gridgoFeeMinor: number | null;
};

export type PriceOffer = {
  id: string;
  sentAt: string | null;
  reason: PriceReason | null;
  note: string | null;
  /** Null only on an Ask price card (`source: "ask_price"`): the shop had no price before. */
  oldPrice: PriceSide | null;
  newPrice: PriceSide;
  /** "ask_price" when the card came from the shop's Ask price form (`lib/askPrice.ts`). */
  source?: "ask_price" | null;
};

export type PriceDiscussion = {
  status: PriceDiscussionStatus;
  startedAt: string | null;
  /** The five minutes both sides share. */
  deadlineAt: string | null;
  /** The shop's printing price before the discussion; null for a viewer GRIDGO hides money from. */
  listedPrintingMinor: number | null;
  product: ExpressProduct | null;
  offer: PriceOffer | null;
  /** Where the job went after no deal: another shop, or the client's map. */
  destination: "another_shop" | "map" | null;
  /**
   * The shop's printing price after its latest lower price, from
   * `priceChanges` (`lib/priceLowering.ts`). Null when it never lowered, or
   * for Staff and Managers, who are never sent the figure.
   */
  loweredToMinor: number | null;
};

export const PRICE_REASONS: { value: PriceReason; label: string }[] = [
  { value: "heavy_ink_or_photos", label: "Heavy ink or photos" },
  { value: "special_paper", label: "Special paper" },
  { value: "file_needs_fixing", label: "File needs fixing" },
  { value: "other", label: "Other" },
];

export const PRICE_NOTE_MAX = 100;

/**
 * What GRIDGO tells the shop when a discussion ends. Each opens the new-order
 * screen, which reads the result even after the job has gone to another shop.
 */
export const PRICE_DISCUSSION_NOTICES = [
  "express_price_agreed",
  "express_price_disagreed",
  "express_price_timed_out",
  "express_price_rerouted",
  "express_price_cancelled",
] as const;

export function isPriceDiscussionNotice(type: string | null | undefined): boolean {
  return (PRICE_DISCUSSION_NOTICES as readonly string[]).includes(type ?? "");
}

/** The tip under a new Express order, beside Discuss price. */
export const DISCUSS_PRICE_TIP = {
  before: "File costs more to print than your listed price? Tap ",
  bold: "Discuss price",
  after: " to chat with the client. Your clock pauses for 5 minutes.",
};

/** What the sheet says before the shop sends. */
export const SEND_PRICE_NOTE =
  "Send the price you agreed in chat. It shows in the chat for the client to Agree. If they agree, the job is yours at this price.";

const STATUSES: readonly PriceDiscussionStatus[] = [
  "discussing",
  "price_sent",
  "agreed",
  "disagreed",
  "timed_out",
  "declined",
  "cancelled",
  "lowered",
];

type Raw = Record<string, unknown>;
const obj = (value: unknown): Raw | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null;
const str = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const minor = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;

function readProduct(raw: unknown): ExpressProduct | null {
  const row = obj(raw);
  if (!row) return null;
  const count = typeof row.unitCount === "number" && Number.isSafeInteger(row.unitCount) && row.unitCount > 0 ? row.unitCount : null;
  return { unit: str(row.unit) ?? "page", unitCount: count };
}

function readSide(raw: unknown): PriceSide | null {
  const row = obj(raw);
  const printing = minor(row?.printingMinor);
  if (!row || printing == null) return null;
  return { printingMinor: printing, perUnitMinor: minor(row.perUnitMinor), gridgoFeeMinor: minor(row.gridgoFeeMinor) };
}

/** A card as GRIDGO sends it on the discussion or on its chat line; null when unreadable. */
export function parsePriceOffer(raw: unknown): PriceOffer | null {
  const row = obj(raw);
  const id = str(row?.id);
  const oldPrice = readSide(row?.oldPrice);
  const newPrice = readSide(row?.newPrice);
  const source = row?.source === "ask_price" ? "ask_price" : null;
  // An Ask price card has no earlier price to compare; every other card must have one.
  if (!row || !id || !newPrice || (!oldPrice && !(source && row.oldPrice == null))) return null;
  const reason = PRICE_REASONS.find((item) => item.value === row.reason)?.value ?? null;
  const note = typeof row.note === "string" && row.note.trim() ? row.note.trim() : null;
  return { id, sentAt: str(row.sentAt), reason, note, oldPrice, newPrice, source };
}

/** The discussion as GRIDGO sends it; null for none, or one this app cannot read. */
export function parsePriceDiscussion(raw: unknown): PriceDiscussion | null {
  const row = obj(raw);
  const status = STATUSES.find((value) => value === row?.status);
  if (!row || !status) return null;
  return {
    status,
    startedAt: str(row.startedAt),
    deadlineAt: str(row.deadlineAt),
    listedPrintingMinor: minor(row.listedPrintingMinor),
    product: readProduct(row.product),
    offer: parsePriceOffer(row.offer),
    destination: row.destination === "another_shop" || row.destination === "map" ? row.destination : null,
    loweredToMinor: latestLowered(row.priceChanges),
  };
}

function latestLowered(raw: unknown): number | null {
  const last = obj(Array.isArray(raw) ? raw.at(-1) : null);
  return last?.direction === "lowered" ? minor(last.newPrintingMinor) : null;
}

/** The job's discussion, from `expressOrder.priceDiscussion`. */
export function priceDiscussionOf(order: { expressOrder?: unknown } | null | undefined): PriceDiscussion | null {
  if (isFixedPriceExpress(order)) return null;
  return parsePriceDiscussion(obj(order?.expressOrder)?.priceDiscussion);
}

/** The Express product before a discussion: `expressOrder.product`. */
export function expressProductOf(order: { expressOrder?: unknown } | null | undefined): ExpressProduct | null {
  return readProduct(obj(order?.expressOrder)?.product);
}

/** The discussion ended with the job this shop's: the client agreed, or the shop lowered the price. */
export function isPriceSettled(discussion: PriceDiscussion | null | undefined): boolean {
  return discussion?.status === "agreed" || discussion?.status === "lowered";
}

/** Talking: the clock is paused and the five minutes run. */
export function isDiscussing(discussion: PriceDiscussion | null | undefined): discussion is PriceDiscussion {
  return discussion?.status === "discussing" || discussion?.status === "price_sent";
}

/**
 * Discuss price is offered once, to the person who can name a price: an
 * accept-first offer still inside its minute, no discussion yet, not a group
 * order, and an Owner — Staff and Managers never see the shop's money, so a
 * price is not theirs to set. GRIDGO refuses everything else regardless.
 */
export function canDiscussPrice(
  order: Pick<Order, "state" | "shopAcceptance" | "supplierPriceMinor"> & { expressOrder?: unknown; groupOrder?: unknown },
  { staff, now = new Date(), clockKnown = serverClockKnown() }: { staff: boolean; now?: Date; clockKnown?: boolean },
): boolean {
  if (staff || order.state !== "supplier_assigned" || order.groupOrder || isFixedPriceExpress(order)) return false;
  const express = obj(order.expressOrder);
  if (express?.acceptFlow !== 2 || express.priceDiscussion) return false;
  if (order.shopAcceptance?.status !== "pending") return false;
  const deadline = Date.parse(order.shopAcceptance.deadlineAt ?? "");
  // Past the minute only on GRIDGO's clock; without it, GRIDGO's "pending" stands.
  if (Number.isNaN(deadline) || (clockKnown && deadline <= now.getTime())) return false;
  return typeof order.supplierPriceMinor === "number" && order.supplierPriceMinor > 0;
}

/**
 * Send agreed price: only while talking, before the one card is sent, and
 * before GRIDGO's deadline. A discussion whose deadline cannot be read is
 * treated as closed — the screen reads it again rather than guess.
 * `now` is GRIDGO's clock (`serverNow`).
 */
export function canSendPrice(
  discussion: PriceDiscussion | null | undefined,
  { staff, now = new Date(), clockKnown = serverClockKnown() }: { staff: boolean; now?: Date; clockKnown?: boolean },
): boolean {
  if (staff || discussion?.status !== "discussing" || discussion.listedPrintingMinor == null) return false;
  const deadline = Date.parse(discussion.deadlineAt ?? "");
  if (Number.isNaN(deadline)) return false;
  // Without GRIDGO's time the phone's own clock decides nothing: GRIDGO refuses a late card.
  return !clockKnown || deadline > now.getTime();
}

/**
 * Whether the five minutes are over as far as this phone can say: only on
 * GRIDGO's clock. Without it, only GRIDGO's own status ends the discussion.
 */
export function discussionLapsed(
  discussion: PriceDiscussion | null | undefined,
  now: Date,
  clockKnown: boolean = serverClockKnown(),
): boolean {
  if (discussion?.status !== "discussing") return false;
  const deadline = Date.parse(discussion.deadlineAt ?? "");
  return clockKnown && !Number.isNaN(deadline) && deadline <= now.getTime();
}

/** The printing price per unit, rounded half-up to a centavo — GRIDGO's own rule. */
export function perUnitMinor(printingMinor: number, unitCount: number | null): number | null {
  if (!unitCount) return null;
  const count = BigInt(unitCount);
  return Number((2n * BigInt(printingMinor) + count) / (2n * count));
}

/** "₱3.00 per page", or null when the unit count is unknown. */
export function perUnitLine(printingMinor: number, product: ExpressProduct | null): string | null {
  const each = perUnitMinor(printingMinor, product?.unitCount ?? null);
  return each == null ? null : `${formatPhp(each)} per ${product?.unit ?? "page"}`;
}

/** "12 pages", "1 sheet". */
export function unitCountLine(product: ExpressProduct | null): string | null {
  const count = product?.unitCount;
  if (!count) return null;
  const unit = product?.unit ?? "page";
  return `${count} ${count === 1 ? unit : `${unit}s`}`;
}

/** The discussion bar: "Your listed price ₱36.00 (₱3.00 per page)". */
export function listedPriceLine(discussion: PriceDiscussion): string | null {
  const listed = discussion.listedPrintingMinor;
  if (listed == null) return null;
  const each = perUnitLine(listed, discussion.product);
  return each ? `Your listed price ${formatPhp(listed)} (${each})` : `Your listed price ${formatPhp(listed)}`;
}

/** The sheet's subtitle: "Your listed price: ₱36.00 · ₱3.00 per page · 12 pages". */
export function listedSummary(listedMinor: number, product: ExpressProduct | null, label = "Your listed price"): string {
  return [`${label}: ${formatPhp(listedMinor)}`, perUnitLine(listedMinor, product), unitCountLine(product)]
    .filter(Boolean)
    .join(" · ");
}

export type PriceDraft = {
  /** The new printing price in centavos, when it can be read. */
  minor: number | null;
  /** Why it cannot be sent yet, in the shop's words; null when it can. */
  error: string | null;
  /** Below the price it is compared with: GRIDGO applies it at once (`lib/priceLowering.ts`). */
  lower: boolean;
};

/**
 * The typed price, checked: pesos with up to two decimals. `raise` (today's
 * card) must be higher than `baseMinor`, with no ceiling; `lower` must be
 * below it; `either` takes both while the one card is unsent and lowering is
 * on. A price is never zero.
 */
export function readPriceDraft(text: string, baseMinor: number, mode: "raise" | "lower" | "either" = "raise"): PriceDraft {
  const cleaned = text.trim().replace(/,/g, "");
  if (!cleaned) return { minor: null, error: "Enter the new price.", lower: false };
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return { minor: null, error: "Enter pesos and centavos, like 54.00.", lower: false };
  const [whole, fraction = ""] = cleaned.split(".");
  const value = BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) return { minor: null, error: "That price is too large.", lower: false };
  const minorValue = Number(value);
  const lower = minorValue < baseMinor;
  if (mode !== "raise" && minorValue < 1) return { minor: minorValue, error: "Enter a price above ₱0.00.", lower };
  if (mode === "lower" && !lower) {
    return { minor: minorValue, error: `Make it lower than your current price of ${formatPhp(baseMinor)}.`, lower };
  }
  if (mode === "either" && minorValue === baseMinor) {
    return { minor: minorValue, error: `Make it higher or lower than your listed price of ${formatPhp(baseMinor)}.`, lower };
  }
  if (mode === "raise" && minorValue <= baseMinor) {
    return { minor: minorValue, error: `Make it higher than your listed price of ${formatPhp(baseMinor)}.`, lower: false };
  }
  return { minor: minorValue, error: null, lower };
}

/**
 * The live line under the price: "₱4.50 per page · +₱18.00 from your listed
 * price", or "−₱12.00 from your current price" for a lower one.
 */
export function priceChangeLine(
  newMinor: number,
  baseMinor: number,
  product: ExpressProduct | null,
  base: "listed" | "current" = "listed",
): string {
  const each = perUnitLine(newMinor, product);
  const sign = newMinor < baseMinor ? "−" : "+";
  const change = `${sign}${formatPhp(Math.abs(newMinor - baseMinor))} from your ${base} price`;
  return each ? `${each} · ${change}` : change;
}

/** The note, trimmed and held to GRIDGO's 100 characters (counted as the server counts them). */
export function clampNote(text: string): string {
  return [...text].slice(0, PRICE_NOTE_MAX).join("");
}

export function reasonLabel(reason: PriceReason | null): string | null {
  return PRICE_REASONS.find((item) => item.value === reason)?.label ?? null;
}

export type DiscussionResult = { title: string; line: string | null; tone: "success" | "neutral" };

/**
 * What the shop is told when the discussion ends. Neither result counts
 * against the shop, so neither is said as a failure.
 *
 * Where the job went is GRIDGO's `destination`, never a guess: after no deal
 * the client has a minute to choose (`null`) and may open the map (`map`), so
 * "It went to another shop." is said only once GRIDGO says `another_shop`.
 * Until then "No deal." stands alone.
 */
export function discussionResult(discussion: PriceDiscussion | null | undefined): DiscussionResult | null {
  const movedOn = discussion?.destination === "another_shop";
  switch (discussion?.status) {
    case "agreed":
      return { title: "Client agreed.", line: "It's on To do.", tone: "success" };
    case "lowered":
      // Staff and Managers are never sent the figure, so they hear only that it happened.
      return {
        title:
          discussion.loweredToMinor != null
            ? `You lowered the price to ${formatPhp(discussion.loweredToMinor)}.`
            : "The price was lowered.",
        line: "It's on To do.",
        tone: "success",
      };
    case "disagreed":
    case "timed_out":
      return { title: "No deal.", line: movedOn ? "It went to another shop." : null, tone: "neutral" };
    case "declined":
      return { title: "Declined.", line: movedOn ? "It went to another shop." : null, tone: "neutral" };
    case "cancelled":
      return { title: "The client cancelled.", line: "Nothing was charged.", tone: "neutral" };
    default:
      return null;
  }
}

/** The chat's opening line: "[Shop] wants to discuss the price". */
export function discussionOpeningLine(shopName: string | null | undefined): string {
  const name = shopName?.trim() || "your shop";
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} wants to discuss the price`;
}
