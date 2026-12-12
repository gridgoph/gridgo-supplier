/**
 * Clients waiting (api#583, piece A2; gridgo-api `docs/EXPRESS_API.md#clients-waiting`).
 *
 * The only place `GET /me/clients-waiting` is parsed and its job facts become
 * words, and the only place a `printer_demand` version 3 alert is told apart
 * from an older "Open for a while?" ping.
 *
 * Privacy boundary: only job facts and a rounded distance ever leave this
 * module. No client name, account id, location, file or timestamp is read or
 * returned.
 */

export const CLIENTS_WAITING_ROUTE = "/clients-waiting";
/** 7 AM morning recap of clients missed while closed (api#583 S6). Has no buttons. */
export const CLIENTS_WAITING_RECAP_TYPE = "clients_waiting_recap";

/**
 * Push notification category registered on both Android and iOS
 * (`store/push.ts`), carrying "Open for 1 hour" and "Not today".
 */
export const CLIENTS_WAITING_CATEGORY = "gridgo_clients_waiting";
export const CLIENTS_WAITING_OPEN_ACTION = "clients_waiting_open_1h";
export const CLIENTS_WAITING_NOT_TODAY_ACTION = "clients_waiting_not_today";

export const CLIENTS_WAITING_NOTE =
  "Client names stay hidden until they send you the job. Other open shops nearby can take these too.";

export const CLIENTS_WAITING_EMPTY_TITLE = "These clients found a shop";
export const CLIENTS_WAITING_EMPTY_BODY = "No clients near you are waiting to print right now.";
export const CLIENTS_WAITING_STAFF_BUTTON = "Only the owner can open the shop";

export type OpenForChoice = 60 | 180 | "midnight";

export const OPEN_FOR_CHOICES: readonly { value: OpenForChoice; label: string }[] = [
  { value: 60, label: "1 hour" },
  { value: 180, label: "3 hours" },
  { value: "midnight", label: "Rest of day" },
];

/**
 * Filter the Open for chips to the choices GRIDGO's shop-status settings allow
 * (`openOptions.minutes` and `openOptions.midnight`). Keeps all three defaults
 * while shop status is still loading or absent on an older status response.
 */
export function openForChoicesForStatus(
  status: { openMinutes: readonly number[]; openUntilMidnight: boolean } | null | undefined,
): readonly { value: OpenForChoice; label: string }[] {
  if (!status) return OPEN_FOR_CHOICES;
  if (!status.openMinutes.length && !status.openUntilMidnight) return OPEN_FOR_CHOICES;
  const filtered = OPEN_FOR_CHOICES.filter((option) =>
    option.value === "midnight" ? status.openUntilMidnight : status.openMinutes.includes(option.value),
  );
  return filtered.length ? filtered : OPEN_FOR_CHOICES;
}

export type WaitingClient = {
  productType: string;
  paper: string;
  quantity: number;
  colour: string;
  planType?: string;
  distanceMeters: number;
  needed: string;
};

export type ClientsWaitingSnapshot = {
  count: number;
  closed: boolean;
  clients: WaitingClient[];
};

const DOCUMENT_PAPERS: Record<string, string> = {
  a4: "A4",
  short: "Short",
  long: "Long",
  a3: "A3",
};

const PLAN_TYPES: Record<string, string> = {
  whiteprint: "Whiteprint",
  blue_ink: "Blue ink",
  blue_paper: "Blue paper",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveInt(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : null;
}

function nonNegativeInt(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/**
 * Read `GET /me/clients-waiting` defensively. Keeps only the allowlisted job
 * facts and rounded distance; returns `null` when the payload is unreadable.
 */
export function normalizeClientsWaiting(raw: unknown): ClientsWaitingSnapshot | null {
  if (!isRecord(raw) || !Array.isArray(raw.clients)) return null;
  const clients: WaitingClient[] = [];
  for (const row of raw.clients) {
    if (!isRecord(row)) continue;
    const productType = typeof row.productType === "string" ? row.productType.trim() : "";
    const paper = typeof row.paper === "string" ? row.paper.trim() : "";
    const quantity = positiveInt(row.quantity);
    const colour = typeof row.colour === "string" ? row.colour.trim() : "";
    const distanceMeters = nonNegativeInt(row.distanceMeters);
    if (!productType || !paper || quantity == null || distanceMeters == null) continue;
    const planType =
      productType === "plans" && typeof row.planType === "string" && row.planType.trim()
        ? row.planType.trim()
        : undefined;
    const needed = typeof row.needed === "string" && row.needed.trim() ? row.needed.trim() : "now";
    clients.push({
      productType,
      paper,
      quantity,
      colour,
      ...(planType ? { planType } : {}),
      distanceMeters,
      needed,
    });
  }
  const reportedCount = nonNegativeInt(raw.count);
  const count = reportedCount != null ? Math.max(reportedCount, clients.length) : clients.length;
  return {
    count,
    closed: raw.closed === true,
    clients,
  };
}

/** "400 m", "1.2 km", "2 km" — matches `distanceWords` on `gridgo-api`. */
export function formatWaitingDistance(meters: number): string {
  const safe = Math.max(0, Math.round(meters));
  if (safe < 1000) return `${safe} m`;
  return `${String(Math.round(safe / 100) / 10).replace(/\.0$/, "")} km`;
}

/**
 * CEO decision (api#583 Q7, 8 Dec 2026): "Now" for every Express job until a
 * needed-by time exists; future values like "by 4 PM" render as given.
 */
export function formatWaitingNeeded(needed: string | null | undefined): string {
  const trimmed = (needed ?? "").trim();
  if (!trimmed || trimmed.toLowerCase() === "now") return "Now";
  return trimmed;
}

export function waitingJobTitle(client: Pick<WaitingClient, "productType">): string {
  if (client.productType === "documents") return "Document printing";
  if (client.productType === "plans") return "Plans";
  return "Printing";
}

function formatDocumentPaper(paper: string): string {
  const key = paper.toLowerCase();
  return DOCUMENT_PAPERS[key] ?? paper.toUpperCase();
}

function formatPlanSize(paper: string): string {
  return /^a\d+$/i.test(paper) ? paper.toUpperCase() : paper;
}

/**
 * Spec line under the job title:
 * - Documents: "12 pages · B&W · A4", "1 page · colour · A4"
 * - Plans: "2 sheets · A1 Whiteprint", "1 sheet · 24x36 Blue ink"
 */
export function waitingJobSpecs(client: WaitingClient): string {
  if (client.productType === "plans") {
    const qty = `${client.quantity} ${client.quantity === 1 ? "sheet" : "sheets"}`;
    const size = formatPlanSize(client.paper);
    const planLabel = client.planType ? (PLAN_TYPES[client.planType] ?? client.planType) : "";
    const parts = [qty, planLabel ? `${size} ${planLabel}` : size];
    if (client.planType === "whiteprint" && client.colour === "colour") parts.push("colour");
    return parts.join(" · ");
  }
  const qty = `${client.quantity} ${client.quantity === 1 ? "page" : "pages"}`;
  const colour = client.colour === "bw" ? "B&W" : client.colour === "colour" ? "colour" : client.colour;
  const paper = formatDocumentPaper(client.paper);
  return [qty, colour, paper].filter(Boolean).join(" · ");
}

export function waitingHeadline(count: number): string {
  return count === 1 ? "client near you wants to print" : "clients near you want to print";
}

export function waitingSubline(closed: boolean): string {
  return closed
    ? "You're closed. Open now and they can send to you."
    : "You're open. Clients near you can send to you.";
}

/** Read `demandVersion` from a raw push `data` record when present. */
export function rawDemandVersion(raw: unknown): number | null {
  if (!isRecord(raw) || raw.demandVersion == null) return null;
  const parsed = typeof raw.demandVersion === "number" ? raw.demandVersion : Number(String(raw.demandVersion).trim());
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Whether a `printer_demand` alert is version 3 (Clients waiting, api#583 S5)
 * rather than an older v1/v2 "Open for a while?" ping.
 *
 * Trusts `demandVersion` whenever the server includes it (`>= 3`). When an
 * inbox row from S5 omits `demandVersion`, falls back to the v3 copy so older
 * v1/v2 notices ("Jobs waiting while you are closed", "A nearby client needs
 * prints") stay on "Open for a while?".
 */
export function isClientsWaitingNotice(
  notice:
    | {
        type?: string | null;
        demandVersion?: number | string | null;
        title?: string | null;
        body?: string | null;
      }
    | null
    | undefined,
): boolean {
  if (!notice || notice.type !== "printer_demand") return false;
  if (notice.demandVersion != null) {
    const version =
      typeof notice.demandVersion === "number"
        ? notice.demandVersion
        : Number(String(notice.demandVersion).trim());
    if (Number.isFinite(version)) return version >= 3;
  }
  const title = (notice.title ?? "").trim();
  const body = (notice.body ?? "").trim();
  if (/^\d+\s+clients near you want to print\b/i.test(title)) return true;
  if (/^A client needs\b/i.test(title) && /Open now and the job can be yours/i.test(body)) return true;
  if (/^You're closed\./i.test(body) && /Nearest is\b/i.test(body)) return true;
  return false;
}
