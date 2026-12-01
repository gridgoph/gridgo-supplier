import { formatPhpShort as formatPhp } from "@/lib/money";

/**
 * The weekly settlement as Money draws it (issue report 8CBA54AF, gridgo-api
 * `docs/SHOP_WEEKLY_SETTLEMENT_API.md`).
 *
 * Students pay some orders in cash at the counter, GRIDGO's fee included, and
 * some by QR, which GRIDGO holds. Once a week GRIDGO nets the two: it takes the
 * cash fees out of what it owes the shop for QR orders first, then either pays
 * the shop the rest or asks the shop for what is left over.
 *
 * Every figure is GRIDGO's — the last weekly run (`weeklySettlement`) and the
 * open request (`payGridgo`) on `GET /me/shop-money`, and the rules in
 * `GET /settings` `shopMoney`. Weekly netting and the overdue pause are Super
 * Admin switches, off in production by default: with netting off this module
 * draws nothing and Money stays the daily statement it was.
 */

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw =>
  value != null && typeof value === "object" && !Array.isArray(value);
const int = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) ? value : null;
const clock = (value: unknown): string | null =>
  typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : null;
const dayKey = (value: unknown): string | null =>
  typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) ? value : null;

/* -------------------------------------------------------------------------- */
/* The rules                                                                   */

/** `GET /settings` `shopMoney`, the parts the weekly screens are built on. */
export type ShopMoneyRules = {
  weeklyNettingEnabled: boolean;
  overduePauseEnabled: boolean;
  /** Sunday = 0 … Saturday = 6. */
  weeklyDueWeekday: number;
  /** "23:59", Manila. */
  weeklyDueTime: string;
  reviewMinutes: number;
  reviewOpens: string;
  reviewCloses: string;
  missedJobLimit: number;
  acceptanceSeconds: number;
  demandAlertsPerDay: number;
};

/**
 * The rules, or null when GRIDGO does not have weekly settlement yet. A switch
 * GRIDGO does not send is off: an older API must never draw a weekly card.
 */
export function readShopMoneyRules(value: unknown): ShopMoneyRules | null {
  if (!isObject(value) || typeof value.weeklyNettingEnabled !== "boolean") return null;
  const weekday = int(value.weeklyDueWeekday);
  return {
    weeklyNettingEnabled: value.weeklyNettingEnabled,
    overduePauseEnabled: value.overduePauseEnabled === true,
    weeklyDueWeekday: weekday != null && weekday >= 0 && weekday <= 6 ? weekday : 1,
    weeklyDueTime: clock(value.weeklyDueTime) ?? "23:59",
    reviewMinutes: int(value.reviewMinutes) ?? 3,
    reviewOpens: clock(value.reviewOpens) ?? "08:00",
    reviewCloses: clock(value.reviewCloses) ?? "17:00",
    missedJobLimit: int(value.missedJobLimit) ?? 3,
    acceptanceSeconds: int(value.acceptanceSeconds) ?? 60,
    demandAlertsPerDay: int(value.demandAlertsPerDay) ?? 2,
  };
}

/* -------------------------------------------------------------------------- */
/* The run                                                                     */

export type SettlementPeriod = {
  /** First day, Manila ("2026-11-24"). */
  start: string;
  /** The day after the last one: the run covers `start` up to, not including, `end`. */
  end: string;
};

export type WeeklySettlement = {
  period: SettlementPeriod;
  cashOrderCount: number;
  /** GRIDGO's fees on the cash orders. */
  cashFeesMinor: number;
  qrOrderCount: number;
  /** The shop's share of its QR orders, before anything is taken out. */
  qrEarningsMinor: number;
  /** The cash fees taken out of the QR share. */
  offsetMinor: number;
  /** What the shop pays GRIDGO; 0 when the QR share covered it. */
  payGridgoMinor: number;
  /** What GRIDGO sends the shop after the offset. */
  payShopMinor: number;
};

/** The shop's entry in GRIDGO's last weekly run, or null. */
export function readWeeklySettlement(value: unknown): WeeklySettlement | null {
  if (!isObject(value) || !isObject(value.period)) return null;
  const start = dayKey(value.period.start);
  const end = dayKey(value.period.end);
  const payGridgoMinor = int(value.payGridgoMinor);
  const offsetMinor = int(value.offsetMinor);
  if (!start || !end || payGridgoMinor == null || offsetMinor == null) return null;
  return {
    period: { start, end },
    cashOrderCount: int(value.cashOrderCount) ?? 0,
    cashFeesMinor: int(value.cashFeesMinor) ?? 0,
    qrOrderCount: int(value.qrOrderCount) ?? 0,
    qrEarningsMinor: int(value.qrEarningsMinor) ?? 0,
    offsetMinor,
    payGridgoMinor,
    payShopMinor: Math.max(0, int(value.amountMinor) ?? 0),
  };
}

/* -------------------------------------------------------------------------- */
/* Dates — Manila, the calendar the week runs on                               */

const MANILA = "Asia/Manila";

function manilaDayKey(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: MANILA }).format(at);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function parts(key: string): { y: number; m: number; d: number; weekday: number } {
  const [y, m, d] = key.split("-").map(Number);
  return { y, m, d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

function addDays(key: string, days: number): string {
  const { y, m, d } = parts(key);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  const a = parts(from);
  const b = parts(to);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

/** "Mon, Dec 1". */
export function shortDate(key: string): string {
  const { m, d, weekday } = parts(key);
  return `${WEEKDAYS[weekday]}, ${MONTHS[m - 1]} ${d}`;
}

/** "week of Nov 24–30", or "week of Nov 24 – Dec 1" across a month. */
export function weekLabel(period: SettlementPeriod): string {
  const first = parts(period.start);
  const last = parts(addDays(period.end, -1));
  return first.m === last.m
    ? `week of ${MONTHS[first.m - 1]} ${first.d}–${last.d}`
    : `week of ${MONTHS[first.m - 1]} ${first.d} – ${MONTHS[last.m - 1]} ${last.d}`;
}

/** "11:59 PM" from "23:59". */
export function clock12(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}

/** "8 AM" from "08:00"; minutes only when there are some. */
function shortClock(hhmm: string): string {
  return clock12(hhmm).replace(":00 ", " ");
}

export type DueState =
  | { kind: "due"; date: string; daysLeft: number }
  | { kind: "overdue"; date: string; daysOverdue: number };

/** Where the shop stands against GRIDGO's deadline. Null without one. */
export function dueState(deadlineAt: string | null, now: Date = new Date()): DueState | null {
  if (!deadlineAt) return null;
  const at = new Date(deadlineAt);
  if (Number.isNaN(at.getTime())) return null;
  const date = manilaDayKey(at);
  const today = manilaDayKey(now);
  if (now.getTime() <= at.getTime()) return { kind: "due", date, daysLeft: Math.max(0, daysBetween(today, date)) };
  return { kind: "overdue", date, daysOverdue: Math.max(1, daysBetween(date, today)) };
}

/** "Due Mon, Dec 1 · 3 days left" / "Overdue 2 days". */
export function dueLine(state: DueState): string {
  if (state.kind === "overdue") {
    return `Overdue ${state.daysOverdue} ${state.daysOverdue === 1 ? "day" : "days"}`;
  }
  const left =
    state.daysLeft === 0 ? "due today" : `${state.daysLeft} ${state.daysLeft === 1 ? "day" : "days"} left`;
  return `Due ${shortDate(state.date)} · ${left}`;
}

/* -------------------------------------------------------------------------- */
/* The words                                                                   */

export type BreakdownRow = { label: string; amount: string; tone: "plain" | "less" };

export type SettlementView = {
  /** "You pay GRIDGO" or "GRIDGO pays you". */
  heading: string;
  amount: string;
  direction: "shop_pays" | "gridgo_pays" | "square";
  rows: BreakdownRow[];
  totalLabel: string;
  total: string;
  explanation: string;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * The card and the breakdown. Every amount is GRIDGO's own: when what is owed
 * includes an earlier unpaid balance, that is a line of its own rather than a
 * sum that does not add up.
 */
export function settlementView(run: WeeklySettlement, payAmountMinor: number | null): SettlementView {
  const fees: BreakdownRow = {
    label: `GRIDGO fees on ${plural(run.cashOrderCount, "cash order")}`,
    amount: formatPhp(run.cashFeesMinor),
    tone: "plain",
  };
  const less: BreakdownRow = {
    label: `Less: your share of ${plural(run.qrOrderCount, "QR order")}`,
    amount: `– ${formatPhp(run.offsetMinor)}`,
    tone: "less",
  };
  const payMinor = payAmountMinor ?? run.payGridgoMinor;
  if (payMinor > 0) {
    const rows = [fees, less];
    const earlier = payMinor - (run.cashFeesMinor - run.offsetMinor);
    if (earlier > 0) rows.push({ label: "Earlier balance", amount: formatPhp(earlier), tone: "plain" });
    return {
      heading: "You pay GRIDGO",
      amount: formatPhp(payMinor),
      direction: "shop_pays",
      rows,
      totalLabel: "You pay",
      total: formatPhp(payMinor),
      explanation:
        "Students paid you cash, including GRIDGO's fee. We take that fee from what we owe you first, so you only pay the rest.",
    };
  }
  const share: BreakdownRow = {
    label: `Your share of ${plural(run.qrOrderCount, "QR order")}`,
    amount: formatPhp(run.qrEarningsMinor),
    tone: "plain",
  };
  const lessFees: BreakdownRow = {
    label: `Less: GRIDGO fees on ${plural(run.cashOrderCount, "cash order")}`,
    amount: `– ${formatPhp(run.offsetMinor)}`,
    tone: "less",
  };
  const square = run.payShopMinor === 0;
  return {
    heading: square ? "Nothing to pay" : "GRIDGO pays you",
    amount: formatPhp(run.payShopMinor),
    direction: square ? "square" : "gridgo_pays",
    rows: [share, lessFees],
    totalLabel: "GRIDGO pays you",
    total: formatPhp(run.payShopMinor),
    explanation:
      "We take GRIDGO's fees on your cash orders out of what we owe you for QR orders, then send you the rest.",
  };
}

/** The open card's note: what happens if the week goes unpaid. Null while the pause is off. */
export function overdueRuleLine(rules: ShopMoneyRules): string | null {
  if (!rules.overduePauseEnabled) return null;
  return `Not paid by ${WEEKDAYS_LONG[rules.weeklyDueWeekday]} ${clock12(rules.weeklyDueTime)} → new orders pause until it's paid. Jobs you already accepted keep going.`;
}

/** The paused card's note: how to get back on the map. */
export function payToReopenLine(rules: ShopMoneyRules): string {
  return `Pay by QR Ph and add the receipt. GRIDGO checks within ${rules.reviewMinutes} min (${shortClock(rules.reviewOpens)}–${shortClock(rules.reviewCloses)}), then you're back on the map.`;
}

/** The red banner over a paused Money. */
export function pausedBanner(amountMinor: number, dueDate: string | null): { title: string; body: string } {
  return {
    title: "New orders paused",
    body: dueDate
      ? `Your ${formatPhp(amountMinor)} was due ${shortDate(dueDate)}. Students can't find you on the map until you pay.`
      : `Your ${formatPhp(amountMinor)} is overdue. Students can't find you on the map until you pay.`,
  };
}

/** The yellow button and the line under it. */
export function payButton(amountMinor: number, gatewayName: string | null): { label: string; hint: string } {
  return {
    label: `Pay ${formatPhp(amountMinor)} by QR Ph`,
    hint: gatewayName ? `Bayri karon · Powered by ${gatewayName}` : "Bayri karon",
  };
}

/** After the receipt is in: when GRIDGO will have checked it. */
export function receiptSentLine(reviewBy: string | null, now: Date = new Date()): string {
  if (!reviewBy || Number.isNaN(Date.parse(reviewBy))) return "Receipt sent. GRIDGO is checking it.";
  const at = new Date(reviewBy);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: MANILA,
    hour: "numeric",
    minute: "2-digit",
  }).format(at);
  const day = manilaDayKey(at) === manilaDayKey(now) ? "" : ` ${shortDate(manilaDayKey(at))},`;
  return `Receipt sent. GRIDGO checks it by${day} ${time}.`;
}

/* -------------------------------------------------------------------------- */
/* The receipt                                                                 */

/** GRIDGO refuses a reference longer than this. */
export const RECEIPT_REFERENCE_MAX = 80;

/** What is wrong with a typed reference, or null when it can be sent. */
export function receiptReferenceIssue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Type the reference number from your receipt.";
  if (trimmed.length > RECEIPT_REFERENCE_MAX) return `Keep it under ${RECEIPT_REFERENCE_MAX} characters.`;
  return null;
}
