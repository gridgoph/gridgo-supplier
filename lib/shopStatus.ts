import { dayKeyDateLabel } from "@/lib/day";
import { EXPRESS_NO_PRODUCT_LABEL, type ExpressReach } from "@/lib/expressReach";
import {
  manilaClock,
  normalizeShopHours,
  openingLabel,
  timeLabel,
  WEEKDAYS,
  type DayHours,
  type ShopHours,
} from "@/lib/shopHours";

/**
 * The shop's status as My shop and the status sheet show it
 * (gridgo-api `docs/EXPRESS_API.md#my-shop-status-and-night-documents`,
 * gridgo-supplier#267).
 *
 * The only place `GET /me/shop-status` is read and its fields become words:
 * the open/closed sign, the chips under the shop's name, the To do status pill
 * and the sheet. Whether the shop is open is GRIDGO's answer (`isOpenNow`,
 * which already counts a night window); the phone never works it out from the
 * hours. A pause or a manual closure closes the night window too.
 */

export type NightJobs = "off" | "until_21" | "until_23" | "all_night";
export type PauseChoice = "one_hour" | "today";

export type NightWindow = { night: string; startsAt: string; endsAt: string };

export type ShopStatusRecord = {
  /** Shared with shop hours and the shop profile; a stale one is refused. */
  version: number;
  hours: ShopHours | null;
  /** Today's opening windows in Manila minutes; empty on a closed day. */
  todayHours: DayHours[];
  isOpenNow: boolean;
  nextOpeningAt: string | null;
  temporarilyClosed: boolean;
  expressEnabled: boolean;
  nightJobs: NightJobs;
  /** The night window running right now, or null. */
  nightWindow: NightWindow | null;
  printerDemandPings: boolean;
  /** Whether the server included `printerDemandPings` in the status response. */
  hasPrinterDemandPings: boolean;
  /** Live Clients waiting alerts after 9 PM. Null when `clientsWaiting` is off or on an older server. */
  clientsWaitingNight: boolean | null;
  /** Clients can knock after 9 PM. Null when `knock` is off or on an older server. */
  nightKnocks: boolean | null;
  /** Null when there is no pause, or it has run out. */
  pausedUntil: string | null;
  /** New orders paused for an overdue weekly settlement (report 8CBA54AF). */
  moneyPaused: boolean;
  /** Missed Express jobs and this week's accept rate. Null on an older API. */
  performance: ShopPerformance | null;
  /** The end of an "Open for a while", or null. */
  openUntil: string | null;
  /** The owner's "Open for a while" choices, in minutes; empty on an older API. */
  openMinutes: number[];
  /** Whether "Until 12 AM" is offered. */
  openUntilMidnight: boolean;
};

export type MissedJob = {
  orderId: string;
  /** When the offer ran out with no answer. */
  at: string;
  /** GRIDGO sent the job to another shop. */
  rerouted: boolean;
};

export type ShopPerformance = {
  consecutiveMisses: number;
  /** New jobs are paused until the owner answers. */
  paused: boolean;
  missedToday: MissedJob[];
  /** This Manila week's answered offers. */
  acceptance: { offered: number; accepted: number; declined: number; timedOut: number; rate: number | null };
};

export type ShopStatusPatch = {
  temporarilyClosed?: boolean;
  expressEnabled?: boolean;
  nightJobs?: NightJobs;
  printerDemandPings?: boolean;
  clientsWaitingNight?: boolean;
  nightKnocks?: boolean;
  /** Null resumes a paused shop. */
  pause?: PauseChoice | null;
  /** The owner's answer to a missed-job pause. */
  missedJobs?: "resume" | "closed_today";
  /** Open for a while: minutes from `openMinutes`, or until midnight. */
  openFor?: number | "midnight";
};

const NIGHT_MODES: readonly NightJobs[] = ["off", "until_21", "until_23", "all_night"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function minuteOf(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1440 ? value : null;
}

function isoOf(value: unknown): string | null {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}

/** GRIDGO's answer, read defensively. Null when it is not a shop-status answer. */
export function normalizeShopStatus(raw: unknown): ShopStatusRecord | null {
  if (!isRecord(raw) || !Number.isInteger(raw.version)) return null;
  const hours = normalizeShopHours({ hours: raw.hours });
  const todayHours: DayHours[] = [];
  for (const row of Array.isArray(raw.todayHours) ? raw.todayHours : []) {
    if (!isRecord(row)) continue;
    const opensMinute = minuteOf(row.opensMinute);
    const closesMinute = minuteOf(row.closesMinute);
    if (opensMinute != null && closesMinute != null) todayHours.push({ opensMinute, closesMinute });
  }
  const night = isRecord(raw.nightWindow) ? raw.nightWindow : null;
  const startsAt = isoOf(night?.startsAt);
  const endsAt = isoOf(night?.endsAt);
  return {
    version: raw.version as number,
    hours,
    todayHours,
    isOpenNow: raw.isOpenNow === true,
    nextOpeningAt: isoOf(raw.nextOpeningAt),
    temporarilyClosed: hours?.temporarilyClosed === true,
    expressEnabled: raw.expressEnabled !== false,
    nightJobs: NIGHT_MODES.includes(raw.nightJobs as NightJobs) ? (raw.nightJobs as NightJobs) : "off",
    nightWindow:
      night && startsAt && endsAt && typeof night.night === "string"
        ? { night: night.night, startsAt, endsAt }
        : null,
    printerDemandPings: raw.printerDemandPings === true,
    hasPrinterDemandPings: typeof raw.printerDemandPings === "boolean",
    clientsWaitingNight: typeof raw.clientsWaitingNight === "boolean" ? raw.clientsWaitingNight : null,
    nightKnocks: typeof raw.nightKnocks === "boolean" ? raw.nightKnocks : null,
    pausedUntil: isoOf(raw.pausedUntil),
    moneyPaused: raw.moneyPaused === true,
    performance: normalizePerformance(raw.performance),
    openUntil: isoOf(raw.openUntil),
    openMinutes: openMinutesOf(raw.openOptions),
    openUntilMidnight: isRecord(raw.openOptions) && raw.openOptions.midnight === true,
  };
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

function openMinutesOf(value: unknown): number[] {
  if (!isRecord(value) || !Array.isArray(value.minutes)) return [];
  return value.minutes.filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n > 0);
}

function normalizePerformance(raw: unknown): ShopPerformance | null {
  if (!isRecord(raw)) return null;
  const acceptance = isRecord(raw.acceptance) ? raw.acceptance : {};
  const rate = typeof acceptance.rate === "number" && acceptance.rate >= 0 && acceptance.rate <= 1 ? acceptance.rate : null;
  const missedToday: MissedJob[] = [];
  for (const row of Array.isArray(raw.missedToday) ? raw.missedToday : []) {
    if (!isRecord(row) || typeof row.orderId !== "string") continue;
    const at = isoOf(row.at);
    if (at) missedToday.push({ orderId: row.orderId, at, rerouted: row.rerouted === true });
  }
  return {
    consecutiveMisses: count(raw.consecutiveMisses),
    paused: raw.paused === true,
    missedToday: missedToday.sort((a, b) => a.at.localeCompare(b.at)),
    acceptance: {
      offered: count(acceptance.offered),
      accepted: count(acceptance.accepted),
      declined: count(acceptance.declined),
      timedOut: count(acceptance.timedOut),
      rate,
    },
  };
}

/** Whether new jobs are paused for missed jobs and wait on the owner's answer. */
export function missedJobsPaused(status: ShopStatusRecord | null): boolean {
  return status?.performance?.paused === true;
}

/* ------------------------------------------------------------------ words */

/** The night-jobs choices, in the order the sheet draws them. */
export const NIGHT_CHOICES: readonly { value: NightJobs; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "until_21", label: "9 PM" },
  { value: "until_23", label: "11 PM" },
  { value: "all_night", label: "All night" },
];

/** The pause choices, in the order the sheet draws them. */
export const PAUSE_CHOICES: readonly { value: PauseChoice; label: string }[] = [
  { value: "one_hour", label: "1 hour" },
  { value: "today", label: "Rest of today" },
];

/** The chip under the shop's name. Null while night jobs are off. */
export function nightChipLabel(mode: NightJobs): string | null {
  if (mode === "until_21") return "Night until 9 PM";
  if (mode === "until_23") return "Night until 11 PM";
  if (mode === "all_night") return "Night: all night";
  return null;
}

/** "8 AM", "5:30 PM": the short form a sign has room for. */
export function shortTime(minute: number): string {
  return timeLabel(minute).replace(":00 ", " ");
}

function manilaTime(iso: string): string {
  return shortTime(Math.floor(manilaClock(new Date(iso)).minute));
}

/** Whether a pause is still running at `now`. */
export function isPaused(status: Pick<ShopStatusRecord, "pausedUntil">, now: Date): boolean {
  return status.pausedUntil != null && Date.parse(status.pausedUntil) > now.getTime();
}

/** "Paused until 3:40 PM", or "Paused for the rest of today" when it runs to midnight. */
export function pauseLine(pausedUntil: string, now: Date): string {
  const until = manilaClock(new Date(pausedUntil));
  const today = manilaClock(now).dayKey;
  if (Math.floor(until.minute) === 0 && until.dayKey !== today) return "Paused for the rest of today";
  if (until.dayKey !== today) return `Paused until ${dayKeyDateLabel(until.dayKey)}, ${manilaTime(pausedUntil)}`;
  return `Paused until ${manilaTime(pausedUntil)}`;
}

/** What tapping the sign does. Staff never get a tap. */
export type SignAction = "close" | "open" | "resume" | "hours";

export type Sign = {
  open: boolean;
  /** The sign's one word. */
  word: "OPEN" | "CLOSED";
  /** Today's hours, the night window, or when it opens next. */
  line: string;
  action: SignAction;
  /** What the tap does, for screen readers and the caption under the sign. */
  actionLabel: string;
};

/** Today's hours as one range: "8 AM – 6 PM". Null on a closed day. */
export function todayRange(todayHours: DayHours[]): string | null {
  if (!todayHours.length) return null;
  const opens = Math.min(...todayHours.map((w) => w.opensMinute));
  const closes = Math.max(...todayHours.map((w) => w.closesMinute));
  return `${shortTime(opens)} – ${shortTime(closes)}`;
}

/** The hanging sign: open or closed, and the one line that goes under it. */
export function signOf(status: ShopStatusRecord, now: Date): Sign {
  if (isPaused(status, now)) {
    return {
      open: false,
      word: "CLOSED",
      line: pauseLine(status.pausedUntil as string, now),
      action: "resume",
      actionLabel: "Resume now",
    };
  }
  if (status.temporarilyClosed) {
    return {
      open: false,
      word: "CLOSED",
      line: "Closed until you open it",
      action: "open",
      actionLabel: "Open the shop",
    };
  }
  if (status.isOpenNow) {
    const line = status.nightWindow
      ? `Night jobs until ${manilaTime(status.nightWindow.endsAt)}`
      : (todayRange(status.todayHours) ?? "Open now");
    return { open: true, word: "OPEN", line, action: "close", actionLabel: "Close the shop" };
  }
  const next = status.nextOpeningAt ? openingLabel(status.nextOpeningAt, now) : null;
  return {
    open: false,
    word: "CLOSED",
    line: next ? `Opens ${next.replace(/:00 /, " ")}` : "No opening time set",
    action: "hours",
    actionLabel: "Change your hours",
  };
}

/**
 * The To do status pill: a few words saying what clients can reach right now.
 * "Paused" and "Closed" win, because nothing else matters while they hold.
 */
export function statusPillLabel(status: ShopStatusRecord, now: Date, reach?: ExpressReach): string {
  if (isPaused(status, now) || status.moneyPaused || missedJobsPaused(status)) return "Paused";
  if (status.temporarilyClosed) return "Closed";
  // "Express on" with no product taking it is the state that sent no job (UX review S-02).
  if (expressStalled(status, reach)) return EXPRESS_NO_PRODUCT_LABEL;
  const express = status.expressEnabled ? "Express on" : "Express off";
  const night = status.nightJobs === "off" ? null : nightChipLabel(status.nightJobs)?.replace("Night: ", "Night ");
  return night ? `${express} · ${night.toLowerCase()}` : express;
}

/** Express is switched on for the shop, but no product takes it. */
export function expressStalled(status: Pick<ShopStatusRecord, "expressEnabled">, reach?: ExpressReach): boolean {
  return status.expressEnabled && reach?.kind === "no_product";
}

/** The sentence said after a change lands, so the shop knows it took. */
export function changeSentence(patch: ShopStatusPatch): string {
  if (patch.temporarilyClosed === true) return "Your shop is closed. No new jobs until you open it.";
  if (patch.temporarilyClosed === false) return "Your shop is open again.";
  if (patch.expressEnabled === true) return "Express is on. Clients can send you Express documents.";
  if (patch.expressEnabled === false) return "Express is off. Clients cannot send you Express jobs.";
  if (patch.nightJobs === "off") return "Night jobs are off.";
  if (patch.nightJobs) {
    const label = NIGHT_CHOICES.find((c) => c.value === patch.nightJobs)?.label ?? "";
    return patch.nightJobs === "all_night"
      ? "Night jobs are on all night, after your closing time."
      : `Night jobs are on until ${label}, after your closing time.`;
  }
  if (patch.printerDemandPings === true) return "You will get alerts when clients near you are waiting to print.";
  if (patch.printerDemandPings === false) return "Clients waiting alerts are off.";
  if (patch.clientsWaitingNight === true) return "Night pings are on for clients waiting after 9 PM.";
  if (patch.clientsWaitingNight === false) return "Night pings are off after 9 PM.";
  if (patch.nightKnocks === true) return "Night knocks are on. Clients can knock after 9 PM.";
  if (patch.nightKnocks === false) return "Night knocks are off after 9 PM.";
  if (patch.pause === "one_hour") return "Paused for 1 hour. Jobs you already have still finish.";
  if (patch.pause === "today") return "Paused for the rest of today. Jobs you already have still finish.";
  if (patch.pause === null) return "Your shop is taking jobs again.";
  if (patch.missedJobs === "resume") return "You're back. New orders can reach you again.";
  if (patch.missedJobs === "closed_today") return "Your shop stays closed for today. Jobs you already have still finish.";
  if (patch.openFor === "midnight") return "Your shop is open until 12 AM.";
  if (typeof patch.openFor === "number") return `Your shop is open for ${openChoiceLabel(patch.openFor)}.`;
  return "Saved.";
}

/** "30 min", "1 hour", "2 hours", "1 hr 30 min". */
export function openChoiceLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!rest) return hours === 1 ? "1 hour" : `${hours} hours`;
  return `${hours} hr ${rest} min`;
}

/* ----------------------------------------------------- status row & alerts */

export type ShopStatusSummary = {
  open: boolean;
  /** "Open now" or "Closed now". */
  label: string;
  /** Right-aligned opening or closing detail, e.g. "Opens Mon 8:00 AM". Null when unknown. */
  detail: string | null;
};

function positiveInt(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : null;
}

/**
 * "Opens Mon 8:00 AM", "Opens today 8:00 AM", or "Opens Mon 21 Dec 8:00 AM"
 * for a closure more than a week away. Null for an unreadable timestamp.
 */
export function nextOpeningRowLabel(iso: string | null, now: Date): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const when = manilaClock(at);
  const today = manilaClock(now).dayKey;
  const clock = timeLabel(Math.floor(when.minute));
  if (when.dayKey === today) return `Opens today ${clock}`;
  const daysAway = Math.round(
    (Date.parse(`${when.dayKey}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
  );
  if (daysAway >= 1 && daysAway <= 6) {
    const day = WEEKDAYS.find((entry) => entry.weekday === when.weekday)?.short;
    if (day) return `Opens ${day} ${clock}`;
  }
  const date = dayKeyDateLabel(when.dayKey);
  return date ? `Opens ${date} ${clock}` : `Opens ${clock}`;
}

/** The status row at the top of the Shop status sheet (report 4216B944 screen 7). */
export function statusSummaryRow(status: ShopStatusRecord, now: Date): ShopStatusSummary {
  if (isPaused(status, now) && status.pausedUntil) {
    return { open: false, label: "Closed now", detail: pauseLine(status.pausedUntil, now) };
  }
  if (status.temporarilyClosed) {
    return { open: false, label: "Closed now", detail: "Closed until you open it" };
  }
  if (status.isOpenNow) {
    const detail =
      status.openUntil && Date.parse(status.openUntil) > now.getTime()
        ? `Until ${timeLabel(Math.floor(manilaClock(new Date(status.openUntil)).minute))}`
        : status.nightWindow
          ? `Night until ${manilaTime(status.nightWindow.endsAt)}`
          : todayRange(status.todayHours);
    return { open: true, label: "Open now", detail };
  }
  return { open: false, label: "Closed now", detail: nextOpeningRowLabel(status.nextOpeningAt, now) };
}

export type DemandAlertLimits = {
  alertsPerDay: number | null;
  radiusMeters: number | null;
};

/** Read `GET /settings` `shopMoney` limits for the Clients waiting note; never hard-coded. */
export function readDemandAlertLimits(settings: unknown): DemandAlertLimits {
  const shopMoney = isRecord(settings) && isRecord(settings.shopMoney) ? settings.shopMoney : null;
  return {
    alertsPerDay: positiveInt(shopMoney?.demandAlertsPerDay),
    radiusMeters: positiveInt(shopMoney?.demandRadiusMeters),
  };
}

function demandRadiusLabel(meters: number): string {
  const safe = Math.max(1, Math.round(meters));
  if (safe < 1000) return `${safe} m`;
  return `${String(Math.round(safe / 100) / 10).replace(/\.0$/, "")} km`;
}

/**
 * The settings-driven note under the NOTIFICATIONS switches (report 4216B944 screen 7).
 * Uses only the numbers returned by the server and degrades cleanly when absent.
 */
export function demandAlertsNote(limits: DemandAlertLimits | null): string {
  const tail = "Turning this off means you won't know when clients are waiting.";
  const perDay = limits?.alertsPerDay ?? null;
  const radius = limits?.radiusMeters != null ? demandRadiusLabel(limits.radiusMeters) : null;
  const countPart = perDay != null ? `At most ${perDay} ${perDay === 1 ? "ping" : "pings"} a day` : null;
  if (countPart && radius) return `${countPart}, only for clients within ${radius}. ${tail}`;
  if (countPart) return `${countPart}. ${tail}`;
  if (radius) return `Only for clients within ${radius}. ${tail}`;
  return tail;
}
