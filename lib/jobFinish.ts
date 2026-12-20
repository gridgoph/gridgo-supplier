import type { Order } from "@/lib/api";
import { formatDueFull } from "@/lib/dates";
import { trackerOf } from "@/lib/tracker";

/**
 * When a job stopped being work, in the shop's words.
 *
 * GRIDGO's terminal order states are `completed`, `payout_released` and
 * `cancelled` (gridgo-api `TRANSITIONS`: nothing leaves them but an
 * Operations payout release, and the client-shop chat closes on exactly this
 * set). There is no `refunded` state: a refund settles on an order that ends
 * in one of these.
 *
 * GRIDGO stores no `completedAt`. The finished time is the one its own tracker
 * serves the shop (`src/order-tracker.js`): the Express pickup, the opening of
 * the client's check window, or the first delivered-or-later timeline entry.
 * The tracker's last step carries it; an older GRIDGO without a tracker is read
 * the same way from the order itself.
 */

export const TERMINAL_JOB_STATES = ["completed", "payout_released", "cancelled"] as const;

/** Finished for good: GRIDGO will not move it again on the shop's side. */
export function isTerminalJob(order: Pick<Order, "state">): boolean {
  return (TERMINAL_JOB_STATES as readonly string[]).includes(order.state);
}

type FinishShape = Pick<Order, "state" | "refundDisposition"> &
  Partial<Pick<Order, "timeline" | "issueWindowOpenedAt" | "fulfillmentMode" | "tracker" | "expressOrder">> & {
    cancelledAt?: string | null;
  };

export type JobFinish = {
  kind: "delivered" | "collected" | "finished" | "cancelled";
  /** ISO time, or null when GRIDGO sent none. */
  at: string | null;
  /** "Delivered Thu, Dec 18, 2:36 PM", or "Delivered" alone without a time. */
  label: string;
};

const DONE_STATES = new Set(["delivered", "issue_window_open", "completed", "payout_released"]);

const time = (value: unknown): string | null =>
  typeof value === "string" && value.trim() && !Number.isNaN(new Date(value).getTime()) ? value : null;

/** The shop has no fulfilment work left, even if settlement is still pending. */
export function isFulfilmentOver(state: string): boolean {
  return state === "cancelled" || DONE_STATES.has(state);
}

function firstTimeline(order: FinishShape, states: Set<string>): string | null {
  const rows = Array.isArray(order.timeline) ? order.timeline : [];
  for (const row of rows) {
    if (row && states.has(row.state)) {
      const at = time(row.at);
      if (at) return at;
    }
  }
  return null;
}

function expressPickedUpAt(order: FinishShape): string | null {
  const express = order.expressOrder as { pickedUpAt?: unknown } | null | undefined;
  return express && typeof express === "object" ? time(express.pickedUpAt) : null;
}

const WORD: Record<JobFinish["kind"], string> = {
  delivered: "Delivered",
  collected: "Collected",
  finished: "Finished",
  cancelled: "Cancelled",
};

function finish(kind: JobFinish["kind"], at: string | null): JobFinish {
  return { kind, at, label: at ? `${WORD[kind]} ${formatDueFull(at)}` : WORD[kind] };
}

/**
 * The finished line for a job whose fulfilment is over (delivered, in the
 * client's check window, completed, paid out or cancelled). Null otherwise:
 * live work keeps its due date, and a refund-stopped job its refund notice.
 */
export function jobFinish(order: FinishShape): JobFinish | null {
  if (!isFulfilmentOver(order.state)) return null;
  if (order.state === "cancelled") {
    return finish("cancelled", time(order.cancelledAt) ?? firstTimeline(order, new Set(["cancelled"])));
  }
  const last = trackerOf(order)?.steps.at(-1);
  const trackerAt = last && (last.key === "delivered" || last.key === "picked_up") ? last.at : null;
  const at =
    trackerAt ?? expressPickedUpAt(order) ?? time(order.issueWindowOpenedAt) ?? firstTimeline(order, DONE_STATES);
  const kind: JobFinish["kind"] =
    last?.key === "delivered" || (!last && order.fulfillmentMode === "delivery")
      ? "delivered"
      : last?.key === "picked_up" || order.fulfillmentMode === "pickup"
        ? "collected"
        : "finished";
  return finish(kind, at);
}

/** Newest finish first; a finish without a time goes last. */
export function byFinishedNewest<T extends FinishShape & Pick<Order, "id">>(jobs: readonly T[]): T[] {
  const at = (job: T) => {
    const value = jobFinish(job)?.at;
    return value ? new Date(value).getTime() : Number.NEGATIVE_INFINITY;
  };
  return [...jobs].sort((a, b) => at(b) - at(a) || a.id.localeCompare(b.id));
}
