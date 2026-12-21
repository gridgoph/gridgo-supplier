import type { Order } from "@/lib/api";
import { ApiError, apiErrorCode } from "@/lib/apiErrors";
import { voucherCashBlocked } from "@/lib/voucherCashBlocked";

/**
 * Express document orders (gridgo-api `docs/EXPRESS_API.md`): a client sends
 * files to a nearby open shop, which has **five elapsed minutes** to answer.
 * A decline or no answer moves the order to the next nearest Express shop;
 * the shop that let it go simply loses it — nothing goes on its record.
 *
 * This is the only place `orderType`, `expressOrder` and the counter-code
 * refusals are read. The older `express: true` tag (`lib/express.ts`) is a
 * scheduling promise on an ordinary order and is a different thing.
 *
 * Production, finished-work evidence, GRIDGO's QA and the ready step are
 * today's; only acceptance and, for pickup, the hand-over differ: the shop
 * closes a pickup order by typing the client's six-digit counter code.
 */

export type ExpressPaper = "a4" | "short" | "long";
export type ExpressLayout = "fit_to_paper" | "actual_size_centered" | "actual_size_original_position";

/** One file as the shop prints it. Every field is read defensively. */
export type ExpressPrint = {
  fileId: string | null;
  /** Pages printed from this file per copy; null when GRIDGO sent no count. */
  pages: number | null;
  /** "1-3, 5", or null for every page. */
  range: string | null;
  totalPages: number | null;
  copies: number;
  paper: string;
  colour: "bw" | "colour" | "as_prepared" | null;
  autoOrientation?: boolean;
  sides: "one" | "two" | null;
  layout: string | null;
  paperStock: string | null;
  note: string;
  /**
   * Pages GRIDGO measured as Full colour (strong colour above the Light
   * threshold, gridgo-api `docs/EXPRESS_API.md`), counted once per page, not
   * per copy. Read from the Owner's `pagePricing.counts` or Staff's
   * `pageMix.counts`; null when GRIDGO sent no tiers or none is Full.
   */
  fullColourPages: number | null;
  /**
   * Whose prints these are on a group order (gridgo-api
   * `docs/GROUP_EXPRESS_API.md`): one bundle per person, labelled with the
   * name GRIDGO sends. Null on every ordinary order.
   */
  member: ExpressMember | null;
};

export type ExpressMember = { id: string; name: string };

/** A group order: one Express order the host paid for, packed per person. */
export type ExpressGroup = {
  /** People in the group, host included; null when GRIDGO sent no count. */
  memberCount: number | null;
  /** Who collects every bundle; null when GRIDGO sent no name. */
  hostName: string | null;
};

/** One person's prints on a group order, packed and labelled together. */
export type ExpressBundle = {
  member: ExpressMember;
  prints: ExpressPrint[];
  /** Printed pages in this bundle; null when a file has no count. */
  totalPages: number | null;
};

export type ExpressView = {
  status: string;
  /** When the five minutes run out; null once answered. */
  acceptBy: string | null;
  fulfillment: "pickup" | "delivery";
  prints: ExpressPrint[];
  /** Printed pages across every file and copy. */
  totalPages: number | null;
  /** The client collected it with the counter code. */
  pickedUp: boolean;
  /** Null unless the order is a group order. */
  group: ExpressGroup | null;
};

type Raw = Record<string, unknown>;
const obj = (value: unknown): Raw | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null;
const str = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const count = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;

/** An order placed through Express's document flow. */
export function isExpressDocumentOrder(order: Partial<Pick<Order, "orderType">> | null | undefined): boolean {
  return order?.orderType === "express";
}

function readPrint(raw: unknown): ExpressPrint | null {
  const row = obj(raw);
  if (!row) return null;
  const pages = obj(row.pages);
  const colour = row.colour === "bw" || row.colour === "colour" ? row.colour : null;
  const prepared = row.outputAlreadyApplied === true;
  const production = prepared ? obj(row.productionPrint) : null;
  const sides = row.sides === "one" || row.sides === "two" ? row.sides : null;
  return {
    fileId: str(row.fileId),
    pages: count(pages?.printed),
    range: prepared ? str(production?.pageRange) : str(pages?.range),
    totalPages: count(prepared ? pages?.printed : pages?.total),
    copies: count(row.copies) ?? 1,
    paper: str(row.paper) ?? "",
    colour: prepared ? "as_prepared" : colour,
    ...(prepared ? { autoOrientation: (production?.orientation ?? "auto") === "auto" } : {}),
    sides,
    layout: prepared ? str(production?.layout) ?? "actual_size_centered" : str(row.layout),
    paperStock: str(row.paperStock),
    note: typeof row.note === "string" ? row.note.trim() : "",
    fullColourPages: count(obj(obj(row.pagePricing ?? row.pageMix)?.counts)?.full),
    member: readMember(row),
  };
}

function readMember(row: Raw): ExpressMember | null {
  const id = str(row.groupMemberId);
  const name = typeof row.groupMemberName === "string" ? row.groupMemberName.trim() : "";
  return id && name ? { id, name } : null;
}

/** Whose bundle a production line goes in on a group order; null on every other line. */
export function itemMemberName(item: { groupMember?: unknown }): string | null {
  const member = obj(item.groupMember);
  const name = typeof member?.name === "string" ? member.name.trim() : "";
  return name || null;
}

/** The group tag's facts, or null for an ordinary order. */
export function expressGroup(order: Partial<Pick<Order, "groupOrder">> | null | undefined): ExpressGroup | null {
  const raw = obj(order?.groupOrder);
  if (!raw) return null;
  const host = typeof raw.hostName === "string" ? raw.hostName.trim() : "";
  return { memberCount: count(raw.memberCount), hostName: host || null };
}

/** "Group order, 4 people", or "Group order" when GRIDGO sent no count. */
export function groupTagLabel(group: ExpressGroup): string {
  const n = group.memberCount;
  return n == null ? "Group order" : `Group order, ${n} ${n === 1 ? "person" : "people"}`;
}

/**
 * The prints split into one bundle per person, in the order GRIDGO lists the
 * files. Null unless this is a group order and **every** file names its
 * person: a half-labelled list would let a shop pack someone's pages into the
 * wrong bundle, so it stays one plain list instead.
 */
export function expressBundles(view: ExpressView): ExpressBundle[] | null {
  if (!view.group || !view.prints.length || view.prints.some((print) => !print.member)) return null;
  const bundles = new Map<string, ExpressBundle>();
  for (const print of view.prints) {
    const member = print.member as ExpressMember;
    const bundle = bundles.get(member.id) ?? { member, prints: [], totalPages: 0 };
    bundle.prints.push(print);
    bundles.set(member.id, bundle);
  }
  return [...bundles.values()].map((bundle) => ({
    ...bundle,
    totalPages: bundle.prints.every((print) => print.pages != null)
      ? bundle.prints.reduce((sum, print) => sum + (print.pages ?? 0) * print.copies, 0)
      : null,
  }));
}

/** The Express side of an order, or null for every other order. */
export function expressView(
  order: Partial<Pick<Order, "orderType" | "expressOrder" | "fulfillmentMode" | "groupOrder">> | null | undefined,
): ExpressView | null {
  if (!order || !isExpressDocumentOrder(order)) return null;
  const raw = obj(order.expressOrder) ?? {};
  const prints = (Array.isArray(raw.printSettings) ? raw.printSettings : [])
    .map(readPrint)
    .filter((row): row is ExpressPrint => row != null);
  const known = prints.every((print) => print.pages != null);
  return {
    status: str(raw.status) ?? "sending",
    acceptBy: str(raw.acceptBy),
    fulfillment: order.fulfillmentMode === "delivery" ? "delivery" : "pickup",
    prints,
    totalPages: prints.length && known ? prints.reduce((sum, p) => sum + (p.pages ?? 0) * p.copies, 0) : null,
    pickedUp: raw.status === "picked_up",
    group: expressGroup(order),
  };
}

/** "2 files · 14 pages" under a person's name. */
export function bundleLine(bundle: ExpressBundle): string {
  const files = bundle.prints.length === 1 ? "1 file" : `${bundle.prints.length} files`;
  const pages =
    bundle.totalPages == null ? null : bundle.totalPages === 1 ? "1 page" : `${bundle.totalPages} pages`;
  return [files, pages].filter(Boolean).join(" · ");
}

/** The line under "Pack each person separately": who ends up with every bundle. */
export function bundleHint(view: ExpressView): string {
  const host = view.group?.hostName;
  const label = "Write each name on its bundle.";
  if (view.fulfillment === "delivery") {
    return host ? `${label} The rider takes them all to ${host}, the host.` : `${label} The rider takes them all to the host.`;
  }
  return host ? `${label} ${host}, the host, collects them all.` : `${label} The host collects them all.`;
}

const PAPER: Record<string, string> = { a4: "A4", short: "Short", long: "Long" };
const LAYOUT: Record<string, string> = {
  fit_to_paper: "Fit to page",
  actual_size_centered: "Actual size",
  actual_size_original_position: "Actual size, top-left",
};

export function printColourLabel(colour: ExpressPrint["colour"]): string | null {
  if (colour === "as_prepared") return "Colours as prepared";
  return colour === "bw" ? "B&W" : colour === "colour" ? "Colour" : null;
}

/** The chips under a file, in the order a printer sets them up. */
export function printChips(print: ExpressPrint): string[] {
  return [
    print.pages != null ? (print.pages === 1 ? "1 page" : `${print.pages} pages`) : null,
    `× ${print.copies}`,
    PAPER[print.paper] ?? (print.paper || null),
    printColourLabel(print.colour),
    print.sides === "two" ? "2-sided" : print.sides === "one" ? "1-sided" : null,
    print.layout ? (LAYOUT[print.layout] ?? null) : null,
    print.autoOrientation ? "Auto orientation" : null,
  ].filter((chip): chip is string => Boolean(chip));
}

/** "Pages 1-3, 5 of 8" when only part of the file prints. */
export function rangeLine(print: ExpressPrint): string | null {
  if (!print.range) return print.colour === "as_prepared" ? "All output pages" : null;
  const word = /^\d+$/.test(print.range.trim()) ? "Page" : "Pages";
  return print.totalPages ? `${word} ${print.range} of ${print.totalPages}` : `${word} ${print.range}`;
}

/**
 * Accept-first Express (gridgo-api `docs/EXPRESS_API.md`, "Accept-first
 * Express"): the shop has 60 seconds, the client pays only after it accepts,
 * and a decline or a missed minute carries no warning — it only lowers the
 * shop's accept rate. GRIDGO marks it `acceptFlow: 2`.
 */
export function isAcceptFirstExpress(order: Partial<Pick<Order, "orderType" | "expressOrder">> | null | undefined): boolean {
  if (!isExpressDocumentOrder(order)) return false;
  return obj(order?.expressOrder)?.acceptFlow === 2;
}

/** GRIDGO snapshots the mode at checkout. A missing mode keeps the original discussion rules. */
export function isFixedPriceExpress(order: { expressOrder?: unknown } | null | undefined): boolean {
  return obj(order?.expressOrder)?.priceMode === "fixed";
}

/** Reasons a shop gives in one tap. GRIDGO takes free text; these are only words. */
export const EXPRESS_DECLINE_REASONS = [
  "Printer is down",
  "Out of paper or ink",
  "Too many jobs right now",
  "Closing soon",
] as const;

/** The hand-over code: six digits, leading zeroes kept. */
export const COUNTER_CODE_LENGTH = 6;
export function counterCodeDigits(value: string): string {
  return value.replace(/\D/g, "").slice(0, COUNTER_CODE_LENGTH);
}

/** A pickup order ready at the counter, waiting for the client's code. */
export function awaitsCounterCode(
  order: Partial<Pick<Order, "orderType" | "expressOrder" | "fulfillmentMode" | "state">> | null | undefined,
): boolean {
  const view = expressView(order);
  // A voucher order that cannot be paid in cash is never handed over: no code or PIN to ask for.
  if (voucherCashBlocked(order)) return false;
  return Boolean(view && view.fulfillment === "pickup" && order?.state === "ready_for_dispatch" && !view.pickedUp);
}

export type CounterCodeOutcome =
  | { kind: "wrong" }
  | { kind: "locked"; until: Date | null }
  | { kind: "other"; error: unknown };

/** What a refused code means, so the screen never reads an error code. */
export function counterCodeOutcome(error: unknown, now: Date = new Date()): CounterCodeOutcome {
  const code = apiErrorCode(error);
  if (code === "express_pickup_code_mismatch") return { kind: "wrong" };
  if (code === "express_pickup_attempts_exceeded") {
    const body = error instanceof ApiError ? obj(error.body) : null;
    const at = Date.parse(str(body?.retryAfter) ?? "");
    return { kind: "locked", until: Number.isFinite(at) && at > now.getTime() ? new Date(at) : null };
  }
  return { kind: "other", error };
}

/* -------------------------------------------------------------------------- */
/* On my way and the pickup PIN (report 83C6494A)                              */

/**
 * Version 2 hand-over (gridgo-api `docs/EXPRESS_API.md`, "On my way and pickup
 * PIN"): the client taps I'm on my way, GRIDGO tells the shop, and only then
 * does the client's phone show a 6-digit PIN. The shop types it on the same
 * `POST /orders/:id/express/pickup` the counter code uses, with
 * `cashReceived: true` when cash changes hands at the counter.
 *
 * The shop never sees the PIN. It sees who is coming, how far, what to
 * collect, and whether GRIDGO has locked the PIN after too many wrong tries.
 * Orders placed before the client opted in keep the counter code.
 */
export type ClientOnTheWay = {
  /** "Mara L.", first name and last initial; null when GRIDGO sent none. */
  label: string | null;
  /** Straight-line walk estimate; null when GRIDGO could not place the client. */
  walkMinutes: number | null;
  at: string | null;
};

export type PinHandover = {
  onTheWay: ClientOnTheWay | null;
  /** The client has a PIN on their phone. False until they tap I'm on my way. */
  issued: boolean;
  /** Ten wrong tries: even the right PIN waits for Operations. */
  locked: boolean;
  /** Five wrong in a row: the next try waits until then. */
  retryAfter: string | null;
  /**
   * Cash to take at the counter, in minor units: 0 when the client already
   * paid, null before the client is on the way (GRIDGO sends it only then).
   */
  collectMinor: number | null;
};

/** The client collects this order with the on-my-way PIN, not the counter code. */
export function usesPickupPin(order: Partial<Pick<Order, "orderType" | "expressOrder">> | null | undefined): boolean {
  if (!isExpressDocumentOrder(order)) return false;
  return obj(order?.expressOrder)?.pickupHandover === "on_my_way_pin";
}

/** The PIN hand-over facts, or null for an order that uses the counter code. */
export function pinHandover(order: Partial<Pick<Order, "orderType" | "expressOrder">> | null | undefined): PinHandover | null {
  if (!usesPickupPin(order)) return null;
  // Checked before the stored facts: a copy read before GRIDGO dropped them still names a client and cash.
  if (voucherCashBlocked(order)) return { onTheWay: null, issued: false, locked: false, retryAfter: null, collectMinor: null };
  const raw = obj(order?.expressOrder) ?? {};
  const way = obj(raw.onMyWay);
  const label = typeof way?.clientLabel === "string" ? way.clientLabel.trim() : "";
  const walk = way?.walkMinutes;
  const collect = obj(raw.counterCollection)?.amountMinor;
  return {
    onTheWay: way
      ? {
          label: label || null,
          walkMinutes: typeof walk === "number" && Number.isFinite(walk) && walk >= 0 ? Math.max(1, Math.round(walk)) : null,
          at: str(way.at),
        }
      : null,
    issued: raw.pickupPinIssued === true,
    locked: raw.pickupPinLocked === true,
    retryAfter: str(raw.pickupPinRetryAfter),
    collectMinor: typeof collect === "number" && Number.isSafeInteger(collect) && collect >= 0 ? collect : null,
  };
}

/** A ready pickup whose client has tapped I'm on my way. */
export function clientOnTheWay(
  order: Partial<Pick<Order, "orderType" | "expressOrder" | "fulfillmentMode" | "state">> | null | undefined,
): boolean {
  return awaitsCounterCode(order) && Boolean(pinHandover(order)?.onTheWay);
}

/** "Mara L. is on the way", or a plain line when GRIDGO sent no name. */
export function onTheWayTitle(way: ClientOnTheWay): string {
  return way.label ? `${way.label} is on the way` : "The client is on the way";
}

/** The letter in the round badge beside the name. */
export function onTheWayInitial(way: ClientOnTheWay | null): string {
  return way?.label?.trim().charAt(0).toUpperCase() || "?";
}

/** "~6 min · 12 pages · A4 · B&W · collect ₱43.50 cash": the walk, the work, the cash. */
export function onTheWayLine(
  way: ClientOnTheWay,
  work: string | null,
  collect: string | null,
): string {
  return [way.walkMinutes != null ? `~${way.walkMinutes} min` : null, work, collect ? `collect ${collect} cash` : null]
    .filter(Boolean)
    .join(" · ");
}

/** The hand-over button: cash changes hands, or it does not. */
export function handOverLabel(collectMinor: number | null): string {
  return collectMinor != null && collectMinor > 0 ? "Hand over · cash received" : "Hand over";
}

/**
 * Whether the hand-over says the cash was taken. Only when GRIDGO names an
 * amount to collect; a hand-over that says so on a paid order would confirm
 * cash nobody took, and one that leaves it out of a cash order is refused.
 */
export function confirmsCash(handover: PinHandover | null): boolean {
  return (handover?.collectMinor ?? 0) > 0;
}

export type PinOutcome =
  | { kind: "wrong"; attemptsLeft: number | null }
  | { kind: "throttled"; until: Date | null }
  | { kind: "locked" }
  | { kind: "not_issued" }
  | { kind: "cash_required" }
  | { kind: "other"; error: unknown };

/** What a refused PIN means. A refusal hands nothing over. */
export function pinOutcome(error: unknown, now: Date = new Date()): PinOutcome {
  const code = apiErrorCode(error);
  const body = error instanceof ApiError ? obj(error.body) : null;
  if (code === "express_pickup_code_mismatch") {
    const left = body?.attemptsLeft;
    return { kind: "wrong", attemptsLeft: typeof left === "number" && Number.isSafeInteger(left) && left >= 0 ? left : null };
  }
  if (code === "express_pickup_attempts_exceeded") {
    const at = Date.parse(str(body?.retryAfter) ?? "");
    return { kind: "throttled", until: Number.isFinite(at) && at > now.getTime() ? new Date(at) : null };
  }
  if (code === "express_pickup_pin_locked") return { kind: "locked" };
  if (code === "express_pickup_pin_not_issued") return { kind: "not_issued" };
  if (code === "express_cash_confirmation_required") return { kind: "cash_required" };
  return { kind: "other", error };
}

/** The line under the boxes after a wrong PIN. */
export function wrongPinLine(attemptsLeft: number | null): string {
  const base = "Wrong PIN. Nothing was handed over.";
  if (attemptsLeft == null) return `${base} Check it with the client.`;
  if (attemptsLeft === 1) return `${base} 1 try left.`;
  return `${base} ${attemptsLeft} tries left.`;
}

type ReplacementOrder = Partial<Pick<Order, "orderType" | "expressOrder">>;

export function fileReplacement(order: ReplacementOrder) {
  const row = isExpressDocumentOrder(order) && obj(obj(order.expressOrder)?.fileReplacement);
  if (!row) return null;
  const pending = obj(row.pending);
  const latest = obj(row.latest);
  // gridgo-api#559: while the client tops up, work waits. Absent on an older GRIDGO.
  const hold = obj(row.workHold);
  const workHold = hold ? { deadlineAt: str(hold.deadlineAt) } : null;
  const refundRequired = latest?.refundRequired === true;
  return {
    locked: row.locked === true,
    /** A same-shop unpaid resend: its own history is empty, but the client did replace the file. */
    resend: obj(order.expressOrder)?.fileReplacementResend === true,
    workHold,
    answer: str(latest?.shopAnswer),
    refundRequired,
    pending: pending && str(pending.id) ? {
      id: String(pending.id),
      answerBy: str(pending.answerBy),
      oldCount: count(pending.oldUnitCount),
      newCount: count(pending.newUnitCount),
      unit: str(obj(pending.product)?.unit),
      print: readPrint(pending.printSettings),
    } : null,
    /** No printing, no ready, no production file: a review, a refusal or a top-up hold. */
    stopsWork: Boolean((pending && str(pending.id)) || refundRequired || workHold),
  };
}

/** The chip a job wears while a replacement stops its work: icon, label and tone, never colour alone. */
export function replacementStatus(replacement: ReturnType<typeof fileReplacement>) {
  if (!replacement?.stopsWork) return null;
  if (replacement.refundRequired) return { tone: "error", icon: "ban", label: "Do not print" } as const;
  if (replacement.pending) return { tone: "warning", icon: "square-pen", label: "Review new file" } as const;
  return { tone: "warning", icon: "circle-pause", label: "Waiting for client" } as const;
}

/** A re-sent unpaid offer leaves the client with Disagree choices or the shop map. */
export function unpaidReplacementOutcome(order: ReplacementOrder & { state?: string }) {
  if (order.state !== "supplier_assigned" || !isExpressDocumentOrder(order) || obj(order.expressOrder)?.fileReplacementResend !== true) return null;
  return "The client can choose another printer or cancel. They haven't paid for this offer.";
}

export type ExpressArtworkRead = { fileId: string; previewPath: string; downloadPath: string };

/** Only send shop credentials to the two routes for this order and this file. */
export function expressArtworkReads(order: Pick<Order, "id"> & ReplacementOrder): ExpressArtworkRead[] {
  const reads = isExpressDocumentOrder(order) && obj(order.expressOrder)?.artworkReads;
  if (!Array.isArray(reads)) return [];
  return reads.flatMap((entry: unknown) => {
    const raw = obj(entry);
    const fileId = str(raw?.fileId);
    if (!fileId) return [];
    const base = `/orders/${encodeURIComponent(order.id)}/express/artwork/${encodeURIComponent(fileId)}`;
    const previewPath = base + "/preview";
    const downloadPath = base + "/download";
    return raw?.previewPath === previewPath && raw.downloadPath === downloadPath
      ? [{ fileId, previewPath, downloadPath }] : [];
  });
}
