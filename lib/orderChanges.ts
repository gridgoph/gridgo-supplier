import type { Notification, Order, ProductionItem } from "@/lib/api";
import { isFulfilmentOver } from "@/lib/jobFinish";
import { formatPhp } from "@/lib/money";
import { orderProductionItems } from "@/lib/productionSpecs";
import { readColourQuote, type ColourQuote } from "@/lib/colourPricing";
import { shopPaidInCash } from "@/lib/payment";
import type { StatusIconName, StatusTone } from "@/components/StatusChip";

/**
 * Special instructions and change requests, as far as they are the shop's
 * business (gridgo-api `docs/ORDER_CHANGES_API.md`).
 *
 * A client may write up to 300 characters under each item. GRIDGO masks
 * contact details before it stores them, freezes them at checkout, and refuses
 * a shop's acceptance until the shop ticks that it read them
 * (`specialInstructionsRead: true`); the tick is recorded with the time, and a
 * replacement shop ticks again. A note never changes the price.
 *
 * When a note costs more, the shop asks for a change: what it will do
 * differently, the extra for its own shop, and why. Nothing changes until the
 * client approves, and a priced change waits for the client's payment and
 * GRIDGO's check of it — until then the job is made as ordered. One request
 * may be open at a time, and never beside an open deadline request.
 *
 * This is the only place that reads `specialInstructions*` and
 * `changeRequests`, and the only place a change request's status or an
 * `order_change_*` notice becomes words. GRIDGO's fee and the client's total
 * are withheld from this app; `extraPrincipalMinor` is the shop's own extra.
 */

/** GRIDGO's limits, so a refusal is said before anything is sent. */
export const PROPOSED_CHANGE_MAX = 300;
export const CHANGE_REASON_MAX = 2000;

export type ChangeStatus =
  | "pending"
  | "pending_payment"
  | "pending_confirmation"
  | "applied"
  | "declined"
  | "closed";

const STATUSES: readonly ChangeStatus[] = [
  "pending",
  "pending_payment",
  "pending_confirmation",
  "applied",
  "declined",
  "closed",
];

/** Still waiting on the client or on GRIDGO; while one is, no other may be asked. */
const OPEN = new Set<ChangeStatus>(["pending", "pending_payment", "pending_confirmation"]);

/** States a change may be asked in, before the job is first marked ready. */
const WINDOW_STATES = new Set([
  "supplier_assigned",
  "supplier_accepted",
  "payment_authorized",
  "production",
  "supplier_self_qc",
]);
const PAST_READY = new Set(["ready_for_dispatch", "rider_assigned", "picked_up", "delivered", "completed"]);

export type ChangePayout = {
  status: "pending" | "released" | "superseded";
  amountMinor: number;
  /**
   * The release's reference. `verification-offset:…` means no transfer was
   * sent: the extra went toward what the shop owed GRIDGO.
   */
  reference: string | null;
};

export type ChangeRequest = {
  id: string;
  lineItemId: string | null;
  status: ChangeStatus;
  version: number;
  reason: string;
  proposedSpec: string;
  proposedReadyBy: string | null;
  extraPrincipalMinor: number;
  /** The shop that asked; on a job that moved shops it may be the earlier one. */
  supplierId: string | null;
  createdAt: string;
  /** The client's note as it stood when the shop asked. */
  originalInstructions: string;
  payout: ChangePayout | null;
  /** The shop's corrected colour pages, when the change is a colour correction. */
  colourCorrection: ColourQuote | null;
};

export type ItemInstructions = {
  lineItemId: string;
  itemName: string;
  text: string;
  /** The latest change the client agreed to for this item, if any. */
  agreedChange: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function amount(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

/** One request, from an order projection or a `{changeRequest}` body. Null when unreadable. */
export function normalizeChangeRequest(value: unknown): ChangeRequest | null {
  const raw = isRecord(value) && isRecord(value.changeRequest) ? value.changeRequest : value;
  if (!isRecord(raw)) return null;
  const status = STATUSES.find((s) => s === raw.status);
  const id = text(raw.id);
  if (!status || !id) return null;
  const payout = isRecord(raw.payout) ? raw.payout : null;
  const payoutStatus = payout ? (["pending", "released", "superseded"] as const).find((s) => s === payout.status) : undefined;
  return {
    id,
    lineItemId: text(raw.lineItemId) || null,
    status,
    version: typeof raw.version === "number" ? raw.version : 1,
    reason: text(raw.reason),
    proposedSpec: text(raw.proposedSpec),
    proposedReadyBy: text(raw.proposedReadyBy) || null,
    extraPrincipalMinor: amount(raw.extraPrincipalMinor),
    supplierId: text(raw.supplierId) || null,
    createdAt: text(raw.createdAt),
    originalInstructions: text(raw.originalInstructions),
    payout:
      payout && payoutStatus
        ? { status: payoutStatus, amountMinor: amount(payout.amountMinor), reference: text(payout.reference) || null }
        : null,
    colourCorrection: readColourQuote(raw.colourCorrection),
  };
}

/** Every request on the job, oldest first, as GRIDGO keeps them. */
export function changeRequestsOf(order: Pick<Order, "changeRequests">): ChangeRequest[] {
  if (!Array.isArray(order.changeRequests)) return [];
  return order.changeRequests
    .map(normalizeChangeRequest)
    .filter((request): request is ChangeRequest => request !== null);
}

/** The request the job is about now: the open one, else the latest. */
export function currentChangeRequest(order: Pick<Order, "changeRequests">): ChangeRequest | null {
  const all = changeRequestsOf(order);
  return all.find((request) => OPEN.has(request.status)) ?? all.at(-1) ?? null;
}

export function isOpenChange(request: ChangeRequest): boolean {
  return OPEN.has(request.status);
}

type InstructionsOrder = Pick<
  Order,
  | "id"
  | "title"
  | "quantity"
  | "size"
  | "material"
  | "finish"
  | "productionItems"
  | "specialInstructions"
  | "specialInstructionLines"
>;

/** One item's own note and agreed change, as drawn under its specification. */
export function itemNote(item: Pick<ProductionItem, "specialInstructions" | "agreedChange">): {
  text: string;
  agreedChange: string | null;
} {
  return { text: text(item.specialInstructions), agreedChange: text(item.agreedChange?.proposedSpec) || null };
}

/**
 * Each item's note, in the docket's item order. A note GRIDGO sent only in
 * `specialInstructionLines` still counts, and an older order's single note
 * stands for the whole job.
 */
export function itemInstructions(order: InstructionsOrder): ItemInstructions[] {
  const items = orderProductionItems(order);
  const fromLines = new Map(
    (Array.isArray(order.specialInstructionLines) ? order.specialInstructionLines : [])
      .filter((line) => isRecord(line))
      .map((line) => [text(line.lineItemId), text(line.text)] as const),
  );
  const notes = items
    .map((item) => ({
      lineItemId: item.id,
      itemName: item.itemName,
      text: itemNote(item).text || fromLines.get(item.id) || "",
      agreedChange: itemNote(item).agreedChange,
    }))
    .filter((note) => note.text || note.agreedChange);
  const legacy = text(order.specialInstructions);
  if (!notes.length && legacy) {
    return [{ lineItemId: "", itemName: order.title, text: legacy, agreedChange: null }];
  }
  return notes;
}

/** True when the job carries any note the shop must read. */
export function hasSpecialInstructions(order: InstructionsOrder): boolean {
  return itemInstructions(order).some((note) => note.text);
}

/**
 * When this shop ticked that it read the notes, or null. A tick from another
 * shop — the one this job was taken from — is not this shop's.
 */
export function instructionsReadAt(
  order: Pick<Order, "supplierId" | "state" | "specialInstructionsAcknowledgement">,
): string | null {
  const ack = order.specialInstructionsAcknowledgement;
  if (!isRecord(ack) || order.state === "supplier_assigned") return null;
  if (ack.supplierId && order.supplierId && ack.supplierId !== order.supplierId) return null;
  return text(ack.at) || null;
}

/**
 * From the offer until the job is first marked ready: the stretch in which the
 * notes sit in front of the work and a change may still be asked for.
 */
export function changeWindowOpen(order: Pick<Order, "state" | "timeline">): boolean {
  if (!WINDOW_STATES.has(order.state)) return false;
  return !(order.timeline ?? []).some((entry) => PAST_READY.has(entry.state));
}

/** Whether "Request a change" belongs on this job right now. */
export function canRequestChange(
  order: Pick<
    Order,
    "state" | "timeline" | "changeRequests" | "rescheduleRequest" | "shopRecovery" | "refundHold" | "refundDisposition"
  >,
): boolean {
  if (!changeWindowOpen(order)) return false;
  if (changeRequestsOf(order).some(isOpenChange)) return false;
  if (order.rescheduleRequest?.status === "pending") return false;
  if (order.shopRecovery && order.shopRecovery.status !== "accepted") return false;
  return !order.refundHold && !order.refundDisposition;
}

/** True while a change request is waiting, which keeps a deadline request off the job. */
export function hasOpenChange(order: Pick<Order, "changeRequests">): boolean {
  return changeRequestsOf(order).some(isOpenChange);
}

// ---------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------

export function proposedChangeError(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Say what you will do differently.";
  if ([...trimmed].length > PROPOSED_CHANGE_MAX) return `Keep the change under ${PROPOSED_CHANGE_MAX} characters.`;
  return null;
}

export function changeReasonError(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Tell the client why the job needs this change.";
  if ([...trimmed].length > CHANGE_REASON_MAX) return "Keep the reason under 2,000 characters.";
  return null;
}

// ---------------------------------------------------------------------------
// Where a request stands
// ---------------------------------------------------------------------------

export type ChangeNotice = {
  chip: { label: string; tone: StatusTone; icon: StatusIconName };
  title: string;
  body: string | null;
  /** What the extra means for the shop's money, when there is one. */
  money: string | null;
};

/** Why an applied extra is not moving, as far as the shop's own read says. */
export type ExtraPause = "refund" | "report" | "cash_problem";

/**
 * What the job says about an extra's money. Built by `changeMoneyContext`
 * from the Owner's read; every field defaults to the plain active job.
 */
export type ChangeMoneyContext = {
  /** The card keeps its record after pickup, without instructions to make the job. */
  jobState?: string;
  /**
   * The shop takes this job's base in cash (`shopPaidInCash` in
   * `lib/payment.ts`). GRIDGO then pays an extra the client paid online alone,
   * separately, once that payment is confirmed: there is no payout part for it
   * to ride on (gridgo-api `docs/SHOP_MONEY_API.md`, "Extras the client paid
   * online"). The cash itself is never paid twice.
   */
  shopPaidInCash?: boolean;
  /** The job was cancelled. GRIDGO owes nothing for an unpaid extra on a cancelled cash job. */
  cancelled?: boolean;
  /** The shop doing the job now. An extra another shop agreed is owed to nobody automatically. */
  supplierId?: string | null;
  /** A refund request, a problem report or a cash problem holds the extra. */
  paused?: ExtraPause | null;
};

/**
 * The context for this job's extras, from fields GRIDGO sends the Owner:
 * `state`, `supplierId`, `refundHold`, `payoutHold` and `cash.status`
 * (`work_stopped` while a cash incident is open). Holds GRIDGO does not show
 * the shop — an open issue or a dispute — cannot be read here, which is why
 * the waiting line promises no date.
 */
export function changeMoneyContext(
  order: Pick<Order, "state"> &
    Partial<
      Pick<Order, "supplierId" | "refundHold" | "payoutHold" | "cash" | "payments" | "paymentMethod" | "clientPayment" | "expressOrder">
    >,
): ChangeMoneyContext {
  const cash = isRecord(order.cash) ? order.cash : null;
  return {
    jobState: order.state,
    shopPaidInCash: shopPaidInCash(order),
    cancelled: order.state === "cancelled",
    supplierId: order.supplierId ?? null,
    paused: order.refundHold ? "refund" : order.payoutHold ? "report" : cash?.status === "work_stopped" ? "cash_problem" : null,
  };
}

const PAUSE_REASON: Record<ExtraPause, string> = {
  refund: "a refund request on this job",
  report: "a problem report on this job",
  cash_problem: "a cash problem on this job",
};

const OFFSET = "verification-offset:";

function appliedExtraLine(request: ChangeRequest, extra: string, context: ChangeMoneyContext): string {
  const { shopPaidInCash = false, cancelled = false, supplierId = null, paused = null } = context;
  const payout = request.payout?.status;
  const finished = context.jobState && isFulfilmentOver(context.jobState);
  // Owed to nobody automatically (gridgo-api `src/cash-order-extras.js`): say so before any state.
  if (request.supplierId && supplierId && request.supplierId !== supplierId) {
    return `The shop that had this job before agreed this ${extra} extra. It is not added to your pay; Operations decides on it.`;
  }
  if (payout === "superseded") return `${extra} extra was replaced by the refund settlement.`;
  if (payout === "released") {
    if (!shopPaidInCash) return `${extra} extra was released with your last payout part.`;
    if (request.payout?.reference?.startsWith(OFFSET)) {
      return `Settled: your ${extra} extra went toward what you owed GRIDGO, so no transfer was sent for it.`;
    }
    // GRIDGO nets what the shop owes before it sends; the read carries no net figure.
    if (finished) return `GRIDGO paid your ${extra} extra. Money shows the transfer it was part of.`;
    return `Paid: GRIDGO paid your ${extra} extra separately from the cash. Money shows the transfer it was part of.`;
  }
  if (cancelled) {
    return shopPaidInCash
      ? `This job was cancelled, so GRIDGO does not pay this ${extra} extra.`
      : `This job was cancelled. Operations decides what happens to this ${extra} extra.`;
  }
  if (paused) return `Paused: nothing is paid for this ${extra} extra while GRIDGO reviews ${PAUSE_REASON[paused]}.`;
  if (shopPaidInCash) {
    // The client paid online. Job completion alone cannot confirm a transfer to the shop.
    if (finished) return `The client paid the ${extra} extra online.`;
    return `Waiting: GRIDGO confirmed the client's online payment and pays you the ${extra} extra separately from the cash.`;
  }
  return `${extra} extra for your shop, paid with your last payout part.`;
}

function extraLine(request: ChangeRequest, context: ChangeMoneyContext = {}): string | null {
  if (!request.extraPrincipalMinor) return null;
  const extra = formatPhp(request.extraPrincipalMinor);
  switch (request.status) {
    case "pending":
    case "pending_payment":
    case "pending_confirmation":
      return context.shopPaidInCash
        ? `${extra} extra for your shop if the client pays for the change online. GRIDGO then pays it to you separately from the cash.`
        : `${extra} extra for your shop if the client pays for the change.`;
    case "applied":
      return appliedExtraLine(request, extra, context);
    default:
      return `${extra} extra was not agreed. Nothing changes in what you are paid.`;
  }
}

/** The line under "What happens next" on the request form about when the extra is paid. */
export function extraPaidWhenLine({ shopPaidInCash = false }: ChangeMoneyContext = {}): string {
  return shopPaidInCash
    ? "On this cash job, the client pays the extra online and GRIDGO pays it to you separately from the cash."
    : "Your extra is paid with your last payout part.";
}

/** Where a request stands, in the shop's words. */
export function changeNotice(request: ChangeRequest, context: ChangeMoneyContext = {}): ChangeNotice {
  const copy = changeCopy(request);
  const state = context.jobState;
  const pastProduction =
    state && (isFulfilmentOver(state) || ["picked_up", "out_for_delivery", "awaiting_collection"].includes(state));
  return {
    ...copy,
    body: pastProduction ? null : copy.body,
    money: extraLine(request, context),
  };
}

function changeCopy(request: ChangeRequest): Omit<ChangeNotice, "money"> {
  switch (request.status) {
    case "pending":
      return {
        chip: { label: "Waiting for the client", tone: "info", icon: "clock" },
        title: "You asked for a change",
        body: "The client approves or declines it. Until they approve, make the job as ordered.",
      };
    case "pending_payment":
      return {
        chip: { label: "Approved, waiting for payment", tone: "info", icon: "banknote" },
        title: "The client approved the change",
        body: "They still have to pay for it. Keep making the job as ordered until GRIDGO confirms their payment.",
      };
    case "pending_confirmation":
      return {
        chip: { label: "Payment being checked", tone: "info", icon: "clock" },
        title: "The client paid for the change",
        body: "GRIDGO is checking the payment. Keep making the job as ordered until it is confirmed.",
      };
    case "applied":
      return {
        chip: { label: "Approved", tone: "success", icon: "circle-check" },
        title: "The change is agreed",
        body: "Make the job with this change. It is now part of what you agreed to make.",
      };
    case "declined":
      return {
        chip: { label: "Declined", tone: "warning", icon: "circle-x" },
        title: "The client declined the change",
        body: "Keep making the job as ordered. If you cannot, report a problem with this job.",
      };
    case "closed":
      return {
        chip: { label: "Closed", tone: "neutral", icon: "circle-x" },
        title: "This request closed without a change",
        body: "The job moved on before it was settled. Make it as ordered.",
      };
  }
}

/** One short word for a request in the job's history. */
export function changeStatusLabel(request: ChangeRequest): string {
  return changeNotice(request).chip.label;
}

// ---------------------------------------------------------------------------
// Notices
// ---------------------------------------------------------------------------

const ALERTS: Record<string, { title: string; body: string }> = {
  order_change_requested: {
    title: "Change request sent",
    body: "The client approves or declines it. Until they approve, make the job as ordered.",
  },
  order_change_accepted: {
    title: "Change approved, waiting for payment",
    body: "The client approved your change. Keep making the job as ordered until GRIDGO confirms their payment.",
  },
  order_change_payment_submitted: {
    title: "Payment for the change sent",
    body: "GRIDGO is checking the client's payment. Keep making the job as ordered until it is confirmed.",
  },
  order_change_payment_rejected: {
    title: "Payment for the change not confirmed",
    body: "GRIDGO could not confirm the client's payment yet. Keep making the job as ordered.",
  },
  order_change_applied: {
    title: "Change agreed",
    body: "Make the job with the change. Open the job to see it.",
  },
  order_change_declined: {
    title: "Change declined",
    body: "The client declined your change. Make the job as ordered.",
  },
  order_change_closed: {
    title: "Change request closed",
    body: "The job moved on before your change was settled. Make it as ordered.",
  },
};

/**
 * A change-request notice in the shop's words, or null when the alert is not
 * one. GRIDGO sends the same generic words to every party.
 */
export function presentChangeAlert(alert: Pick<Notification, "type">): { title: string; body: string } | null {
  const type = alert.type ?? "";
  if (!type.startsWith("order_change_")) return null;
  return (
    ALERTS[type] ?? {
      title: "Change request update",
      body: "Something changed on your change request. Open the job to see where it stands.",
    }
  );
}
