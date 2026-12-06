/**
 * The last two steps of Add products and the save (gridgo-supplier#347, PR A3;
 * gridgo-api `docs/PRODUCT_TEMPLATES_API.md` → "Files and save and go live").
 *
 * Pure rules only: which file and link chips are drawn and what "Clients see"
 * says, the Express ready-time chips, the Review summary (counted from what
 * will actually be sent), the one `POST /me/add-products/save` body, the
 * result GRIDGO reports per listing, and what changed when a listing moved on.
 * The body is built from the services on the current route only, never from
 * every draft in the store: a Plans draft left behind after unticking is not
 * saved.
 */

import {
  ADD_PRODUCTS_COPY as COPY,
  lineChoiceFor,
  type AddProductsReadyTime,
  type AddProductsService,
  type ShopServiceLine,
} from "@/lib/addProducts";
import {
  cellPriceError,
  defaultServiceDraft,
  optionKeyFor,
  readyChipLabel,
  serviceShortName,
  type PricedOption,
  type ServicePriceDraft,
} from "@/lib/addProductsPricing";
import { SERVICE_LINE_MISSING_MESSAGE } from "@/lib/apiErrors";
import { formatPhpShort } from "@/lib/money";

/* ------------------------------------------------------------------ */
/* Files you accept                                                    */
/* ------------------------------------------------------------------ */

export type FilesMode = "same_for_all" | "just_this";

export type FilesChoice = {
  mode: FilesMode;
  /** Ticked format codes, in chip order. */
  formatCodes: string[];
};

export type FormatChip = {
  /** GRIDGO's governed code (`src/file-formats.js`); never invented here. */
  code: string;
  /** The chip, as drawn. */
  label: string;
  /** The word in the "Clients see" line ("Drive" for Google Drive). */
  short: string;
};

/** "Files they upload", as drawn (reference image 5). */
export const FILE_CHIPS: readonly FormatChip[] = [
  { code: "pdf", label: "PDF", short: "PDF" },
  { code: "docx", label: "Word", short: "Word" },
  { code: "jpeg", label: "JPG", short: "JPG" },
  { code: "png", label: "PNG", short: "PNG" },
  { code: "webp", label: "WebP", short: "WebP" },
  { code: "psd", label: "Photoshop (PSD)", short: "PSD" },
];

/** "Links you accept", as drawn. */
export const LINK_CHIPS: readonly FormatChip[] = [
  { code: "canva_link", label: "Canva", short: "Canva" },
  { code: "google_drive", label: "Google Drive", short: "Drive" },
  { code: "dropbox", label: "Dropbox", short: "Dropbox" },
  { code: "we_transfer", label: "WeTransfer", short: "WeTransfer" },
  { code: "other_link", label: "Any other link", short: "Any other link" },
];

/** Ticked when the Files step opens, as in the reference. */
export const DEFAULT_FORMAT_CODES: readonly string[] = ["pdf", "docx", "jpeg", "png", "canva_link", "google_drive"];

export const DEFAULT_FILES_CHOICE: FilesChoice = { mode: "same_for_all", formatCodes: [...DEFAULT_FORMAT_CODES] };

const CHIP_ORDER = [...FILE_CHIPS, ...LINK_CHIPS].map((chip) => chip.code);

/** Tick or untick one chip, keeping the drawn order. */
export function toggleFormat(codes: string[], code: string): string[] {
  const next = codes.includes(code) ? codes.filter((c) => c !== code) : [...codes, code];
  return CHIP_ORDER.filter((c) => next.includes(c));
}

/** "PDF, Word, JPG, PNG · Canva, Drive": files, then links. */
export function filesClientsSee(codes: string[]): string {
  const files = FILE_CHIPS.filter((chip) => codes.includes(chip.code)).map((chip) => chip.short);
  const links = LINK_CHIPS.filter((chip) => codes.includes(chip.code)).map((chip) => chip.short);
  const parts = [files.join(", "), links.join(", ")].filter(Boolean);
  return parts.length ? parts.join(" · ") : COPY.services.none;
}

/* ------------------------------------------------------------------ */
/* Review and go live                                                  */
/* ------------------------------------------------------------------ */

export type ExpressReady = number | "same_day";

/** The Express ready-time chips GRIDGO offers this service ("Same day" only where it says so). */
export function expressReadyChoices(service: AddProductsService): ExpressReady[] {
  const ready = service.expressReadyMinutes;
  if (!service.express || !ready) return [];
  return ready.sameDay ? [...ready.choices, "same_day"] : [...ready.choices];
}

/** "15 min", "1 hour", "2 hours", "Same day". */
export function expressReadyLabel(value: ExpressReady): string {
  if (value === "same_day") return COPY.review.sameDay;
  if (value < 60 || value % 60 !== 0) return `${value} min`;
  const hours = value / 60;
  return hours === 1 ? "1 hour" : `${hours} hours`;
}

/** The ready time a service will be saved with: the shop's chip, else GRIDGO's default. */
export function chosenExpressReady(service: AddProductsService, draft: ServicePriceDraft): ExpressReady | null {
  const choices = expressReadyChoices(service);
  if (draft.expressReadyTime !== null && choices.includes(draft.expressReadyTime)) return draft.expressReadyTime;
  const fallback = service.expressReadyMinutes?.default ?? null;
  return fallback !== null && choices.includes(fallback) ? fallback : (choices[0] ?? null);
}

export type SummaryRow = {
  serviceId: string;
  name: string;
  /** "6 prices · from ₱3 · 15 min" */
  details: string;
  express: boolean;
};

/** Counted from the boxes that will be sent; the from-price is the cheapest of them. */
export function summaryRow(
  service: AddProductsService,
  draft: ServicePriceDraft,
  readyTimes: AddProductsReadyTime[],
): SummaryRow {
  const prices = draft.prices;
  const count = prices.length;
  const parts = [`${count} ${count === 1 ? "price" : "prices"}`];
  if (count) parts.push(`from ${formatPhpShort(Math.min(...prices.map((p) => p.priceMinor)))}`);
  if (service.express) {
    const ready = chosenExpressReady(service, draft);
    if (ready !== null) parts.push(expressReadyLabel(ready));
  } else if (draft.readyTime) {
    parts.push(readyChipLabel(draft.readyTime, readyTimes));
  }
  return { serviceId: service.id, name: serviceShortName(service), details: parts.join(" · "), express: Boolean(service.express) };
}

/* ------------------------------------------------------------------ */
/* The save body                                                       */
/* ------------------------------------------------------------------ */

/** A refusal the phone can see before sending, routed the way GRIDGO's are. */
export type LocalRefusal = {
  serviceId: string;
  step: "services" | "prices";
  optionKey: string | null;
  message: string;
};

export type SaveBody = {
  acceptedFormats?: { formatCodes: string[]; expectedVersions: Record<string, number> };
  services: Record<string, unknown>[];
};

function unitBody(service: AddProductsService, draft: ServicePriceDraft): Record<string, unknown> | undefined {
  const units = service.units;
  if (!units) return undefined;
  if (units.fixed) return { code: units.fixed };
  const unit = draft.unit;
  if (unit.code === "custom") {
    return unit.packQty ? { code: "other", customName: unit.customName ?? "", packQty: unit.packQty } : { code: "other", customName: unit.customName ?? "" };
  }
  if (unit.code === "pack" || unit.code === "box") return { code: unit.code, packQty: unit.packQty };
  return { code: unit.code };
}

function rowNamesBody(service: AddProductsService, draft: ServicePriceDraft): Record<string, string | null> | undefined {
  const rows = service.table?.rows.filter((row) => row.renamable) ?? [];
  if (!rows.length) return undefined;
  // Every renamable row is named, a cleared one as null, so a saved name the shop removed is removed.
  return Object.fromEntries(rows.map((row) => [row.key, draft.rowNames[row.key] ?? null]));
}

/** The first box the shop typed that is not a whole-peso price; it would otherwise be dropped unseen. */
function firstInvalidBox(service: AddProductsService, draft: ServicePriceDraft): { optionKey: string; message: string } | null {
  const table = service.table;
  if (!table) return null;
  for (const extra of table.extraAxis?.values ?? [null]) {
    for (const row of table.rows) {
      for (const col of table.columns) {
        const key = optionKeyFor(row.key, col.key, extra?.key ?? null);
        const error = cellPriceError(draft.cellInputs[key]);
        if (error) return { optionKey: key, message: error };
      }
    }
  }
  return null;
}

/**
 * One body for the whole visit, in route order (so GRIDGO's `serviceIndex` is
 * the route's index). `lines` is the shop's lines; "Same for all my services"
 * names every one of them at its version, and a `choose` line needs them.
 */
export function buildSaveBody(input: {
  sequence: AddProductsService[];
  drafts: Record<string, ServicePriceDraft>;
  files: FilesChoice;
  lines: ShopServiceLine[];
}): { ok: true; body: SaveBody } | { ok: false; refusal: LocalRefusal } {
  const services: Record<string, unknown>[] = [];
  for (const service of input.sequence) {
    const draft = input.drafts[service.id] ?? defaultServiceDraft(service);
    const invalid = firstInvalidBox(service, draft);
    if (invalid) {
      return { ok: false, refusal: { serviceId: service.id, step: "prices", optionKey: invalid.optionKey, message: invalid.message } };
    }
    const line = lineChoiceFor(service, input.lines);
    if (!line.ok && line.reason !== "unknown") {
      return {
        ok: false,
        refusal: {
          serviceId: service.id,
          step: "services",
          optionKey: null,
          message: line.reason === "missing" ? SERVICE_LINE_MISSING_MESSAGE : COPY.services.lineChooseHint,
        },
      };
    }
    const entry: Record<string, unknown> = { addProductsServiceId: service.id };
    if (line.ok && line.supplierServiceId) entry.supplierServiceId = line.supplierServiceId;
    if (draft.existingItemId && draft.existingItemVersion !== null) entry.expectedVersion = draft.existingItemVersion;
    entry.prices = draft.prices.map((p) => ({ optionKey: p.optionKey, priceMinor: p.priceMinor }));
    const unit = unitBody(service, draft);
    if (unit) entry.unit = unit;
    if (service.minimumOrder && draft.minimumOrderPieces !== null) entry.minimumOrder = { pieces: draft.minimumOrderPieces };
    const rowNames = rowNamesBody(service, draft);
    if (rowNames) entry.rowNames = rowNames;
    entry.readyTime = service.express ? chosenExpressReady(service, draft) : draft.readyTime;
    entry.files =
      input.files.mode === "same_for_all"
        ? { mode: "same_for_all" }
        : { mode: "just_this", formatCodes: [...input.files.formatCodes] };
    services.push(entry);
  }
  const body: SaveBody = { services };
  if (input.files.mode === "same_for_all") {
    body.acceptedFormats = {
      formatCodes: [...input.files.formatCodes],
      expectedVersions: Object.fromEntries(input.lines.map((line) => [line.id, line.version])),
    };
  }
  return { ok: true, body };
}

/** The box a refused `prices[k]` names, read back from the body that was sent. */
export function refusedOptionKey(body: SaveBody, serviceIndex: number, field: string | null): string | null {
  const match = field ? /^prices\[(\d+)\]/.exec(field) : null;
  if (!match) return null;
  const prices = body.services[serviceIndex]?.prices;
  const row = Array.isArray(prices) ? (prices[Number(match[1])] as { optionKey?: unknown } | undefined) : undefined;
  return typeof row?.optionKey === "string" ? row.optionKey : null;
}

/* ------------------------------------------------------------------ */
/* The result                                                          */
/* ------------------------------------------------------------------ */

export type SaveOutcome = "live" | "in_review" | "held";

export type SaveResultItem = {
  serviceId: string;
  name: string;
  status: SaveOutcome;
  /** GRIDGO's own sentences: why it waits, or each hold. */
  reasons: string[];
};

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const sentence = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

/** `200 {items: [{addProductsServiceId, status, holds, review?}]}`, named the way Review named them. */
export function readSaveResult(body: unknown, sequence: AddProductsService[]): SaveResultItem[] {
  const items = record(body)?.items;
  if (!Array.isArray(items)) return [];
  const out: SaveResultItem[] = [];
  for (const entry of items) {
    const row = record(entry);
    const serviceId = sentence(row?.addProductsServiceId);
    if (!row || !serviceId) continue;
    const service = sequence.find((s) => s.id === serviceId);
    const status: SaveOutcome = row.status === "live" ? "live" : row.status === "held" ? "held" : "in_review";
    const reasons: string[] = [];
    if (status === "held" && Array.isArray(row.holds)) {
      for (const hold of row.holds) {
        const message = sentence(record(hold)?.message);
        if (message) reasons.push(message);
      }
    }
    if (status === "in_review") {
      const message = sentence(record(row.review)?.message);
      if (message) reasons.push(message);
    }
    out.push({ serviceId, name: service ? serviceShortName(service) : serviceId, status, reasons });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* A listing that moved on                                             */
/* ------------------------------------------------------------------ */

/** The box's name as the grid shows it: "[A3 /] Blue paper / A1". */
export function boxLabel(service: AddProductsService, optionKey: string): string {
  const [rowKey, colKey, extraKey] = optionKey.split(".");
  const table = service.table;
  const row = table?.rows.find((r) => r.key === rowKey)?.label ?? rowKey;
  const col = table?.columns.find((c) => c.key === colKey)?.label ?? colKey;
  const extra = extraKey ? (table?.extraAxis?.values.find((v) => v.key === extraKey)?.label ?? extraKey) : null;
  return [extra, row, col].filter(Boolean).join(" / ");
}

/**
 * What GRIDGO now holds that differs from what this visit read: one line per
 * box ("Blue paper / A1: ₱60 → ₱70", "… now empty", "… now ₱70").
 */
export function staleChanges(service: AddProductsService, before: PricedOption[], now: PricedOption[]): string[] {
  const was = new Map(before.map((p) => [p.optionKey, p.priceMinor]));
  const is = new Map(now.map((p) => [p.optionKey, p.priceMinor]));
  const keys = [...new Set([...before.map((p) => p.optionKey), ...now.map((p) => p.optionKey)])];
  const out: string[] = [];
  for (const key of keys) {
    const a = was.get(key);
    const b = is.get(key);
    if (a === b) continue;
    const label = boxLabel(service, key);
    if (a !== undefined && b !== undefined) out.push(`${label}: ${formatPhpShort(a)} → ${formatPhpShort(b)}`);
    else if (b !== undefined) out.push(`${label}: now ${formatPhpShort(b)}`);
    else out.push(`${label}: now empty`);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Where a refusal sends the shop                                      */
/* ------------------------------------------------------------------ */

/**
 * How many screens Review pops to reach the step GRIDGO named. The flow's
 * stack is fixed: Services, one Prices page per route service, Files, Review.
 * 0 means stay on Review (an Express ready time is chosen there).
 */
export function refusalDismissCount(input: {
  step: "services" | "files" | "ready_time" | "prices";
  serviceIndex: number | null;
  routeLength: number;
  express: boolean;
}): number {
  const { step, serviceIndex, routeLength } = input;
  if (step === "files") return 1;
  if (step === "ready_time" && input.express) return 0;
  if (serviceIndex === null || serviceIndex < 0 || serviceIndex >= routeLength) return 0;
  if (step === "services") return routeLength + 2;
  return routeLength + 1 - serviceIndex;
}

/** The line over a listing that moved on (not drawn; listed in the PR). */
export function staleHeadline(name: string): string {
  return `${name} changed since you opened it. Check what changed, then save again.`;
}
