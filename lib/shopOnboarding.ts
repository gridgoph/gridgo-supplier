import type { Href } from "expo-router";

import type { PayoutHolder } from "@/lib/api";
import type { GuidedSignup } from "@/lib/guidedSignup";
import { formatPhpShort } from "@/lib/money";
import { stepTarget, type ReadinessStep } from "@/lib/readiness";
import { MANILA_OFFSET_MINUTES, WEEKDAYS } from "@/lib/shopHours";

/**
 * One straight line from "How do you print?" to "You're live!" (report
 * 2EBCAAF0, gridgo-supplier#308, gridgo-api `docs/SHOP_ONBOARDING_API.md`).
 *
 * The only place the line's steps, its own whole-peso prices, its hours and
 * its payout holder are turned into words and into what GRIDGO stores. The
 * screens under `app/(auth)/signup/` and `app/setup*.tsx` draw; this decides.
 *
 * Two rules the screens are built on:
 *
 * - **Whole pesos, the shop's own.** A price is a stepper, never a typed
 *   number, and is sent as minor units divisible by 100. Nothing here
 *   suggests a market price: the hint under the grid is GRIDGO's own
 *   area price guide, or nothing at all.
 * - **"Live" is GRIDGO's word, not ours.** Finishing reports `live`. With the
 *   release switches off (production's default) a finished shop still waits
 *   for Operations, and every screen says that instead of "You're live".
 */

/* --------------------------------------------------------------------------
   The line
   -------------------------------------------------------------------------- */

export const LINE_STEPS = 7;

/** "Step 4 of 7 · Home printer" — the home printer's own pin and pickup steps say whose they are. */
export function lineStepLabel(step: number, homeOnly = false): string {
  return `Step ${step} of ${LINE_STEPS}${homeOnly ? " · Home printer" : ""}`;
}

export type LineRoute =
  | "/(auth)/signup/account"
  | "/(auth)/signup/your-shop"
  | "/(auth)/signup/pin"
  | "/(auth)/signup/pickup"
  | "/(auth)/signup/prints"
  | "/(auth)/signup/hours";

/** Prints saved by this line carry the shop's own prices; older drafts do not. */
export function hasOwnPrices(signup: GuidedSignup | null): boolean {
  return Boolean(signup?.steps.prints?.documents?.pricesMinor);
}

/**
 * Where a signed-in shop picks the line up again, from what GRIDGO saved.
 * `haveContact` is whether this phone still holds a name and mobile to save
 * with the shop step; without them the account step asks again.
 */
export function resumeRoute(
  signup: GuidedSignup | null,
  options: { home: boolean; haveContact: boolean },
): LineRoute {
  const steps = signup?.steps ?? {};
  if (!steps.shop) return options.haveContact ? "/(auth)/signup/your-shop" : "/(auth)/signup/account";
  if (!steps.location) return "/(auth)/signup/pin";
  if (options.home && !steps.pickup) return "/(auth)/signup/pickup";
  if (!hasOwnPrices(signup)) return "/(auth)/signup/prints";
  return "/(auth)/signup/hours";
}

/** Masked for the code screen: "+63 917 *** 4567". */
export function maskedMobile(e164: string): string {
  const digits = e164.replace(/[^0-9]/g, "");
  const local = digits.startsWith("63") ? digits.slice(2) : digits.replace(/^0/, "");
  if (local.length !== 10) return e164;
  return `+63 ${local.slice(0, 3)} *** ${local.slice(6)}`;
}

/* --------------------------------------------------------------------------
   Step 5: the shop's own document prices
   -------------------------------------------------------------------------- */

export type Tier = "bw" | "light" | "full";
export type PriceRow = "a4" | "long" | "a3";
export type TierPrices = Record<Tier, number>;

/** Whole pesos, as the steppers hold them. A3 is null until the shop turns it on. */
export type PriceGrid = { a4: TierPrices; long: TierPrices; a3: TierPrices | null };

export const TIERS: readonly { value: Tier; label: string }[] = [
  { value: "bw", label: "B&W" },
  { value: "light", label: "Light colour ≤25%" },
  { value: "full", label: "Full colour" },
];

export const PRICE_ROWS: readonly { value: PriceRow; label: string }[] = [
  { value: "a4", label: "A4 · Short" },
  { value: "long", label: "Long" },
  { value: "a3", label: "A3" },
];

/** Where the steppers start. The shop moves them; nothing is sent until Continue. */
export const STARTING_PRICES: PriceGrid = {
  a4: { bw: 3, light: 5, full: 8 },
  long: { bw: 4, light: 6, full: 10 },
  a3: null,
};

export const STARTING_A3: TierPrices = { bw: 10, light: 15, full: 20 };

export const MIN_PESOS = 1;
export const MAX_PESOS = 999;

/** One tap of − or +, held inside whole pesos. */
export function stepPrice(value: number, delta: 1 | -1): number {
  return Math.min(MAX_PESOS, Math.max(MIN_PESOS, Math.round(value) + delta));
}

function pesosOf(minor: unknown): number | null {
  return typeof minor === "number" && Number.isSafeInteger(minor) && minor > 0 && minor % 100 === 0
    ? minor / 100
    : null;
}

function tierFrom(raw: unknown, fallback: TierPrices): TierPrices {
  const row = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    bw: pesosOf(row.bw) ?? fallback.bw,
    light: pesosOf(row.light) ?? fallback.light,
    full: pesosOf(row.full) ?? fallback.full,
  };
}

/** Saved prices back onto the steppers, for a shop resuming the line. */
export function priceGridFrom(signup: GuidedSignup | null): PriceGrid {
  const saved = signup?.steps.prints?.documents?.pricesMinor as Record<string, unknown> | undefined;
  if (!saved) return STARTING_PRICES;
  return {
    a4: tierFrom(saved.a4 ?? saved.short, STARTING_PRICES.a4),
    long: tierFrom(saved.long, STARTING_PRICES.long),
    a3: saved.a3 ? tierFrom(saved.a3, STARTING_A3) : null,
  };
}

function minorOf(prices: TierPrices): Record<Tier, number> {
  return { bw: prices.bw * 100, light: prices.light * 100, full: prices.full * 100 };
}

/**
 * The `prints` step as GRIDGO takes it: documents only, Short and A4 at the
 * one "A4 · Short" price, Long, and A3 when the shop prints it. All three
 * tiers are always present, so both colours are always offered.
 */
export function printsStepValue(grid: PriceGrid, home: boolean): Record<string, unknown> {
  const a3 = home ? null : grid.a3;
  const papers = ["short", "a4", "long", ...(a3 ? ["a3"] : [])];
  const pricesMinor: Record<string, Record<Tier, number>> = {
    short: minorOf(grid.a4),
    a4: minorOf(grid.a4),
    long: minorOf(grid.long),
  };
  if (a3) pricesMinor.a3 = minorOf(a3);
  return {
    groups: ["documents"],
    documents: { papers, colours: ["bw", "colour"], duplex: true, pricesMinor, finishing: {} },
  };
}

export type AreaPriceGuide = {
  name: string;
  ranges: { paper: string; tier: string; minMinor: number; maxMinor: number }[];
};

/** GRIDGO's nearby guides, nearest first. Anything malformed is dropped, never repaired. */
export function readAreaGuides(raw: unknown): AreaPriceGuide[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry): AreaPriceGuide[] => {
    if (!entry || typeof entry !== "object") return [];
    const row = entry as Record<string, unknown>;
    if (typeof row.name !== "string" || !row.name.trim() || !Array.isArray(row.ranges)) return [];
    const ranges = row.ranges.flatMap((range) => {
      if (!range || typeof range !== "object") return [];
      const r = range as Record<string, unknown>;
      const min = pesosOf(r.minMinor);
      const max = pesosOf(r.maxMinor);
      if (typeof r.paper !== "string" || typeof r.tier !== "string" || min == null || max == null) return [];
      return [{ paper: r.paper, tier: r.tier, minMinor: min * 100, maxMinor: max * 100 }];
    });
    return ranges.length ? [{ name: row.name.trim(), ranges }] : [];
  });
}

/**
 * "Most shops near <area> charge ₱2–₱4 B&W." from the nearest guide with an
 * A4 or Short B&W range, or null: with no guide configured there is no
 * market figure to show, and none is made up.
 */
export function areaHint(guides: AreaPriceGuide[]): string | null {
  for (const guide of guides) {
    const range = guide.ranges.find((r) => (r.paper === "a4" || r.paper === "short") && r.tier === "bw");
    if (!range) continue;
    const low = formatPhpShort(range.minMinor);
    const high = formatPhpShort(range.maxMinor);
    const span = low === high ? low : `${low}–${high}`;
    return `Most shops near ${guide.name} charge ${span} B&W.`;
  }
  return null;
}

export const COLOUR_LINE = "GRIDGO reads each page's colour and uses the right price.";

/** The line under the price card, true for either release setting. */
export function readyLine(autoApprove: boolean): string {
  return autoApprove
    ? "Ready to take orders as soon as you finish. No listing to make."
    : "No listing to make. GRIDGO checks your shop, then you're ready to take orders.";
}

/* --------------------------------------------------------------------------
   Step 6: hours
   -------------------------------------------------------------------------- */

export type HoursDraft = { days: number[]; opensMinute: number; closesMinute: number };

export const STARTING_HOURS: HoursDraft = { days: [1, 2, 3, 4, 5, 6], opensMinute: 8 * 60, closesMinute: 17 * 60 };

export function toggleDay(draft: HoursDraft, weekday: number): HoursDraft {
  const days = draft.days.includes(weekday)
    ? draft.days.filter((day) => day !== weekday)
    : [...draft.days, weekday];
  return { ...draft, days };
}

export function hoursProblem(draft: HoursDraft): string | null {
  if (!draft.days.length) return "Pick at least one day you open.";
  if (draft.closesMinute <= draft.opensMinute) return "Closing time must be after opening time.";
  return null;
}

/** GRIDGO's weekly schedule, on Manila time. */
export function scheduleValue(draft: HoursDraft): { utcOffsetMinutes: number; week: { weekday: number; opensMinute: number; closesMinute: number }[] } {
  const order = WEEKDAYS.map((day) => day.weekday);
  return {
    utcOffsetMinutes: MANILA_OFFSET_MINUTES,
    week: [...draft.days]
      .sort((a, b) => order.indexOf(a) - order.indexOf(b))
      .map((weekday) => ({ weekday, opensMinute: draft.opensMinute, closesMinute: draft.closesMinute })),
  };
}

/** A saved schedule back onto the screen. Uneven days take the first day's hours. */
export function hoursDraftFrom(raw: unknown): HoursDraft {
  const schedule = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const week = Array.isArray(schedule?.week) ? schedule.week : [];
  const windows = week.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const w = entry as Record<string, unknown>;
    return Number.isInteger(w.weekday) && Number.isInteger(w.opensMinute) && Number.isInteger(w.closesMinute)
      ? [{ weekday: w.weekday as number, opensMinute: w.opensMinute as number, closesMinute: w.closesMinute as number }]
      : [];
  });
  if (!windows.length) return STARTING_HOURS;
  return {
    days: [...new Set(windows.map((w) => w.weekday))],
    opensMinute: windows[0].opensMinute,
    closesMinute: windows[0].closesMinute,
  };
}

/** "8 AM", "8:30 AM", "12 PM". */
export function clockLabel(minute: number): string {
  const hour24 = Math.floor(minute / 60) % 24;
  const mins = minute % 60;
  const suffix = hour24 < 12 ? "AM" : "PM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return mins ? `${hour12}:${String(mins).padStart(2, "0")} ${suffix}` : `${hour12} ${suffix}`;
}

/** "8:00 AM" — the time fields always show minutes. */
export function fieldClockLabel(minute: number): string {
  const hour24 = Math.floor(minute / 60) % 24;
  const suffix = hour24 < 12 ? "AM" : "PM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute % 60).padStart(2, "0")} ${suffix}`;
}

/** "Mon–Sat, 8 AM–5 PM", runs of days joined, in the order a shop reads a week. */
export function hoursSummary(draft: HoursDraft): string {
  const order = WEEKDAYS.map((day) => day.weekday);
  const positions = draft.days.map((day) => order.indexOf(day)).filter((p) => p >= 0).sort((a, b) => a - b);
  const runs: number[][] = [];
  for (const position of positions) {
    const last = runs[runs.length - 1];
    if (last && last[last.length - 1] === position - 1) last.push(position);
    else runs.push([position]);
  }
  const days = runs
    .map((run) => {
      const first = WEEKDAYS[run[0]].short;
      const end = WEEKDAYS[run[run.length - 1]].short;
      return run.length === 1 ? first : run.length === 2 ? `${first}, ${end}` : `${first}–${end}`;
    })
    .join(", ");
  return `${days}, ${clockLabel(draft.opensMinute)}–${clockLabel(draft.closesMinute)}`;
}

/* --------------------------------------------------------------------------
   Step 4.1: a home printer's pickup point
   -------------------------------------------------------------------------- */

export type PickupMode = "gate" | "guardhouse" | "landmark" | "delivery_only";

export const PICKUP_MODES: readonly { value: PickupMode; label: string; detail: string }[] = [
  { value: "gate", label: "My gate", detail: "Students come to your gate" },
  { value: "guardhouse", label: "Guardhouse or subdivision entrance", detail: "They never reach your street" },
  { value: "landmark", label: "A landmark nearby", detail: "Sari-sari store, waiting shed, chapel" },
  { value: "delivery_only", label: "Delivery only", detail: "No pickup. A rider collects it" },
];

export const PICKUP_PRIVACY_NOTE =
  "Only the student you accept sees this point, and only until pickup. Everyone else sees your barangay. Home printers take QR Ph only, orders up to ₱300.";

type Point = { lat: number; lng: number };

/** Straight-line metres between two pins, rounded to the nearest 10. */
export function metresApart(a: Point, b: Point): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round((2 * 6371000 * Math.asin(Math.sqrt(h))) / 10) * 10;
}

/** GRIDGO's `pickup` step. The description is the place the shop chose, in its own words on screen. */
export function pickupStepValue(
  mode: PickupMode,
  point: Point | null,
  wordings: { pickup: string; privacy: string },
): Record<string, unknown> | null {
  const privacyAgreement = { accepted: true, wording: wordings.privacy };
  if (mode === "delivery_only") return { mode, privacyAgreement };
  if (!point || !wordings.pickup) return null;
  const label = PICKUP_MODES.find((option) => option.value === mode)?.label ?? "Pickup point";
  return {
    mode,
    point: { lat: point.lat, lng: point.lng },
    description: label,
    consent: { accepted: true, wording: wordings.pickup },
    privacyAgreement,
  };
}

/* --------------------------------------------------------------------------
   Step 7: whose QR
   -------------------------------------------------------------------------- */

export const QR_HOLDERS: readonly { value: Extract<PayoutHolder, "mine" | "family" | "business">; label: string; local: string }[] = [
  { value: "mine", label: "Mine", local: "Ako" },
  { value: "family", label: "Family", local: "Pamilya" },
  { value: "business", label: "Business", local: "Negosyo" },
];

/** "M*** S." — the name on the QR, as much as the card shows. */
export function maskedName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  const [first, ...rest] = words;
  const last = rest[rest.length - 1];
  return `${first.charAt(0).toUpperCase()}***${last ? ` ${last.charAt(0).toUpperCase()}.` : ""}`;
}

/** "0917 *** 4567". Anything that is not a mobile is left out rather than guessed at. */
export function maskedNumber(value: string | null | undefined): string | null {
  const digits = (value ?? "").replace(/[^0-9]/g, "");
  const local = digits.startsWith("63") ? digits.slice(2) : digits.replace(/^0/, "");
  if (local.length !== 10) return null;
  return `0${local.slice(0, 3)} *** ${local.slice(6)}`;
}

/* --------------------------------------------------------------------------
   Step 8: the finish
   -------------------------------------------------------------------------- */

export type FinishCopy = { badge: string; title: string; lede: string; mapLine: string };

/**
 * GRIDGO said whether the shop is live. Production's default (switches off)
 * finishes the setup without publishing it, and the screen says so.
 */
export function finishCopy(shopName: string, live: boolean): FinishCopy {
  const name = shopName.trim() || "Your shop";
  return live
    ? {
        badge: "All set",
        title: "You're live!",
        lede: `${name} is on the student map. Orders will ring here.`,
        mapLine: "Students near you can see this now",
      }
    : {
        badge: "All set",
        title: "You're all set!",
        lede: `GRIDGO checks your shop, then ${name} goes on the student map. Orders will ring here.`,
        mapLine: "Students see this once GRIDGO checks your shop",
      };
}

export function finishChecklist(hours: string | null): string[] {
  return [
    "Account and shop",
    "Pin on the map",
    "Document printing · Express",
    hours ? `Hours · ${hours}` : "Hours",
    "Payout QR",
  ];
}

/** "Verify your business permit within 30 days to remove the ₱5,000 payout limit." */
export function verifyNote(
  verification: { verified: boolean; daysLeft: number; payoutCapMinor: number } | null | undefined,
): string | null {
  if (!verification || verification.verified || verification.payoutCapMinor <= 0) return null;
  const days = Math.max(1, Math.round(verification.daysLeft));
  return `Verify your business permit within ${days} ${days === 1 ? "day" : "days"} to remove the ${formatPhpShort(verification.payoutCapMinor)} payout limit.`;
}

/* --------------------------------------------------------------------------
   Older shops: one missing thing at a time on Home
   -------------------------------------------------------------------------- */

export type NextItem = {
  code: string;
  title: string;
  body: string;
  /** Bisaya, under the body. */
  local: string | null;
  action: string;
  href: Href;
};

const KNOWN: Record<string, Omit<NextItem, "code">> = {
  payout_qr: {
    title: "Add your payout QR",
    body: "This is where GRIDGO sends your earnings from QR orders. Any e-wallet or bank QR works.",
    local: "Idugang ang QR nga padalhan sa imong kita.",
    action: "Add QR now · 1 min",
    href: { pathname: "/payout-account", params: { setup: "1" } },
  },
  shop_hours: {
    title: "Set your opening hours",
    body: "Students only see you as open during these hours.",
    local: "Ibutang ang oras sa imong tindahan.",
    action: "Set hours now · 1 min",
    href: "/shop-hours",
  },
  shop_name: {
    title: "Add your shop name",
    body: "This is the name students see on the map.",
    local: "Ibutang ang ngalan sa imong tindahan.",
    action: "Add name now · 1 min",
    href: "/shop-details",
  },
  shop_location: {
    title: "Pin your shop",
    body: "Students find you by this pin. Put it on your door.",
    local: "Ibutang ang pin sa imong tindahan.",
    action: "Pin it now · 1 min",
    href: "/shop-location",
  },
};

/**
 * What the Home pop-up says for GRIDGO's next missing item, or null when the
 * shop cannot fix it from the phone (Operations' review, a closed shop) —
 * a pop-up with no way forward teaches a shop to dismiss the next one.
 */
export function nextItem(step: ReadinessStep | null): NextItem | null {
  if (!step) return null;
  const known = KNOWN[step.code];
  if (known) return { code: step.code, ...known };
  const target = stepTarget(step);
  if (!target || target.href === "/chat") return null;
  return { code: step.code, title: step.message, body: "", local: null, action: target.label, href: target.href };
}

/** "1 of 3 to show up on the map". */
export function nextItemCount(remaining: number): string {
  return `1 of ${Math.max(1, remaining)} to show up on the map`;
}
