import type { Settings, ShopKnock, ShopKnockItem } from "@/lib/api";
import { formatPhpShort } from "@/lib/money";

/**
 * Knock (gridgo-api `docs/EXPRESS_API.md#knock-a-closed-shop`, api#583 piece A1).
 *
 * A client asked this shop, while it is closed, to take one Express job. The
 * shop gets one alert with See the job and Not today; See the job opens
 * "Can you take this job?" (`app/knock/[id].tsx`), and Yes opens the normal
 * Express minute (`app/express-offer.tsx`) for this shop only.
 *
 * Pure: what the knock says. Nothing a knock carries names the client — no
 * name, phone, place or file — and nothing here may add one. The owner and
 * every staff member with job alerts on receive it and may answer it, and all
 * of them see the price (CEO answer Q1 B).
 *
 * With GRIDGO's `knock` switch off, or an older GRIDGO, no `express_knock`
 * notice is ever written and every route answers `404`: no knock surface
 * appears and nothing else changes.
 */
export const KNOCK_TYPE = "express_knock";

export function knockOn(settings: Settings): boolean {
  return settings.knock?.enabled === true;
}

/** The server count can include more waiting Knocks than fit on the first page. */
export function waitingKnocks({ knocks, count }: { knocks: ShopKnock[]; count: number }, now: Date) {
  return Math.max(0, count - knocks.length) + knocks.filter(item => knockState(item, now) === "waiting").length;
}

/** The push buttons GRIDGO names with `category` on a single-knock notice. */
export const KNOCK_CATEGORY = "gridgo_express_knock";
export const KNOCK_SEE_ACTION = "knock_see";
export const KNOCK_NOT_TODAY_ACTION = "knock_not_today";

/** Several unanswered knocks arrive as one counted notice with no buttons. */
export const KNOCKS_ROUTE = "/knocks";

export function knockPath(id: string, said?: "not_today"): string {
  return `/knock/${encodeURIComponent(id)}${said ? `?said=${said}` : ""}`;
}

/** Where a knock notice opens: its job when it names one, else the list of waiting knocks. */
export function knockTarget(notice: { knockId?: string | null }): string {
  return notice.knockId ? knockPath(notice.knockId) : KNOCKS_ROUTE;
}

/** What the screen says about one knock. `closed` is a knock GRIDGO no longer shows. */
export type KnockState = "waiting" | "accepted" | "declined" | "expired" | "withdrawn" | "closed";

/** The knock as of the phone clock: a waiting knock past its end is expired before GRIDGO's sweep. */
export function knockState(knock: Pick<ShopKnock, "status" | "expiresAt"> | null, now: Date): KnockState {
  if (!knock) return "closed";
  if (knock.status === "waiting") {
    const end = Date.parse(knock.expiresAt ?? "");
    return Number.isFinite(end) && end <= now.getTime() ? "expired" : "waiting";
  }
  if (knock.status === "accepted" || knock.status === "declined" || knock.status === "expired" || knock.status === "withdrawn") {
    return knock.status;
  }
  return "closed";
}

/** Whole minutes left to answer, counted up so "1 min" is the last minute. */
export function minutesLeft(knock: Pick<ShopKnock, "expiresAt">, now: Date): number {
  const end = Date.parse(knock.expiresAt ?? "");
  if (!Number.isFinite(end)) return 0;
  return Math.max(0, Math.ceil((end - now.getTime()) / 60_000));
}

/** Screen 4's note, with the minutes the shop actually has left. */
export function knockNote(minutes: number): string {
  return `Client name and file show once you say yes. Answer in ${minutes} min or the client is told you're unavailable.`;
}

/** Q8: what GRIDGO says when the client sent the job elsewhere. */
export const FOUND_ANOTHER_SHOP = "This client found another shop";

export type KnockOutcome = { title: string; line: string };

export function knockOutcome(state: KnockState, knock: Pick<ShopKnock, "statusMessage"> | null, saidNotToday = false): KnockOutcome | null {
  switch (state) {
    case "waiting":
      return null;
    case "accepted":
      return { title: "Already answered", line: "Your shop said yes." };
    case "declined":
      return saidNotToday
        ? { title: "You said not today", line: "The client was told. Nothing was charged." }
        : { title: "Already answered", line: "Your shop said not today." };
    case "expired":
      return { title: "Time's up", line: "The client was told you're unavailable." };
    case "withdrawn":
      return { title: knock?.statusMessage || FOUND_ANOTHER_SHOP, line: "Nothing to do." };
    case "closed":
      return { title: "This knock is closed", line: "Nothing to do." };
  }
}

const PLAN_TYPES: Record<string, string> = { whiteprint: "Whiteprint", blue_ink: "Blue ink", blue_paper: "Blue paper" };
const PAPERS: Record<string, string> = { a4: "A4", a3: "A3", short: "Short", long: "Long" };

function isPlans(knock: Pick<ShopKnock, "job">): boolean {
  return knock.job?.productType === "plans";
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function paperLabel(paper: string | undefined): string {
  if (!paper) return "";
  if (/^a\d$/i.test(paper)) return paper.toUpperCase();
  return PAPERS[paper] ?? paper;
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function itemsOf(knock: Pick<ShopKnock, "job">): ShopKnockItem[] {
  return Array.isArray(knock.job?.items) ? knock.job.items : [];
}

/** "Plans · Whiteprint", "Documents · B&W". */
export function knockJobLine(knock: Pick<ShopKnock, "job">): string {
  const items = itemsOf(knock);
  if (isPlans(knock)) {
    const types = unique(items.map((item) => PLAN_TYPES[item.planType ?? ""] ?? "Whiteprint"));
    return types.length ? `Plans · ${types.join(" and ")}` : "Plans";
  }
  const colours = unique(items.map((item) => (item.colour === "bw" ? "B&W" : item.colour ? "Colour" : "")));
  return colours.length ? `Documents · ${colours.join(" and ")}` : "Documents";
}

/** "A1 · 2 sheets"; one part per print, joined. */
export function knockSizeLine(knock: Pick<ShopKnock, "job">): string {
  const plans = isPlans(knock);
  const parts = itemsOf(knock).map((item) => {
    const quantity = typeof item.quantity === "number" && item.quantity > 0 ? item.quantity : null;
    const amount = quantity == null ? "" : plans ? count(quantity, "sheet", "sheets") : count(quantity, "page", "pages");
    return [paperLabel(item.paper), amount].filter(Boolean).join(" · ");
  });
  return parts.filter(Boolean).join(", ") || "—";
}

export function knockHandoffLine(knock: Pick<ShopKnock, "job">): string {
  return knock.job?.fulfillmentMode === "delivery" ? "A rider delivers it" : "Pick up at your shop";
}

export type KnockRow = { key: string; label: string; value: string };

/** Screen 4's table, top to bottom. The price row drops out when GRIDGO sends none. */
export function knockRows(knock: ShopKnock): KnockRow[] {
  const rows: KnockRow[] = [
    { key: "job", label: "Job", value: knockJobLine(knock) },
    { key: "size", label: "Size and qty", value: knockSizeLine(knock) },
    { key: "handoff", label: "Get it", value: knockHandoffLine(knock) },
    // Express jobs currently display "Now".
    { key: "needed", label: "Needed", value: "Now" },
  ];
  if (typeof knock.listPriceMinor === "number" && Number.isFinite(knock.listPriceMinor)) {
    rows.push({ key: "price", label: "Your price", value: `${formatPhpShort(knock.listPriceMinor)} · from your list` });
  }
  return rows;
}
