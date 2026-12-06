/*
  Ask price (gridgo-api `docs/EXPRESS_API.md`, "Ask price (B5D1C667,
  EFF9504F)"; gridgoph/gridgo-api#530). The only place the Ask price form,
  an Ask price job and `/me/express-settings` `askPrice` are read.

  A shop with no live Express rate for what a client wants still shows on
  the client's map as "Ask this shop". When a client asks, the shop has one
  minute to name its own prices. Saving makes the shop's Express listing, so
  the next client gets an instant price. Four rules the screen is built on:

  - **The form is GRIDGO's.** Groups, fields and units are drawn as sent, so
    a new product needs no new screen. Nothing here names a paper size.
  - **Whole pesos only**, more than zero — what GRIDGO accepts for Express
    rates. The earnings preview is each field's units times its rate; the
    committed figure is GRIDGO's own arithmetic.
  - **The Owner names prices.** Staff and Managers never see the shop's
    money; GRIDGO answers them `shop_owner_required`.
  - **GRIDGO owns the minute.** `acceptBy` is drawn, never computed.
*/

import type { Href } from "expo-router";

import { CATALOG_MONEY_MAX_MINOR } from "@/lib/catalogBounds";
import { expressSettingsHref, showExpressSwitch } from "@/lib/express";
import type { Listing } from "@/lib/listings";
import { formatPhpShort } from "@/lib/money";

export type AskPriceProduct = {
  code: string;
  name: string;
  /** "page" or "sheet": the word every rate on this group uses. */
  unit: string;
};

export type AskPriceField = {
  key: string;
  label: string;
  unit: string;
};

export type AskPriceGroup = {
  key: string;
  product: AskPriceProduct;
  paper: string | null;
  planType: string | null;
  ink: string | null;
  fields: AskPriceField[];
  /** Billed units for each field, copies included. */
  unitCounts: Record<string, number>;
  /** The shop's matching recorded rate, or null for an empty input. */
  valuesMinor: Record<string, number | null>;
};

export type AskPriceForm = {
  orderId: string;
  acceptBy: string | null;
  product: AskPriceProduct | null;
  priceGroups: AskPriceGroup[];
};

/** Field text as typed, by group key then field key. */
export type AskPriceDraft = Record<string, Record<string, string>>;

type Raw = Record<string, unknown>;
const obj = (value: unknown): Raw | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null;
const str = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const count = (value: unknown): number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0;
const rate = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;

function readProduct(raw: unknown): AskPriceProduct | null {
  const row = obj(raw);
  if (!row) return null;
  const code = str(row.code) ?? str(row.type) ?? "";
  return { code, name: str(row.name) ?? "", unit: str(row.unit) ?? "page" };
}

function readGroup(raw: unknown): AskPriceGroup | null {
  const row = obj(raw);
  const key = str(row?.key);
  if (!row || !key) return null;
  const product = readProduct(row.product) ?? { code: "", name: "", unit: "page" };
  const fields = (Array.isArray(row.fields) ? row.fields : [])
    .map((item): AskPriceField | null => {
      const field = obj(item);
      const fieldKey = str(field?.key);
      if (!field || !fieldKey) return null;
      return { key: fieldKey, label: str(field.label) ?? fieldKey, unit: str(field.unit) ?? product.unit };
    })
    .filter((field): field is AskPriceField => field != null);
  if (!fields.length) return null;
  const counts = obj(row.unitCounts) ?? {};
  const values = obj(row.valuesMinor) ?? {};
  return {
    key,
    product,
    paper: str(row.paper),
    planType: str(row.planType),
    ink: str(row.ink),
    fields,
    unitCounts: Object.fromEntries(fields.map((field) => [field.key, count(counts[field.key])])),
    valuesMinor: Object.fromEntries(fields.map((field) => [field.key, rate(values[field.key])])),
  };
}

/** `GET /orders/:id/express/ask-price` as GRIDGO sends it; null when unreadable. */
export function parseAskPriceForm(raw: unknown): AskPriceForm | null {
  const row = obj(raw);
  const orderId = str(row?.orderId);
  if (!row || !orderId) return null;
  const priceGroups = (Array.isArray(row.priceGroups) ? row.priceGroups : [])
    .map(readGroup)
    .filter((group): group is AskPriceGroup => group != null);
  if (!priceGroups.length) return null;
  return { orderId, acceptBy: str(row.acceptBy), product: readProduct(row.product), priceGroups };
}

/** True for every Ask price order, open or long settled. */
export function isAskPriceJob(job: { expressOrder?: unknown } | null | undefined): boolean {
  return obj(job?.expressOrder)?.askPrice === true;
}

/**
 * An Ask price job still waiting on the shop's prices: assigned, unanswered,
 * and the discussion GRIDGO opened for it is `awaiting_prices`.
 */
export function isAwaitingPrices(
  job: { state?: string; shopAcceptance?: { status?: string } | null; expressOrder?: unknown } | null | undefined,
): boolean {
  if (!job || !isAskPriceJob(job)) return false;
  if (job.state !== "supplier_assigned" || job.shopAcceptance?.status !== "pending") return false;
  const discussion = obj(obj(job.expressOrder)?.priceDiscussion);
  return !discussion || discussion.status === "awaiting_prices";
}

/** The group's heading: "Documents", or "Whiteprint · 20×30 · Black & white" for one Plans choice. */
export function groupTitle(group: AskPriceGroup): string {
  const parts = [group.product.name || "Prints", words(group.planType), size(group.paper), ink(group.ink)];
  return parts.filter(Boolean).join(" · ");
}

/** "12 pages" / "1 sheet". */
export function unitsLine(units: number, unit: string): string {
  return `${units} ${units === 1 ? unit : `${unit}s`}`;
}

/** Text to start a field with: the shop's recorded rate, in whole pesos. */
export function initialDraft(groups: AskPriceGroup[]): AskPriceDraft {
  return Object.fromEntries(
    groups.map((group) => [
      group.key,
      Object.fromEntries(
        group.fields.map((field) => {
          const value = group.valuesMinor[field.key];
          return [field.key, value != null ? String(value / 100) : ""];
        }),
      ),
    ]),
  );
}

export type RateParse = { minor: number | null; error: string | null };

/** A rate as typed: whole pesos above zero. An empty field is "not yet", not an error. The text itself is never changed. */
export function readRate(text: string): RateParse {
  const bare = text.trim().replace(/^₱\s*/, "");
  if (!bare) return { minor: null, error: null };
  // Commas only as thousands marks ("1,250"); "5,50" or "1,23,4" is never read as a number.
  if (bare.includes(",") && !/^-?\d{1,3}(,\d{3})+(\.\d*)?$/.test(bare)) return { minor: null, error: "Enter the price in pesos, like 5." };
  const trimmed = bare.replace(/,/g, "");
  if (/^-/.test(trimmed)) return { minor: null, error: "Enter a price above ₱0." };
  if (/^\d+\.\d*[1-9]\d*$/.test(trimmed)) return { minor: null, error: "Use whole pesos, like 5." };
  if (!/^\d+(\.0*)?$/.test(trimmed)) return { minor: null, error: "Enter the price in pesos, like 5." };
  const pesos = Number(trimmed.split(".")[0]);
  if (pesos <= 0) return { minor: null, error: "Enter a price above ₱0." };
  const minor = pesos * 100;
  if (!Number.isSafeInteger(minor) || minor > CATALOG_MONEY_MAX_MINOR) return { minor: null, error: "That price is too high." };
  return { minor, error: null };
}

/**
 * The shop's earnings so far: units × rate for every filled field. `complete`
 * says whether every field with units has a usable rate.
 */
export function earningsPreview(groups: AskPriceGroup[], draft: AskPriceDraft): { minor: number; complete: boolean } {
  let minor = 0;
  let complete = true;
  for (const group of groups) {
    for (const field of group.fields) {
      const parsed = readRate(draft[group.key]?.[field.key] ?? "");
      if (parsed.minor == null) {
        complete = false;
        continue;
      }
      minor += parsed.minor * (group.unitCounts[field.key] ?? 0);
    }
  }
  return { minor, complete };
}

/**
 * "₱20 × 12 pages = ₱240", or "12 pages in this job" until the field has a
 * rate. A field with no pages in this job still needs a rate (it goes on the
 * listing), and says so rather than "₱7 × 0 pages = ₱0".
 */
export function fieldLine(group: AskPriceGroup, field: AskPriceField, text: string): string | null {
  const units = group.unitCounts[field.key] ?? 0;
  if (!units) return NOT_IN_THIS_JOB;
  const parsed = readRate(text);
  if (parsed.minor == null) return `${unitsLine(units, field.unit)} in this job`;
  return `${formatPhpShort(parsed.minor)} × ${unitsLine(units, field.unit)} = ${formatPhpShort(parsed.minor * units)}`;
}

export const NOT_IN_THIS_JOB = "Not in this job · for your listing";

/** Fields with units in this job first, so the ones that earn on this job lead. */
export function fieldsInOrder(group: AskPriceGroup): AskPriceField[] {
  const inJob = (field: AskPriceField) => ((group.unitCounts[field.key] ?? 0) > 0 ? 0 : 1);
  return [...group.fields].sort((a, b) => inJob(a) - inJob(b));
}

/** "B&W · ₱2 per page": what was sent, for the Prices sent recap. */
export function sentRates(groups: AskPriceGroup[], prices: Record<string, Record<string, number>>): string[] {
  const several = groups.length > 1;
  return groups.flatMap((group) =>
    group.fields.flatMap((field) => {
      const minor = prices[group.key]?.[field.key];
      if (minor == null) return [];
      const label = several ? `${groupTitle(group)}, ${field.label}` : field.label;
      return [`${label} · ${formatPhpShort(minor)} per ${field.unit}`];
    }),
  );
}

/** The job card's payment line on an Ask price job: nothing is paid until the client agrees a price. */
export const ASK_PRICE_UNPAID_LINE = "Client pays after agreeing your price";

/** The save body's `pricesMinor`, or null while any field is empty or wrong. GRIDGO accepts exactly the fields it sent. */
export function pricesMinorOf(groups: AskPriceGroup[], draft: AskPriceDraft): Record<string, Record<string, number>> | null {
  const result: Record<string, Record<string, number>> = {};
  for (const group of groups) {
    const row: Record<string, number> = {};
    for (const field of group.fields) {
      const parsed = readRate(draft[group.key]?.[field.key] ?? "");
      if (parsed.minor == null) return null;
      row[field.key] = parsed.minor;
    }
    result[group.key] = row;
  }
  return result;
}

export type AskPriceSaved = {
  /** "live": the price card is in the client's chat. "pending_review": Operations checks the listing first. */
  listingStatus: "live" | "pending_review" | null;
};

export function parseAskPriceSaved(raw: unknown): AskPriceSaved {
  const status = obj(raw)?.listingStatus;
  return { listingStatus: status === "live" || status === "pending_review" ? status : null };
}

/** What the screen says once the prices are saved. Calm, and never a promise the job is the shop's yet. */
export function savedOutcome(saved: AskPriceSaved): { title: string; line: string } {
  if (saved.listingStatus === "live") {
    return {
      title: "Prices sent",
      line: "The client has 5 minutes to agree. Your prices are now on your Express listing.",
    };
  }
  return {
    title: "Prices saved",
    line: "GRIDGO checks your new listing first, so this client will choose another shop. Next time, clients get your price right away.",
  };
}

/** GRIDGO's notice when the minute passed or the Owner tapped Not now. */
export const ASK_PRICE_MISSED_TYPE = "express_ask_price_missed";

export const ASK_PRICE_NOT_NOW = {
  setup: true,
  title: "Not this time",
  line: "The client will choose another shop. Set your prices so clients can order from you.",
};

export const ASK_PRICE_TIMED_OUT = {
  setup: true,
  title: "Time's up",
  line: "The client will choose another shop. Set your prices so clients can order from you.",
};

export const ASK_PRICE_CLOSED = {
  setup: true,
  title: "No longer open",
  line: "This request is closed. The client will choose another shop.",
};

export type AskPriceStanding = { title: string; line: string; chat?: boolean; setup?: boolean };

/**
 * What GRIDGO's latest read of the job says, while the form is up: prices
 * already sent (from this phone or another of the Owner's), or the request
 * closed some other way. Null while it is still waiting on prices.
 */
export function askPriceStanding(
  live: { state?: string; shopAcceptance?: { status?: string } | null; expressOrder?: unknown } | null | undefined,
  gone: boolean,
): AskPriceStanding | null {
  if (gone) return ASK_PRICE_CLOSED;
  if (!live) return null;
  const status = obj(obj(live.expressOrder)?.priceDiscussion)?.status;
  if (status === "price_sent" || status === "agreed") return { ...savedOutcome({ listingStatus: "live" }), chat: true };
  if (isAwaitingPrices(live)) return null;
  return ASK_PRICE_CLOSED;
}

/** GRIDGO's rollout switch (`GET /settings` `expressAskPriceVisible`, default off). Off: nothing about Ask price is drawn. */
export function askPriceSwitchedOn(settings: unknown): boolean {
  return obj(settings)?.expressAskPriceVisible === true;
}

/** The Home banner (`GET /me/express-settings`): Owners only, while GRIDGO says Documents has no live price. */
export function noPricesYet(raw: unknown): boolean {
  return obj(obj(raw)?.askPrice)?.noPricesYet === true;
}

/** The one Ask price product this app can take the Owner to set up: Documents (A4, Short, Long). */
export const DOCUMENTS_PRODUCT = "documents";

/**
 * Where "Set prices" leads for Documents: the listing whose editor has the
 * Express switch, at its Express settings; with none, the add flow on
 * Documents, which then continues into Express. Home and the form share it.
 */
export function documentsSetupHref(listings: Pick<Listing, "id" | "express" | "subcategoryCode" | "pricingUnit">[]): Href {
  const listing = listings.find(showExpressSwitch);
  if (listing) return expressSettingsHref(listing.id);
  return { pathname: "/shop/add", params: { express: DOCUMENTS_PRODUCT } } as unknown as Href;
}

export const NO_PRICES_BANNER = {
  eyebrow: "EXPRESS PRICES",
  title: "Set your Documents prices",
  body: "Add your price per page so clients can order prints from you right away.",
  action: "Set prices",
};

function words(code: string | null): string | null {
  if (!code) return null;
  const text = code.replace(/_/g, " ").trim();
  return text ? text[0].toUpperCase() + text.slice(1) : null;
}

function size(code: string | null): string | null {
  if (!code) return null;
  if (/^\d+x\d+$/i.test(code)) return code.replace(/x/i, "×");
  return code.length <= 3 ? code.toUpperCase() : words(code);
}

function ink(code: string | null): string | null {
  if (!code) return null;
  if (code === "bw") return "Black & white";
  if (code === "colour" || code === "color") return "Colour";
  return words(code);
}
