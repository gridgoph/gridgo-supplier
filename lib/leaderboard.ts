/**
 * The shop's local leaderboard and its monthly Top Shop award, in the shop's
 * words (gridgo-api `docs/SHOP_LEADERBOARDS_API.md`, report 862A3564).
 *
 * `GET /me/shop-leaderboard?period=week|month` is the Owner's alone: Staff,
 * Managers and a PIN worker never ask, and GRIDGO refuses them anyway. Every
 * figure here is GRIDGO's — the score, the rank, the weights, the distance,
 * the order minimum and how many shops win each month. Nothing is assumed: a
 * value GRIDGO sends as null means it has seen no evidence yet, and is said as
 * that, never as a zero.
 *
 * This is the only place the leaderboard's raw shape is read and the only
 * place its numbers become words.
 */

export type LeaderboardPeriod = "week" | "month";

export type ScorePartKey = "stars" | "acceptance" | "onTime" | "answerSpeed";

/** The score's four parts, in the order the shop reads them. */
export const SCORE_PARTS: readonly ScorePartKey[] = ["stars", "acceptance", "onTime", "answerSpeed"];

export type ScorePart = {
  /** The part's share of the score, 0–100. */
  weight: number;
  /** Stars 1–5, a percentage, or seconds; null when nothing is observed yet. */
  value: number | null;
  /** 0–100: how full the part's bar is. */
  normalized: number;
};

export type LeaderboardRow = {
  supplierId: string;
  name: string;
  home: boolean;
  rank: number;
  score: number;
  stars: number | null;
  acceptedPercent: number | null;
  isOwn: boolean;
};

export type LeaderboardGap = {
  nextRank: number;
  scorePoints: number;
  /** An estimate GRIDGO makes from acceptance alone; null when that cannot close the gap. */
  acceptedOrdersToPass: number | null;
};

export type UnrankedReason = "minimum_orders_required" | "shop_location_required";

export type LeaderboardOwn = {
  name: string;
  home: boolean;
  rank: number | null;
  score: number;
  orderCount: number;
  ordersToQualify: number;
  unrankedReason: UnrankedReason | null;
  declines: number;
  parts: Record<ScorePartKey, ScorePart>;
  gap: LeaderboardGap | null;
};

export type ShopLeaderboard = {
  period: LeaderboardPeriod;
  radiusKm: number;
  minimumOrders: number;
  monthlyTopCount: number;
  own: LeaderboardOwn;
  rows: LeaderboardRow[];
};

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw =>
  value != null && typeof value === "object" && !Array.isArray(value);
const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const count = (value: unknown): number => {
  const n = num(value);
  return n != null && n >= 0 ? Math.floor(n) : 0;
};
const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

function readPart(value: unknown): ScorePart {
  if (!isObject(value)) return { weight: 0, value: null, normalized: 0 };
  const normalized = num(value.normalized) ?? 0;
  return {
    weight: num(value.weight) ?? 0,
    value: num(value.value),
    normalized: Math.min(100, Math.max(0, normalized)),
  };
}

function readGap(value: unknown): LeaderboardGap | null {
  if (!isObject(value)) return null;
  const nextRank = num(value.nextRank);
  const scorePoints = num(value.scorePoints);
  if (nextRank == null || scorePoints == null) return null;
  const orders = num(value.acceptedOrdersToPass);
  return { nextRank, scorePoints, acceptedOrdersToPass: orders != null && orders >= 0 ? Math.ceil(orders) : null };
}

function readRow(value: unknown): LeaderboardRow | null {
  if (!isObject(value)) return null;
  const supplierId = text(value.supplierId);
  const rank = num(value.rank);
  const score = num(value.score);
  if (!supplierId || rank == null || score == null) return null;
  return {
    supplierId,
    name: text(value.name) ?? "Shop",
    home: value.printerType === "home",
    rank,
    score,
    stars: num(value.stars),
    acceptedPercent: num(value.acceptedPercent),
    isOwn: value.isOwn === true,
  };
}

function readOwn(value: unknown): LeaderboardOwn | null {
  if (!isObject(value)) return null;
  const parts = isObject(value.parts) ? value.parts : {};
  const reason = value.unrankedReason;
  return {
    name: text(value.name) ?? "Your shop",
    home: value.printerType === "home",
    rank: num(value.rank),
    score: num(value.score) ?? 0,
    orderCount: count(value.orderCount),
    ordersToQualify: count(value.ordersToQualify),
    unrankedReason:
      reason === "minimum_orders_required" || reason === "shop_location_required" ? reason : null,
    declines: count(value.declines),
    parts: {
      stars: readPart(parts.stars),
      acceptance: readPart(parts.acceptance),
      onTime: readPart(parts.onTime),
      answerSpeed: readPart(parts.answerSpeed),
    },
    gap: readGap(value.gap),
  };
}

/** The Owner's `GET /me/shop-leaderboard` body, or null when it is not one. */
export function readShopLeaderboard(body: unknown): ShopLeaderboard | null {
  if (!isObject(body)) return null;
  const own = readOwn(body.own);
  const radiusKm = num(body.radiusKm);
  const minimumOrders = num(body.minimumOrders);
  if (!own || radiusKm == null || minimumOrders == null) return null;
  const period = isObject(body.period) && body.period.kind === "month" ? "month" : "week";
  const rows = Array.isArray(body.rows)
    ? body.rows.map(readRow).filter((row): row is LeaderboardRow => row != null)
    : [];
  return {
    period,
    radiusKm,
    minimumOrders,
    monthlyTopCount: num(body.monthlyTopCount) ?? 3,
    own,
    rows: [...rows].sort((a, b) => a.rank - b.rank),
  };
}

// --- Words -------------------------------------------------------------------

const PERIOD_WORD: Record<LeaderboardPeriod, string> = { week: "this week", month: "this month" };

export function periodWord(period: LeaderboardPeriod): string {
  return PERIOD_WORD[period];
}

/** "5 km", "2.5 km". */
export function distanceLabel(radiusKm: number): string {
  const rounded = Math.round(radiusKm * 10) / 10;
  return `${rounded} km`;
}

/** The distance pill: "Within 5 km". */
export function withinLabel(radiusKm: number): string {
  return `Within ${distanceLabel(radiusKm)}`;
}

/** A score as the board shows it: a whole number. */
export function scoreLabel(score: number): string {
  return String(Math.round(score));
}

/** "Rina · Home" for a home printer (GRIDGO names it by its barangay). */
export function rowName(row: Pick<LeaderboardRow, "name" | "home">): string {
  return row.home ? `${row.name} · Home` : row.name;
}

/** "PrintHub Matina · you". */
export function ownName(own: Pick<LeaderboardOwn, "name" | "home">): string {
  return `${rowName(own)} · you`;
}

const starsLabel = (stars: number) => `★ ${stars.toFixed(1)}`;
const percentLabel = (value: number) => `${Math.round(value)}%`;

/** "★ 4.9 · 99% accepted"; a figure GRIDGO has no evidence for is left out. */
export function rowLine(row: Pick<LeaderboardRow, "stars" | "acceptedPercent">): string {
  const parts: string[] = [];
  if (row.stars != null) parts.push(starsLabel(row.stars));
  if (row.acceptedPercent != null) parts.push(`${percentLabel(row.acceptedPercent)} accepted`);
  return parts.join(" · ");
}

/** "★ 4.8 · 94% accepted · 97% on time". */
export function ownLine(own: Pick<LeaderboardOwn, "parts">): string {
  const { stars, acceptance, onTime } = own.parts;
  const parts: string[] = [];
  if (stars.value != null) parts.push(starsLabel(stars.value));
  if (acceptance.value != null) parts.push(`${percentLabel(acceptance.value)} accepted`);
  if (onTime.value != null) parts.push(`${percentLabel(onTime.value)} on time`);
  return parts.join(" · ");
}

/** Points are shown to one decimal at most: "4", "0.5". */
function pointsLabel(points: number): string {
  const rounded = Math.max(0.1, Math.round(points * 10) / 10);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export type GapLine = {
  /** The sentence before the bold rank, the rank, and what follows it. */
  lead: string;
  rank: string | null;
  tail: string;
};

/**
 * The line under the own card: what it takes to pass the next shop, then the
 * monthly award. GRIDGO's accepted-order count is an estimate from acceptance
 * alone, so when it cannot close the gap the line falls back to the score
 * points, which are always exact.
 */
export function gapLine(board: Pick<ShopLeaderboard, "own" | "monthlyTopCount">): GapLine {
  const award = ` Top ${board.monthlyTopCount} this month get the Top Shop badge.`;
  const gap = board.own.gap;
  if (!gap) return { lead: "You lead the board.", rank: null, tail: award };
  const rank = `#${gap.nextRank}`;
  const orders = gap.acceptedOrdersToPass;
  if (orders != null && orders > 0) {
    return { lead: `${orders} more accepted ${orders === 1 ? "order" : "orders"} to pass `, rank, tail: `.${award}` };
  }
  if (gap.scorePoints <= 0) return { lead: "Level on score with ", rank, tail: `.${award}` };
  const points = pointsLabel(gap.scorePoints);
  return { lead: `${points} more ${points === "1" ? "point" : "points"} to pass `, rank, tail: `.${award}` };
}

export type NotRankedLine = {
  /** Bold: "3 of 5". Null when the shop is held back by something else. */
  progress: string | null;
  rest: string;
};

/** The dashed card's line for a shop that is not on the board yet. */
export function notRankedLine(board: Pick<ShopLeaderboard, "own" | "minimumOrders" | "period">): NotRankedLine {
  const { own, minimumOrders, period } = board;
  if (own.unrankedReason === "shop_location_required") {
    return { progress: null, rest: "Set your shop's pin on the map to join the board." };
  }
  const more = Math.max(1, own.ordersToQualify);
  return {
    progress: `${Math.min(own.orderCount, minimumOrders)} of ${minimumOrders}`,
    rest: ` Express orders ${periodWord(period)}. Accept ${more} more to join the board.`,
  };
}

/** How far the dashed card's bar is filled, 0–1. */
export function qualifyProgress(board: Pick<ShopLeaderboard, "own" | "minimumOrders">): number {
  if (board.minimumOrders <= 0) return 0;
  return Math.min(1, board.own.orderCount / board.minimumOrders);
}

/** The board's footer: "Shops need 5 Express orders in the period to be ranked." */
export function eligibilityLine(minimumOrders: number): string {
  return `Shops need ${minimumOrders} Express ${minimumOrders === 1 ? "order" : "orders"} in the period to be ranked.`;
}

/** "#4 within 5 km this week". */
export function rankHeadline(board: Pick<ShopLeaderboard, "own" | "radiusKm" | "period">): string {
  const where = `within ${distanceLabel(board.radiusKm)} ${periodWord(board.period)}`;
  return board.own.rank != null ? `#${board.own.rank} ${where}` : `Not ranked ${where}`;
}

export const PART_LABEL: Record<ScorePartKey, string> = {
  stars: "Star rating",
  acceptance: "Accepted",
  onTime: "Ready on time",
  answerSpeed: "Answer speed",
};

/** A part's value on "Your score": "★ 4.8", "94%", "~20 s". */
export function partValue(key: ScorePartKey, part: ScorePart): string {
  if (part.value == null) return "None yet";
  if (key === "stars") return starsLabel(part.value);
  if (key === "answerSpeed") return `~${Math.round(part.value)} s`;
  return percentLabel(part.value);
}

/** "You declined 3 orders this week. Each one went to another shop." Null with none. */
export function declinesLine(declines: number, period: LeaderboardPeriod): string | null {
  if (declines <= 0) return null;
  return declines === 1
    ? `You declined 1 order ${periodWord(period)}. It went to another shop.`
    : `You declined ${declines} orders ${periodWord(period)}. Each one went to another shop.`;
}

/** "TOP 3 EACH MONTH GET". */
export function rewardsHeading(monthlyTopCount: number): string {
  return `TOP ${monthlyTopCount} EACH MONTH GET`;
}

/** Gold, silver and bronze for the first three; a plain ring after. */
export type MedalTone = "gold" | "silver" | "bronze" | null;

export function medalTone(rank: number): MedalTone {
  if (rank === 1) return "gold";
  if (rank === 2) return "silver";
  if (rank === 3) return "bronze";
  return null;
}

// --- The monthly award notice -------------------------------------------------

/** GRIDGO's notice to each winning shop when a month closes. */
export const TOP_SHOP_AWARD_NOTICE = "shop_top_award";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "November" from GRIDGO's "2026-11"; null when the body names no month. */
export function awardMonth(body: string | null | undefined): string | null {
  const match = /\b\d{4}-(0[1-9]|1[0-2])\b/.exec(body ?? "");
  return match ? MONTHS[Number(match[1]) - 1] : null;
}

/**
 * The award notice in the shop's words. GRIDGO sends the same text to its own
 * staff ("The Top Shop awards for 2026-11 are ready."); a shop only receives it
 * when it is one of the winners, so it is told that.
 */
export function presentTopShopAlert(
  alert: { type?: string; body?: string | null },
): { title: string; body: string } | null {
  if (alert.type !== TOP_SHOP_AWARD_NOTICE) return null;
  const month = awardMonth(alert.body);
  return {
    title: month ? `Top Shop for ${month}` : "Your shop is a Top Shop",
    body: "Students see the Top Shop badge on your map card this month, and you get a boosted spot on the map.",
  };
}
