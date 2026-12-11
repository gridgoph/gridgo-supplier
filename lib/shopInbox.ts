/*
  The shop's shared Express inbox (gridgo-supplier#306, report 2F969819
  screen S5; gridgo-api `docs/ORDER_CLIENT_SHOP_CHAT_API.md`, "Express order
  chat and shared shop inbox"). The only place `GET /me/shop-chats` is read.

  Three rules the Messages tab is built on:

  - **One inbox for the whole shop.** Owner, managers and staff all see every
    Express chat. "Mine" is the chats this person accepted, never the ones they
    last replied to; that is GRIDGO's filter, not this phone's.
  - **"No reply yet" is GRIDGO's.** A client message with no later human shop
    reply; reading it, or a system line, does not answer it. The phone only
    says how long it has waited.
  - **First names only.** GRIDGO sends the client's and each teammate's first
    name and nothing more; nothing here guesses a surname.
*/

import { parseClientChatMessage, type ClientChatMessage } from "@/lib/clientChat";
import { orderReference } from "@/lib/orderReference";

export type ShopInboxFilter = "all" | "needs_reply" | "mine";

export const SHOP_INBOX_FILTERS: { value: ShopInboxFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "needs_reply", label: "Needs reply" },
  { value: "mine", label: "Mine" },
];

export type ShopInboxThread = {
  orderId: string;
  orderNumber: string;
  /** The order's raw state; words come from `chatStatusLabel`. */
  status: string;
  clientFirstName: string;
  open: boolean;
  updatedAt: string | null;
  /** Client messages this person has not read. */
  unread: number;
  needsReply: boolean;
  unansweredSince: string | null;
  /** Who accepted the order and owns the chat. Null until someone accepts. */
  owner: { firstName: string; mine: boolean } | null;
  /** Teammates other than the owner who replied. */
  followedUpBy: string[];
  lastMessage: ClientChatMessage | null;
};

export type ShopInbox = {
  threads: ShopInboxThread[];
  /** Every unread client message across the shop's chats, for this person. */
  unreadCount: number;
  nextOffset: number | null;
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function date(value: unknown): string | null {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
}

function parseThread(raw: unknown): ShopInboxThread | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const orderId = text(row.orderId);
  if (!orderId) return null;
  const owner = row.owner && typeof row.owner === "object" ? (row.owner as Record<string, unknown>) : null;
  const chat = row.chat && typeof row.chat === "object" ? (row.chat as Record<string, unknown>) : null;
  return {
    orderId,
    orderNumber: text(row.orderNumber) ?? orderId,
    status: text(row.status) ?? "",
    clientFirstName: text(row.clientFirstName) ?? "Client",
    open: chat?.status === "open",
    updatedAt: date(row.updatedAt),
    unread: count(row.unread),
    needsReply: row.needsReply === true,
    unansweredSince: date(row.unansweredSince),
    owner: owner && text(owner.firstName) ? { firstName: text(owner.firstName)!, mine: owner.mine === true } : null,
    followedUpBy: Array.isArray(row.followedUpBy)
      ? row.followedUpBy
          .map((person) => (person && typeof person === "object" ? text((person as Record<string, unknown>).firstName) : null))
          .filter((name): name is string => name !== null)
      : [],
    lastMessage: parseClientChatMessage(row.lastMessage),
  };
}

/** `GET /me/shop-chats`, defensively. */
export function parseShopInbox(raw: unknown): ShopInbox {
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    threads: Array.isArray(body.threads) ? body.threads.map(parseThread).filter((row) => row !== null) : [],
    unreadCount: count(body.unreadCount),
    nextOffset: typeof body.nextOffset === "number" && body.nextOffset > 0 ? body.nextOffset : null,
  };
}

/** "EX-1042": GRIDGO's order number when it has one, else the short reference. */
export function threadReference(thread: Pick<ShopInboxThread, "orderId" | "orderNumber">): string {
  return thread.orderNumber !== thread.orderId ? thread.orderNumber : (orderReference(thread.orderId) ?? thread.orderNumber);
}

/** The status word on a chat row and in the thread's header chip. */
export function chatStatusLabel(state: string): string {
  switch (state) {
    case "supplier_assigned":
      return "New";
    case "awaiting_checkout":
    case "awaiting_initial_payment":
      return "Waiting for payment";
    case "initial_payment_review":
      return "Checking payment";
    case "awaiting_downpayment":
    case "downpayment_review":
    case "payment_authorized":
      return "Accepted";
    case "production":
    case "supplier_self_qc":
      return "Printing";
    case "ready_for_dispatch":
    case "awaiting_collection":
      return "Ready";
    case "rider_assigned":
    case "picked_up":
    case "out_for_delivery":
      return "On the way";
    case "delivered":
    case "issue_window_open":
    case "completed":
    case "payout_released":
      return "Picked up";
    case "cancelled":
      return "Cancelled";
    default:
      return "Open";
  }
}

/** A minute count that reads like a person said it: "now", "1 min", "2 h". */
export function waitedFor(since: string, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(since)) / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day" : `${days} days`;
}

/** "No reply yet · 1 min", while a client message waits. */
export function unansweredLine(thread: Pick<ShopInboxThread, "needsReply" | "unansweredSince">, now: Date = new Date()): string | null {
  if (!thread.needsReply) return null;
  return thread.unansweredSince ? `No reply yet · ${waitedFor(thread.unansweredSince, now)}` : "No reply yet";
}

/** "Joan accepted · Antonette followed up". Null when nobody on the team has touched it. */
export function handledLine(thread: Pick<ShopInboxThread, "owner" | "followedUpBy">): string | null {
  const parts: string[] = [];
  if (thread.owner) parts.push(`${thread.owner.firstName} accepted`);
  const others = thread.followedUpBy.filter((name) => name !== thread.owner?.firstName);
  if (others.length) parts.push(`${joinNames(others)} followed up`);
  return parts.length ? parts.join(" · ") : null;
}

/** The people in the handled line, owner first, for the little stacked letters. */
export function handlers(thread: Pick<ShopInboxThread, "owner" | "followedUpBy">): string[] {
  const names = [thread.owner?.firstName, ...thread.followedUpBy].filter((name): name is string => Boolean(name));
  return [...new Set(names)];
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The last line of a row. A teammate's message leads with their first name
 * ("Antonette: Ready na po"); the client's stands alone, as it does in a
 * phone's own messages. A system line or a withheld file says so plainly.
 */
export function lastMessageLine(message: ClientChatMessage | null): { sender: string | null; text: string } | null {
  if (!message) return null;
  const sender = message.senderLabel === "Print shop" && message.senderFirstName && !message.systemEvent
    ? message.senderFirstName
    : message.senderLabel === "GRIDGO" ? "GRIDGO" : null;
  const body = message.body.replace(/\[(number|contact) hidden\]/g, "number hidden").trim();
  const text = body || (message.attachments.length ? "Sent a file" : message.hiddenAttachments ? "number hidden" : "");
  return { sender, text };
}

/** "now", "2:56 PM" today, "Nov 28" before. Davao time. */
export function rowTime(at: string | null, now: Date = new Date()): string {
  if (!at) return "";
  const when = new Date(at);
  if (now.getTime() - when.getTime() < 60_000) return "now";
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });
  if (day(when) === day(now)) {
    return when.toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" });
  }
  return when.toLocaleDateString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric" });
}

/** The one letter in a person's circle. */
export function initialOf(name: string | null | undefined): string {
  const letter = name?.trim().charAt(0);
  return letter ? letter.toUpperCase() : "?";
}

/** A first name from whatever the session holds: "Joan Dela Cruz" → "Joan". */
export function firstNameOf(name: string | null | undefined): string | null {
  const word = name?.trim().split(/\s+/)[0];
  return word ? word : null;
}

/** The note under the inbox, every time. */
export const SHARED_INBOX_NOTE =
  "Every staff and the owner see every chat. Your name shows on your replies. Chats close 24 h after pickup.";

/** Where a chat row goes: the job's conversation. */
export function threadHref(thread: Pick<ShopInboxThread, "orderId" | "clientFirstName">): {
  pathname: "/job/[id]/client-messages";
  params: { id: string; client: string };
} {
  return { pathname: "/job/[id]/client-messages", params: { id: thread.orderId, client: thread.clientFirstName } };
}
