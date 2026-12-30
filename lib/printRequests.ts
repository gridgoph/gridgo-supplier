import type { Settings } from "@/lib/api";
import { formatDueFull } from "@/lib/dates";
import { parseMoney } from "@/lib/money";
import { serverClockKnown } from "@/lib/serverClock";

export function orderFlowOn(settings?: Pick<Settings, "newOrderFlow"> | null) {
  return settings?.newOrderFlow?.enabled === true;
}

export type RequestSummary = {
  id: string;
  version: number;
  summary: string;
  date: string;
  expiresAt: string;
  status?: Deal["status"];
  actionBy?: "client" | "supplier" | null;
  acceptStartsAt?: string;
};

// The one-order list supplies the next actor. The older list needs a separate check.
export function needsShopReply(item: RequestSummary, now: Date) {
  return item.actionBy === "supplier" && (item.status === "waiting" || item.status === "discussing") &&
    (!item.acceptStartsAt || Date.parse(item.acceptStartsAt) <= now.getTime()) &&
    Date.parse(item.expiresAt) > now.getTime();
}

export type RequestEvent =
  | {
      id: string;
      kind: "message";
      mine: boolean;
      text: string;
      sentAt: string;
      counterMinor?: number;
      date?: string;
      shopPayMinor?: number | null;
      readyAt?: string | null;
    }
  | {
      id: string;
      kind: "price" | "schedule";
      status: "open" | "superseded" | "accepted";
      totalMinor: number;
      shopPayMinor?: number | null;
      readyAt: string;
      note?: string | null;
    };

export type Deal = {
  supplierId?: string;
  id: string;
  version: number;
  status: "cancelled" | "ordered" | "waiting" | "discussing" | "agreed" | "declined" | "expired";
  priceMode: "fixed" | "negotiable";
  fileChecked: boolean;
  expiresAt: string;
  readyAt: string | null;
  agreedMinor: number | null;
  shopPayMinor?: number | null;
  currentCounterId?: string | null;
  events: RequestEvent[];
  orderId?: string;
};

/** Match the setup check for requests whose list omits the next actor. */
export function dealNeedsShopReply(deal: Deal, now: Date) {
  return !deal.orderId && (deal.status === "waiting" || deal.status === "discussing") &&
    !requestExpired(deal.expiresAt, now) &&
    !deal.events.some(event => event.kind !== "message" && event.status === "open");
}

export type PrintJob = {
  service: {
    name: string;
    quantityUnit: string;
    controls: { key: string; label: string; optional?: boolean; options: { id: string; label: string }[] }[];
    rates: { unit: string }[];
  };
  specs: Record<string, string>;
  quantity: number;
  files: { file: { fileId: string; originalFilename: string; detected?: { pageCount?: number }; downloadUrl?: string } }[];
  links: unknown[];
};

export type PrintRequest = {
  deal: Deal;
  request: { job: PrintJob; date: string; fulfillmentMode: "pickup" | "delivery" };
};

export type ShopReply =
  | { action: "check" | "decline" }
  | { action: "accept"; fileChecked: true }
  | { action: "accept_counter"; counterId: string }
  | { action: "message"; text: string }
  | { action: "offer"; readyAt: string; unitMinor?: number; note?: string }
  | { action: "schedule"; readyAt: string; note?: string };

// A message can follow a counter without replacing it. Only GRIDGO knows
// which counter is current and how much of the client's ceiling pays the shop.
export function currentCounter(deal: Deal) {
  if (!deal.currentCounterId || deal.status !== "discussing" || deal.priceMode !== "negotiable") return null;
  const event = deal.events.find((item) => item.id === deal.currentCounterId);
  return event?.kind === "message" && !event.mine && event.counterMinor != null ? event : null;
}

// Without a priced counter ID, an older server or an unfillable request can
// still show the client's proposal. It can only be answered with a new offer.
export function unpricedCounter(deal: Deal) {
  if (deal.currentCounterId || deal.status !== "discussing" || deal.priceMode !== "negotiable") return null;
  for (let i = deal.events.length - 1; i >= 0; i--) {
    const event = deal.events[i];
    if (event.kind !== "message") break;
    if (event.counterMinor != null) return !event.mine && event.shopPayMinor == null ? event : null;
  }
  return null;
}

export function hasShopPay(amount: unknown): amount is number {
  return typeof amount === "number" && Number.isSafeInteger(amount) && amount >= 0;
}

export function requestDay(date: string) {
  return new Date(date + "T00:00:00+08:00").toLocaleDateString("en-PH", {
    timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric",
  });
}

export function expiryLabel(expiresAt: string, now: Date) {
  const seconds = Math.ceil((Date.parse(expiresAt) - now.getTime()) / 1000);
  if (seconds > 0 && seconds <= 300) {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} left`;
  }
  return `Expires ${formatDueFull(expiresAt)}`;
}

export function requestExpired(expiresAt: string, now: Date) {
  return serverClockKnown() && Date.parse(expiresAt) <= now.getTime();
}

export function requestState(deal: Deal, now: Date) {
  // Checkout projects as agreed with an orderId. An agreement alone is never a paid job.
  if (deal.orderId || deal.status === "ordered") return "ordered";
  if (deal.status === "declined" || deal.status === "cancelled") return "closed";
  if (deal.status === "expired" || requestExpired(deal.expiresAt, now)) return "expired";
  if (deal.status === "agreed") return "agreed";
  if (deal.status !== "waiting" && deal.status !== "discussing") return "closed";
  if (deal.priceMode === "fixed") return "express";
  return deal.priceMode === "negotiable" ? "regular" : "closed";
}

// The rates are anonymous client minima, never the shop's cost. Only a
// common unit can be named without guessing which listing GRIDGO matched.
export function priceUnit(job: PrintJob) {
  const units = job.service.rates;
  return units?.length === 1 ? units[0].unit : "per listed unit";
}

export function offerPrice(price: string) {
  const amount = parseMoney(price);
  if (amount.ok && amount.minor === 0) {
    return { ok: false, error: "Enter a positive price or leave it blank for your listed price." } as const;
  }
  return amount;
}

export function offerReply(
  mode: "offer" | "schedule", price: string, ready: Date | null, note: string, now: Date,
): { reply: ShopReply; error?: never } | { error: string; reply?: never } {
  if (!ready || !(ready.getTime() > now.getTime())) return { error: "Choose a ready time in the future." };
  const when = { readyAt: ready.toISOString(), ...(note.trim() ? { note: note.trim() } : {}) };
  if (mode === "schedule") return { reply: { action: "schedule", ...when } };
  const amount = offerPrice(price);
  if (!amount.ok) return { error: amount.error };
  return { reply: { action: "offer", ...when, ...(amount.minor === null ? {} : { unitMinor: amount.minor }) } };
}
