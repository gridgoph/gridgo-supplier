/*
  Extras agreed in chat, on a new Express job (gridgo-supplier#306, report
  2F969819 screen 2.0.3; gridgo-api `docs/ORDER_CLIENT_SHOP_CHAT_API.md`,
  "Agreed shop extras"). The only place `expressOrder.shopExtras` is read.

  Before it accepts, the shop may add what the client asked for in chat —
  stapling, binding, lamination — at a price it names. GRIDGO adds them to the
  client's total before the client pays, marked "added by shop". Three rules:

  - **Only what was agreed in chat.** Every extra points at the client's own
    message in this order's conversation; GRIDGO refuses one that does not.
  - **One list, replaced whole.** Each edit sends every extra that stays, with
    the version it last read, so two phones on one shop cannot both add.
  - **Accepting commits it.** Until then it is a proposal; after, the normal
    change flow applies and this list is read only.
*/

import type { ClientChatMessage } from "@/lib/clientChat";
import { isAcceptFirstExpress, isFixedPriceExpress } from "@/lib/expressOrder";

export type ShopExtra = {
  label: string;
  quantity: number;
  unitPriceMinor: number;
  amountMinor: number;
};

export type ShopExtras = {
  version: number;
  /** Committed by the shop's acceptance; nothing changes after that. */
  applied: boolean;
  printingMinor: number | null;
  extrasMinor: number;
  items: ShopExtra[];
};

/** What the shop sends for one extra. */
export type ShopExtraInput = {
  label: string;
  quantity: number;
  unitPriceMinor: number;
  agreedMessageId: string;
};

/** The quick picks on the add-extra panel; the shop can still type its own. */
export const EXTRA_PRESETS = ["Staple by set", "Binding", "Lamination", "Colour cover"] as const;

export const EXTRA_LABEL_MAX = 80;
export const EXTRA_QUANTITY_MAX = 10_000;
export const EXTRAS_MAX = 20;

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** The job's extras, or null when it has none yet. */
export function shopExtrasOf(order: { expressOrder?: unknown } | null | undefined): ShopExtras | null {
  if (isFixedPriceExpress(order)) return null;
  const express = order?.expressOrder;
  if (!express || typeof express !== "object") return null;
  const raw = (express as Record<string, unknown>).shopExtras;
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const items = Array.isArray(row.items)
    ? row.items
        .map((item): ShopExtra | null => {
          if (!item || typeof item !== "object") return null;
          const it = item as Record<string, unknown>;
          const quantity = num(it.quantity);
          const unit = num(it.unitPriceMinor);
          if (typeof it.label !== "string" || !it.label.trim() || !quantity || unit == null) return null;
          return { label: it.label.trim(), quantity, unitPriceMinor: unit, amountMinor: num(it.amountMinor) ?? quantity * unit };
        })
        .filter((item) => item !== null)
    : [];
  return {
    version: num(row.version) ?? 0,
    applied: row.applied === true,
    printingMinor: num(row.printingMinor),
    extrasMinor: num(row.extrasMinor) ?? items.reduce((sum, item) => sum + item.amountMinor, 0),
    items,
  };
}

/** The shop may still add or remove extras: an accept-first job it has not answered yet. */
export function canEditExtras(
  order: { orderType?: string | null; expressOrder?: unknown; state?: string; shopAcceptance?: { status?: string } | null } | null,
): boolean {
  if (!order || isFixedPriceExpress(order) || !isAcceptFirstExpress(order as Parameters<typeof isAcceptFirstExpress>[0])) return false;
  if (order.state !== "supplier_assigned" || order.shopAcceptance?.status !== "pending") return false;
  return !shopExtrasOf(order)?.applied;
}

/** What the shop gets if it accepts: the printing plus every extra. */
export function acceptTotalMinor(printingMinor: number | null, extras: ShopExtras | null): number | null {
  if (printingMinor == null) return null;
  return printingMinor + (extras?.extrasMinor ?? 0);
}

/** "3 sets × ₱1": how one extra was counted, in the shop's words. */
export function extraCountLine(extra: Pick<ShopExtra, "quantity">, unitPrice: string): string {
  return `${extra.quantity} × ${unitPrice}`;
}

/**
 * The client messages a shop can point at as the agreement: their own text,
 * newest first. GRIDGO refuses a message that was only a hidden number.
 */
export function agreementCandidates(messages: ClientChatMessage[]): ClientChatMessage[] {
  return messages
    .filter((row) => row.senderLabel === "Client" && row.body.trim() && !/\[(number|contact) hidden\]/.test(row.body))
    .reverse();
}

/**
 * The list to send after adding or removing one extra. GRIDGO does not send an
 * extra's evidence back, so an extra this phone did not add points at the
 * message the shop chose for this edit — the shop is attesting again that the
 * client agreed in that conversation.
 */
export function nextExtras(
  current: ShopExtra[],
  change: { add: Omit<ShopExtraInput, "agreedMessageId"> } | { removeAt: number },
  agreedMessageId: string,
  known: Record<string, string> = {},
): ShopExtraInput[] {
  const kept = "removeAt" in change ? current.filter((_, index) => index !== change.removeAt) : current;
  const inputs = kept.map((item) => ({
    label: item.label,
    quantity: item.quantity,
    unitPriceMinor: item.unitPriceMinor,
    agreedMessageId: known[extraKey(item)] ?? agreedMessageId,
  }));
  if ("add" in change) inputs.push({ ...change.add, agreedMessageId });
  return inputs;
}

/** One extra's identity on this phone, for remembering which message agreed it. */
export function extraKey(item: Pick<ShopExtra, "label" | "quantity" | "unitPriceMinor">): string {
  return `${item.label}|${item.quantity}|${item.unitPriceMinor}`;
}

/** Under the extras, every time. */
export const EXTRAS_NOTE = "The client sees the new total before paying. Only add what you agreed in chat.";
