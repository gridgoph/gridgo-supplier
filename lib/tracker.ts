import type { Order } from "@/lib/api";
import { formatDeadlineTime, formatDueTime } from "@/lib/dates";

/**
 * The live tracker GRIDGO puts on every order (gridgo-api
 * `docs/ORDER_TRACKING_API.md`, report 83C6494A), as far as it is the shop's
 * business: who on the team accepted it, who started printing and when, how
 * far the press has got, and when it was ready.
 *
 * This is the only place `order.tracker` is read, and every field is read
 * defensively: an older GRIDGO sends no tracker and the job screen simply
 * draws none. The names are first names GRIDGO chose — the person who did the
 * step, the Staff member when Staff acted — never a guess made on this phone.
 */

export type TrackerStepKey = "sent" | "accepted" | "printing" | "ready" | "picked_up" | "delivered";
export type TrackerStepStatus = "done" | "current" | "upcoming" | "cancelled";
export type ProgressUnit = "pages" | "copies" | "pieces";

export type TrackerProgress = { done: number; total: number; unit: ProgressUnit };

export type TrackerStep = {
  key: TrackerStepKey;
  status: TrackerStepStatus;
  at: string | null;
  /** Ready's promised time while it has not happened. */
  expectedAt: string | null;
  byFirstName: string | null;
  progress: TrackerProgress | null;
};

export type Tracker = { status: string; readyBy: string | null; steps: TrackerStep[] };

type Raw = Record<string, unknown>;
const obj = (value: unknown): Raw | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null;
const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
const KEYS = new Set<TrackerStepKey>(["sent", "accepted", "printing", "ready", "picked_up", "delivered"]);
const STATUSES = new Set<TrackerStepStatus>(["done", "current", "upcoming", "cancelled"]);
const UNITS = new Set<ProgressUnit>(["pages", "copies", "pieces"]);

function readProgress(raw: unknown): TrackerProgress | null {
  const row = obj(raw);
  if (!row) return null;
  const { done, total } = row;
  if (!Number.isSafeInteger(done) || !Number.isSafeInteger(total)) return null;
  if ((total as number) < 1 || (done as number) < 0 || (done as number) > (total as number)) return null;
  const unit = UNITS.has(row.unit as ProgressUnit) ? (row.unit as ProgressUnit) : "pieces";
  return { done: done as number, total: total as number, unit };
}

function readStep(raw: unknown): TrackerStep | null {
  const row = obj(raw);
  if (!row || !KEYS.has(row.key as TrackerStepKey)) return null;
  return {
    key: row.key as TrackerStepKey,
    status: STATUSES.has(row.status as TrackerStepStatus) ? (row.status as TrackerStepStatus) : "upcoming",
    at: str(row.at),
    expectedAt: str(row.expectedAt),
    byFirstName: str(row.byFirstName),
    progress: readProgress(row.progress),
  };
}

/** The tracker, or null when GRIDGO sent none. */
export function trackerOf(order: Partial<Pick<Order, "tracker">> | null | undefined): Tracker | null {
  const raw = obj(order?.tracker);
  if (!raw || !Array.isArray(raw.steps)) return null;
  const steps = raw.steps.map(readStep).filter((step): step is TrackerStep => step != null);
  if (!steps.length) return null;
  return { status: str(raw.status) ?? "", readyBy: str(raw.readyBy), steps };
}

const TITLE: Record<TrackerStepKey, string> = {
  sent: "Sent to you",
  accepted: "Accepted",
  printing: "Printing",
  ready: "Ready for pickup",
  picked_up: "Picked up",
  delivered: "Delivered",
};

/** The step's name; a delivery's ready step waits for the rider. */
export function stepTitle(step: TrackerStep, delivery: boolean): string {
  if (step.key === "ready" && delivery) return "Ready for the rider";
  return TITLE[step.key];
}

/**
 * The line under a step: "2:41 PM · by Joan", "Started 2:50 PM · Antonette",
 * "about 3:30 PM" for a ready time still to come. Null when there is nothing
 * true to say yet.
 */
export function stepDetail(step: TrackerStep, now: Date = new Date()): string | null {
  const time = formatDeadlineTime(step.at);
  if (step.key === "printing") {
    return [time ? `Started ${time}` : null, step.byFirstName].filter(Boolean).join(" · ") || null;
  }
  if (step.status === "upcoming" && step.key === "ready") {
    // A ready time still to come may be tomorrow's: it carries its day.
    const expected = formatDueTime(step.expectedAt, now);
    return expected ? `about ${expected}` : null;
  }
  const by = step.byFirstName ? `by ${step.byFirstName}` : null;
  return [time || null, by].filter(Boolean).join(" · ") || null;
}

const SINGULAR: Record<ProgressUnit, string> = { pages: "page", copies: "copy", pieces: "piece" };

/** "60 of 100 pages". */
export function progressLine(progress: TrackerProgress): string {
  const unit = progress.total === 1 ? SINGULAR[progress.unit] : progress.unit;
  return `${progress.done} of ${progress.total} ${unit}`;
}

/** The share of the bar to fill, 0–1. */
export function progressShare(progress: TrackerProgress): number {
  return progress.total > 0 ? Math.min(1, Math.max(0, progress.done / progress.total)) : 0;
}

/** The printing count can be reported only while GRIDGO has the job on the press. */
export function canReportProgress(order: Pick<Order, "state">): boolean {
  return order.state === "production";
}

/** The largest count GRIDGO takes. */
export const PROGRESS_MAX = 10_000_000;

/**
 * The count typed on the progress screen, checked before it is sent: whole
 * numbers, at least one in the total, never more done than the total. Returns
 * a sentence that names the fix, or null when it can be sent.
 */
export function progressProblem(done: number | null, total: number | null): string | null {
  if (total == null || total < 1) return "Type how many there are in total.";
  if (total > PROGRESS_MAX) return "That total is too large.";
  if (done == null) return "Type how many are printed so far.";
  if (done > total) return `Printed so far cannot be more than ${total}.`;
  return null;
}

/** A typed count: digits only, or null for an empty box. */
export function parseCount(text: string): number | null {
  const digits = text.replace(/\D/g, "");
  if (!digits) return null;
  const value = Number(digits);
  return Number.isSafeInteger(value) ? value : null;
}
