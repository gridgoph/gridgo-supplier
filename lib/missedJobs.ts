import { orderReference } from "@/lib/orderReference";
import type { MissedJob, ShopPerformance } from "@/lib/shopStatus";

/**
 * The missed-job pause as Jobs draws it (issue report 8CBA54AF, gridgo-api
 * `docs/SHOP_WEEKLY_SETTLEMENT_API.md#missed-jobs-and-demand`).
 *
 * GRIDGO counts the misses and decides the pause (`performance` on
 * `GET /me/shop-status`); the phone never counts. A miss is an Express offer
 * that ran out with no answer, and after `missedJobLimit` in a row new jobs
 * stop until the owner says "I'm back" or "Stay closed for today". Jobs the
 * shop already accepted carry on either way.
 */

/** The red card's words. The Bisaya line is the report's own. */
export function pausedCard(limit: number): { title: string; body: string } {
  return {
    title: "We paused your shop",
    body: `You missed ${limit} jobs in a row, so students were sent to other shops. Gi-pause namo ang imong shop.`,
  };
}

const MANILA = "Asia/Manila";

function manilaTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: MANILA, hour: "numeric", minute: "2-digit" }).format(
    new Date(iso),
  );
}

/**
 * One missed job's two lines. GRIDGO's record names the order, the time and
 * whether the job moved on — not what was printed or which shop took it — so
 * the row names the order by its reference and the other shop as "another
 * shop" rather than guessing.
 */
export function missedJobLines(job: MissedJob, acceptanceSeconds: number): { title: string; detail: string } {
  const parts = [manilaTime(job.at), `no answer in ${acceptanceSeconds} s`];
  if (job.rerouted) parts.push("went to another shop");
  return { title: `Job ${orderReference(job.orderId) ?? job.orderId}`, detail: parts.join(" · ") };
}

export type PerformanceBand = "good" | "fair" | "low";

/**
 * This week's accept rate as one word. GRIDGO gives the rate, not a band, so
 * the band is drawn here: 90% and up is Good, 75% and up Fair, under that Low.
 */
export function performanceBand(rate: number): PerformanceBand {
  if (rate >= 0.9) return "good";
  if (rate >= 0.75) return "fair";
  return "low";
}

const BAND_LABEL: Record<PerformanceBand, string> = { good: "Good", fair: "Fair", low: "Low" };

/** "Low · 62%", or null when there are no answered offers this week. */
export function performanceLabel(performance: ShopPerformance): { band: PerformanceBand; label: string; percent: number } | null {
  const rate = performance.acceptance.rate;
  if (rate == null) return null;
  const percent = Math.round(rate * 100);
  const band = performanceBand(rate);
  return { band, label: `${BAND_LABEL[band]} · ${percent}%`, percent };
}

export const PERFORMANCE_NOTE =
  "Missed jobs lower your accept rate, your leaderboard rank and where you show on the map.";
