import type { Order } from "@/lib/api";
import {
  actionsForJob,
  isAwaitingDecision,
  presentJobStatus,
  primaryAction,
  routeForAction,
  type StatePresentation,
  type SupplierActionRoute,
} from "@/lib/jobState";
import { shopDueAt } from "@/lib/dates";
import { nextShopProof } from "@/lib/milestones";
import { summarizePayouts, unreleasedMinor } from "@/lib/payout";
import { deadlineUrgency, type UrgencyLevel } from "@/lib/urgency";
import { acceptWindow, acceptWindowLine } from "@/lib/acceptWindow";
import { shopRelease } from "@/lib/shopRecovery";
import { expressDueLine, expressStage } from "@/lib/todo";
import { clientOnTheWay, fileReplacement, isExpressDocumentOrder, pinHandover } from "@/lib/expressOrder";
import { voucherCashBlocked } from "@/lib/voucherCashBlocked";

/**
 * What a shop opens this app to find out.
 *
 * Not "how am I doing" — a shop owner knows that. The question is whether
 * anything is at risk this morning, and the two answers that matter are money
 * that has stopped moving and work that has a clock on it. So the floor is one
 * figure and a list of obligations, and nothing else competes with them.
 *
 * ## Why the headline is money at risk, not earnings to date
 *
 * Earnings to date is the obvious pick and it is the wrong one: it only ever
 * goes up, it is the same number at 6 AM and 6 PM, and a shop can do nothing
 * about it. The figure this screen leads with is the shop's own money that is
 * **not moving**, and the label under it says which kind of stuck it is.
 *
 * The order is deliberate. Money waiting on evidence the shop still owes comes
 * first, because that is the only stuck money a shop can unstick by itself —
 * work already done, already delivered in some cases, and unpaid because
 * nobody took a photograph. Money with GRIDGO comes next; released money last,
 * because by then it is history. A shop with no jobs yet gets told what the
 * figure will mean rather than a decorative zero.
 *
 * ## Why there is one ranking in this app
 *
 * The obligation list below is the only place jobs are ranked by urgency. An
 * app with two rankings teaches a shop that the order of a list means nothing.
 */

export type HeadlineTone = "at_risk" | "with_gridgo" | "released" | "none";

export type HomeHeadline = {
  amountMinor: number;
  /** What the figure is, in four or five words under it. */
  label: string;
  /** One sentence: why it is stuck and whose move it is. */
  detail: string;
  tone: HeadlineTone;
};

export function homeHeadline(jobs: Order[]): HomeHeadline {
  const payout = summarizePayouts(jobs);

  if (payout.jobCount === 0) {
    return {
      amountMinor: 0,
      label: "Earned so far",
      detail:
        "When a client orders from your board and you accept the job, what GRIDGO owes you shows up here as you work through it.",
      tone: "none",
    };
  }

  if (payout.needsProofMinor > 0) {
    return {
      amountMinor: payout.needsProofMinor,
      label: "Waiting on proof from you",
      detail:
        "You have done this work. GRIDGO cannot release it without your evidence — that is the fastest money on this screen.",
      tone: "at_risk",
    };
  }

  const withGridgo = payout.awaitingReleaseMinor + payout.heldMinor + payout.pausedMinor;
  if (withGridgo > 0) {
    return {
      amountMinor: withGridgo,
      label: payout.held ? "Held while a report or refund is settled" : "With GRIDGO to release",
      detail: payout.held
        ? "A client has reported a problem or asked for a refund, so GRIDGO is holding what is left until it is settled. Money already released to you stays yours."
        : "Every proof you owe is filed. Operations reviews the evidence and releases each part.",
      tone: "with_gridgo",
    };
  }

  return {
    amountMinor: payout.releasedMinor,
    label: "Released to your shop",
    detail: "Nothing is stuck. Everything you have earned so far has been released.",
    tone: "released",
  };
}

/** Everything not yet in the shop's hands, for the line under the headline. */
export function outstandingMinor(jobs: Order[]): number {
  return unreleasedMinor(summarizePayouts(jobs));
}

/* -------------------------------------------------------------------------- */

export type ObligationKind = "proof" | "decide" | "produce" | "pickup";

export type Obligation = {
  /** Stable across reloads so a list does not re-key under a thumb. */
  id: string;
  orderId: string;
  kind: ObligationKind;
  /** The job, so a shop always knows what it is acting on. */
  title: string;
  /** What is owed and by when, in one line. */
  detail: string;
  /** The verb on the row's action. */
  actionLabel: string;
  route: SupplierActionRoute | "/job/[id]";
  /** Passed through to the flow screen so it knows which step it is running. */
  actionKind?: string;
  /** Where the job stands, in the vocabulary `lib/jobState` owns. */
  status: StatePresentation;
  /** Drives the row's emphasis, never colour on its own. */
  urgency: UrgencyLevel;
  /** Set on a proof row: what filing it releases. */
  amountMinor?: number;
  /**
   * A proof still owed on a job whose next step leads (after GRIDGO approved
   * the finished work): said under the step, never ahead of it.
   */
  alsoOwed?: {
    label: string;
    actionKind: "add_proof";
    route: SupplierActionRoute;
    amountMinor?: number;
  };
};

/**
 * Rank, in the order a shop should work through the day.
 *
 * 0 — evidence owed. Money already earned and stopped, and the only thing here
 *     nobody else can do for the shop.
 * 1 — a job to accept or decline. It has a clock and losing it costs the work.
 * 2 — a production step. Its own deadline governs, and it is already in hand.
 * 3 — a pickup. Standing instruction rather than a task: keep it at the counter.
 */
const RANK: Record<ObligationKind, number> = {
  proof: 0,
  decide: 1,
  produce: 2,
  pickup: 3,
};

function when(job: Order): number {
  const raw = shopDueAt(job);
  const at = raw ? new Date(raw).getTime() : Number.NaN;
  return Number.isNaN(at) ? Number.POSITIVE_INFINITY : at;
}

/** Jobs staged for a rider, which the shop must keep packed and to hand. */
function isAwaitingPickup(job: Order): boolean {
  return job.state === "ready_for_dispatch" || job.state === "rider_assigned";
}

export function buildObligations(jobs: Order[], now: Date = new Date()): Obligation[] {
  const out: Obligation[] = [];

  for (const job of jobs) {
    // A job the shop let go is GRIDGO's until the client chooses; nothing on it is the shop's.
    if (shopRelease(job)) continue;
    const urgency = deadlineUrgency(shopDueAt(job), now);
    const status = presentJobStatus(job);
    const action = primaryAction(job, now);

    if (action?.kind === "add_proof") {
      out.push({
        id: `${job.id}:proof`,
        orderId: job.id,
        kind: "proof",
        title: job.title,
        detail: action.consequence,
        actionLabel: action.label,
        route: routeForAction(action.kind),
        actionKind: action.kind,
        status,
        urgency: urgency.level,
        amountMinor: proofAmount(job),
      });
      continue;
    }

    if (isAwaitingDecision(job) && action) {
      out.push({
        id: `${job.id}:decide`,
        orderId: job.id,
        kind: "decide",
        title: job.title,
        detail: decideDetail(
          // The hour to answer is the sooner clock; an API without it leaves the job's own date.
          acceptWindowLine(acceptWindow(job, now), now) ??
            (urgency.level === "undated" ? null : urgency.label),
        ),
        actionLabel: action.label,
        route: routeForAction(action.kind),
        actionKind: action.kind,
        status,
        urgency: urgency.level,
      });
      continue;
    }

    if (action) {
      const expressDue = isExpressDocumentOrder(job) ? expressDueLine(job, now) : null;
      const proof = actionsForJob(job, now).find((a) => a.kind === "add_proof" && !a.primary);
      out.push({
        id: `${job.id}:produce`,
        orderId: job.id,
        kind: "produce",
        title: job.title,
        // An Express job is minutes of work: "Due in 42 hours" read as a slow job (e2e dev run, 6 Dec).
        detail: expressDue
          ? `Express · ${expressDue}`
          : urgency.level === "undated" || isExpressDocumentOrder(job)
            ? action.consequence
            : urgency.label,
        actionLabel: action.label,
        route: routeForAction(action.kind),
        actionKind: action.kind,
        status,
        urgency: urgency.level,
        ...(proof
          ? { alsoOwed: { label: proof.label, actionKind: "add_proof", route: routeForAction("add_proof"), amountMinor: proofAmount(job) } }
          : {}),
      });
      continue;
    }

    if (isAwaitingPickup(job)) {
      out.push({
        id: `${job.id}:pickup`,
        orderId: job.id,
        kind: "pickup",
        title: job.title,
        detail:
          job.state === "rider_assigned"
            ? "A rider is on the way. Keep it packed at your counter for the six pickup checks."
            : "Packed and waiting on a rider. Keep it at your counter.",
        actionLabel: "Open job",
        route: "/job/[id]",
        status,
        urgency: urgency.level,
      });
    }
  }

  return out.sort(
    (a, b) =>
      RANK[a.kind] - RANK[b.kind] ||
      when(byId(jobs, a.orderId)) - when(byId(jobs, b.orderId)) ||
      a.title.localeCompare(b.title),
  );
}

/**
 * To do (gridgo-supplier#269): Express cards on top, then everything else.
 *
 * An Express job the shop has not finished printing is the sharpest thing on
 * the floor — a five-minute offer, or a client on the way — so it leaves the
 * list and gets a card above it: offers and replacement reviews by deadline, then
 * clients on their way to collect, soonest to arrive first, then accepted jobs
 * by the time they were promised. Everything after that is the
 * obligation list, in its own order. Still one ranking.
 */
export type TodoBoard = { express: Order[]; after: Obligation[] };

export function buildTodo(jobs: Order[], now: Date = new Date()): TodoBoard {
  const all = jobs.filter((job) => !shopRelease(job));
  // A voucher order that cannot be paid in cash carries GRIDGO's message on its own Express card, in
  // every state: never a step, a client on the way, or a rider row ("Packed and waiting on a rider").
  const blocked = all.filter((job) => isExpressDocumentOrder(job) && voucherCashBlocked(job)).sort((a, b) => when(a) - when(b));
  const live = all.filter((job) => !blocked.includes(job));
  const offers = live
    .filter((job) => fileReplacement(job)?.pending || (expressStage(job) === "offer" && acceptWindow(job, now).kind !== "expired"))
    .sort((a, b) => clock(a, now) - clock(b, now));
  const offered = new Set(offers.map((job) => job.id));
  const working = live.filter((job) => !offered.has(job.id) && expressStage(job) === "working").sort((a, b) => when(a) - when(b));
  const awaitingPayment = live
    .filter((job) => !offered.has(job.id) && expressStage(job) === "awaiting_payment")
    .sort((a, b) => when(a) - when(b));
  // A client walking over (report 83C6494A) is the next thing at the counter: soonest to arrive first.
  const coming = live.filter(clientOnTheWay).sort((a, b) => arrival(a) - arrival(b));
  const express = [...offers, ...coming, ...working, ...awaitingPayment, ...blocked];
  const carded = new Set(express.map((job) => job.id));
  return {
    express,
    after: buildObligations(
      jobs.filter((job) => !carded.has(job.id)),
      now,
    ),
  };
}

function arrival(job: Order): number {
  const way = pinHandover(job)?.onTheWay;
  const at = Date.parse(way?.at ?? "");
  if (!Number.isFinite(at)) return Number.POSITIVE_INFINITY;
  return at + (way?.walkMinutes ?? 0) * 60_000;
}

function clock(job: Order, now: Date): number {
  const answerBy = fileReplacement(job)?.pending?.answerBy;
  if (answerBy) {
    const at = Date.parse(answerBy);
    if (Number.isFinite(at)) return at;
  }
  const window = acceptWindow(job, now);
  return window.kind === "running" || window.kind === "spans_closed" ? window.deadlineAt.getTime() : Number.POSITIVE_INFINITY;
}

function decideDetail(clock: string | null): string {
  const offer = "GRIDGO has offered you this job at your price. Accept or decline it.";
  return clock ? `${clock} — ${offer}` : offer;
}

function byId(jobs: Order[], id: string): Order {
  return jobs.find((job) => job.id === id) ?? jobs[0];
}

/** What the outstanding proof on this job is worth, for the row that owes it. */
function proofAmount(job: Order): number | undefined {
  return nextShopProof(job)?.amountMinor;
}

/* -------------------------------------------------------------------------- */

/**
 * The greeting.
 *
 * One line, because the captain traded fold space for it and it has to earn
 * that. Time of day is the part that makes an app feel like it knows a person
 * is standing there; anything more would be filler.
 */
export function greeting(name: string | undefined, now: Date = new Date()): string {
  const hour = now.getHours();
  const part = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const first = (name ?? "").trim().split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}
