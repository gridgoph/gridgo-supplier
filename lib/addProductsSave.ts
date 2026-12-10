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
  listingStanding,
  standingReasons,
  type AddProductsCatalogue,
  type AddProductsReadyTime,
  type AddProductsService,
  type ListingStanding,
  type ShopServiceLine,
} from "@/lib/addProducts";
import {
  cellPriceError,
  defaultServiceDraft,
  optionKeyFor,
  readyChipLabel,
  serviceShortName,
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
  /**
   * Per-service ticked format codes (keyed by `service.id`) in `just_this`
   * mode when the visit covers more than one service (CEO answer of 8 December
   * 2026, 3A). Toggling a chip on one service never overwrites another's set.
   */
  perService?: Record<string, string[]>;
  /**
   * Service IDs whose `just_this` ticks still match their untouched baseline,
   * so saving leaves those services' files untouched on GRIDGO.
   */
  keptServices?: string[];
  /**
   * The shop's own files as GRIDGO holds them, not touched in this visit (CEO
   * answer of 7 December 2026, Q1): the save sends nothing about files, so
   * nothing the shop already takes changes, here or outside this visit.
   */
  kept?: true;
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

/** The file types an Express order can be started with: the uploads GRIDGO stores as artwork. */
const UPLOAD_CODES = new Set(FILE_CHIPS.map((chip) => chip.code));

/** Tick or untick one chip, keeping the drawn order. */
export function toggleFormat(codes: string[], code: string): string[] {
  const next = codes.includes(code) ? codes.filter((c) => c !== code) : [...codes, code];
  // A saved code no chip draws stays: a chip edit never drops what the screen cannot show (review of #364, 2).
  return inChipOrder(next);
}

/** "PDF, Word, JPG, PNG · Canva, Drive": files, then links. */
export function filesClientsSee(codes: string[]): string {
  const files = FILE_CHIPS.filter((chip) => codes.includes(chip.code)).map((chip) => chip.short);
  const links = LINK_CHIPS.filter((chip) => codes.includes(chip.code)).map((chip) => chip.short);
  const parts = [files.join(", "), links.join(", ")].filter(Boolean);
  return parts.length ? parts.join(" · ") : COPY.services.none;
}

/**
 * The line a service saves under. A saved listing stays on the line it is on
 * now, whatever GRIDGO would choose for a new one (review of #364, 1); a new
 * one takes its only line, or the live one GRIDGO's choice names.
 */
function lineOf(
  service: AddProductsService,
  lines: ShopServiceLine[] | null,
  draft?: ServicePriceDraft,
): ShopServiceLine | null {
  if (!lines) return null;
  if (draft?.existingItemId) {
    const id = draft.savedListing?.supplierServiceId ?? null;
    return id ? (lines.find((line) => line.id === id) ?? null) : null;
  }
  const choice = lineChoiceFor(service, lines);
  const id = choice.ok && choice.supplierServiceId
    ? choice.supplierServiceId
    : service.serviceLine?.supplierServiceIds.length === 1
      ? service.serviceLine.supplierServiceIds[0]
      : null;
  return id ? (lines.find((line) => line.id === id) ?? null) : null;
}

function inChipOrder(codes: string[]): string[] {
  const unique = [...new Set(codes)];
  const known = CHIP_ORDER.filter((code) => unique.includes(code));
  // A code no chip draws stays as GRIDGO holds it: untouched, nothing is sent about it.
  return [...known, ...unique.filter((code) => !CHIP_ORDER.includes(code))];
}

/** A service's current accepted file types: its saved listing's own, else its service line's. */
function serviceFormats(
  service: AddProductsService,
  draft: ServicePriceDraft | undefined,
  lines: ShopServiceLine[] | null,
): string[] {
  const listing = draft?.savedListing ?? null;
  if (listing?.acceptedFormats.length) return listing.acceptedFormats;
  return lineOf(service, lines, draft)?.acceptedFormats ?? [];
}

/** The ticked format codes for one service (its own set in per-service `just_this`, else the shared set). */
export function formatCodesForService(files: FilesChoice, serviceId?: string | null): string[] {
  if (files.mode === "just_this" && serviceId && files.perService && serviceId in files.perService) {
    return files.perService[serviceId];
  }
  return files.formatCodes;
}

/**
 * Where "Files you accept" starts (CEO answers of 7 December 2026 Q1 and
 * 8 December 2026 3A): the shop's current files, and the drawn ticks only for
 * a shop with none.
 *
 * - every service in the visit is a saved listing with its own files
 *   (`just_this`): "Just this service" with each service's own files;
 * - otherwise, compare every selected service's accepted file types (saved
 *   listing's own, else its line's):
 *   - "Same for all my services" only when every selected service accepts
 *     identical file types;
 *   - otherwise "Just this service", carrying each selected service's own
 *     current ticks in `perService`;
 * - none on any selected service: another of the shop's lines if one has files;
 * - none anywhere: the drawn ticks, saved as before.
 */
export function currentFilesChoice(input: {
  sequence: AddProductsService[];
  drafts: Record<string, ServicePriceDraft>;
  lines: ShopServiceLine[] | null;
}): FilesChoice {
  const saved = input.sequence.map((service) => input.drafts[service.id]?.savedListing ?? null);
  const perServiceRaw = input.sequence.map((service) => serviceFormats(service, input.drafts[service.id], input.lines));
  const firstWithFiles = perServiceRaw.find((codes) => codes.length > 0);
  const anyLine = input.lines?.find((line) => line.acceptedFormats.length);
  const fallback = firstWithFiles ?? anyLine?.acceptedFormats ?? DEFAULT_FORMAT_CODES;

  const buildPerService = (): Record<string, string[]> =>
    Object.fromEntries(
      input.sequence.map((service, index) => {
        const own = perServiceRaw[index];
        return [service.id, inChipOrder(own.length ? own : [...fallback])];
      }),
    );

  const allOwn =
    input.sequence.length > 0 &&
    saved.every((listing) => listing?.filesMode === "just_this" && listing.acceptedFormats.length > 0);
  if (allOwn) {
    return {
      mode: "just_this",
      formatCodes: inChipOrder(saved[0]!.acceptedFormats),
      ...(input.sequence.length > 1 ? { perService: buildPerService() } : {}),
      kept: true,
    };
  }
  if (firstWithFiles) {
    const identical = perServiceRaw.every((codes) => sameSet(codes, firstWithFiles));
    if (identical) {
      return { mode: "same_for_all", formatCodes: inChipOrder(firstWithFiles), kept: true };
    }
    return {
      mode: "just_this",
      formatCodes: inChipOrder(firstWithFiles),
      ...(input.sequence.length > 1 ? { perService: buildPerService() } : {}),
      kept: true,
    };
  }
  if (anyLine) return { mode: "same_for_all", formatCodes: inChipOrder(anyLine.acceptedFormats), kept: true };
  return { ...DEFAULT_FILES_CHOICE, formatCodes: [...DEFAULT_FILES_CHOICE.formatCodes] };
}

function clonePerService(perService: Record<string, string[]> | undefined): Record<string, string[]> | undefined {
  if (!perService) return undefined;
  return Object.fromEntries(Object.entries(perService).map(([id, codes]) => [id, [...codes]]));
}

function samePerService(a: FilesChoice, b: FilesChoice): boolean {
  const keys = new Set([...Object.keys(a.perService ?? {}), ...Object.keys(b.perService ?? {})]);
  if (!keys.size) return sameSet(a.formatCodes, b.formatCodes);
  for (const id of keys) {
    if (!sameSet(formatCodesForService(a, id), formatCodesForService(b, id))) return false;
  }
  return true;
}

/**
 * The choice the save makes: the shop's own once it made one, else where
 * Files started. A choice put back to where it started (the same scope and
 * the same files) is kept, exactly like one never touched: ticking and
 * unticking, or switching scope and back, writes nothing (review of #364, 2).
 * In per-service `just_this`, any service whose own ticks still match its
 * untouched baseline is recorded in `keptServices` so saving leaves it alone.
 */
export function resolveFilesChoice(files: FilesChoice | null, initial: FilesChoice): FilesChoice {
  if (!files) return initial;
  if (initial.kept && files.mode === initial.mode) {
    if (files.mode === "just_this" && (files.perService || initial.perService)) {
      if (samePerService(files, initial)) return initial;
      const keys = new Set([...Object.keys(files.perService ?? {}), ...Object.keys(initial.perService ?? {})]);
      const keptServices = [...keys].filter((id) =>
        sameSet(formatCodesForService(files, id), formatCodesForService(initial, id)),
      );
      const perService = clonePerService(files.perService);
      return {
        mode: files.mode,
        formatCodes: [...files.formatCodes],
        ...(perService ? { perService } : {}),
        ...(keptServices.length ? { keptServices } : {}),
      };
    }
    if (sameSet(files.formatCodes, initial.formatCodes)) return initial;
  }
  const perService = files.mode === "just_this" ? clonePerService(files.perService) : undefined;
  return {
    mode: files.mode,
    formatCodes: [...files.formatCodes],
    ...(perService ? { perService } : {}),
  };
}

/**
 * What one listing will take after the save: what is sent, or, for files kept
 * as they are, what GRIDGO already holds (its own, else its line's). A new
 * listing on a line with no files takes the files the shop was shown.
 */
function filesAfterSave(
  service: AddProductsService,
  draft: ServicePriceDraft | undefined,
  files: FilesChoice,
  lines: ShopServiceLine[] | null,
): { codes: string[]; send: Record<string, unknown> | undefined } {
  const codes = formatCodesForService(files, service.id);
  const serviceKept = Boolean(
    files.kept || (files.mode === "just_this" && files.keptServices?.includes(service.id)),
  );
  if (!serviceKept) {
    return {
      codes,
      send: files.mode === "same_for_all" ? { mode: "same_for_all" } : { mode: "just_this", formatCodes: [...codes] },
    };
  }
  if (draft?.existingItemId) return { codes: draft.savedListing?.acceptedFormats ?? codes, send: undefined };
  const inherited = lineOf(service, lines, draft)?.acceptedFormats ?? [];
  if (inherited.length) return { codes: inherited, send: undefined };
  return { codes, send: { mode: "just_this", formatCodes: [...codes] } };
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
  // GRIDGO's own time is one the chips cannot show: none is chosen until the shop picks (review C2).
  if (draft.readyNeedsChoice) return null;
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
  step: "services" | "prices" | "ready_time";
  optionKey: string | null;
  message: string;
  /** The service's lines can only be settled by Operations: offer a fresh read of them (review C3). */
  recheckLines?: boolean;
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
    if (!draft.prices.length) {
      return { ok: false, refusal: { serviceId: service.id, step: "prices", optionKey: null, message: COPY.review.noPrices } };
    }
    if (draft.readyNeedsChoice) {
      return {
        ok: false,
        refusal: { serviceId: service.id, step: service.express ? "ready_time" : "prices", optionKey: null, message: COPY.review.chooseReady },
      };
    }
    // A saved listing stays on its own line: nothing names one, so GRIDGO keeps it there, and if that
    // line can no longer take the save GRIDGO refuses with its own reason (review of #364, 1).
    const line = draft.existingItemId ? ({ ok: true, supplierServiceId: null } as const) : lineChoiceFor(service, input.lines);
    // An older GRIDGO without `serviceLine` decides the line itself, as before.
    if (!line.ok && !(line.reason === "unknown" && !service.serviceLine)) {
      const missing = line.reason === "missing";
      return {
        ok: false,
        refusal: {
          serviceId: service.id,
          step: "services",
          optionKey: null,
          message: missing ? SERVICE_LINE_MISSING_MESSAGE : COPY.services.lineChooseHint,
          // Unknown lines are read again, as are lines only Operations can settle.
          ...(missing ? {} : { recheckLines: true }),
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
    const files = filesAfterSave(service, draft, input.files, input.lines).send;
    if (files) entry.files = files;
    services.push(entry);
  }
  const body: SaveBody = { services };
  if (input.files.mode === "same_for_all" && !input.files.kept) {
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

export type SaveOutcome = ListingStanding;

export type SaveResultItem = {
  serviceId: string;
  name: string;
  status: SaveOutcome;
  /** GRIDGO's own sentences: why it waits, or each hold. */
  reasons: string[];
};

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/**
 * `200 {items: [{addProductsServiceId, status, holds, review?}]}`, named the
 * way Review named them. Null unless GRIDGO answered once for every service
 * sent, each with one of its three standings: anything less is not a
 * confirmed save, and the visit is kept and checked (review B6).
 */
export function readSaveResult(body: unknown, sequence: AddProductsService[]): SaveResultItem[] | null {
  const items = record(body)?.items;
  if (!Array.isArray(items) || items.length !== sequence.length) return null;
  const byId = new Map<string, SaveResultItem>();
  for (const entry of items) {
    const row = record(entry);
    const serviceId = typeof row?.addProductsServiceId === "string" ? row.addProductsServiceId : null;
    const service = serviceId ? sequence.find((s) => s.id === serviceId) : undefined;
    const status = listingStanding(row?.status);
    if (!row || !service || !status || byId.has(service.id)) return null;
    byId.set(service.id, { serviceId: service.id, name: serviceShortName(service), status, reasons: standingReasons(row, status) });
  }
  return sequence.map((service) => byId.get(service.id)!);
}

/* ------------------------------------------------------------------ */
/* A save whose answer never arrived (review B1)                       */
/* ------------------------------------------------------------------ */

const sameSet = (a: readonly string[], b: readonly string[]) => {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size !== sb.size) return false;
  for (const code of sa) if (!sb.has(code)) return false;
  return true;
};

/**
 * Whether GRIDGO's current table is exactly what this visit sent for one
 * service: every box and price, the unit, minimum, row names and ready time.
 * `current` is the table as `GET /me/template-products/:id` reads it.
 */
export function tableMatchesSent(service: AddProductsService, sent: Record<string, unknown>, current: ServicePriceDraft): boolean {
  const sentPrices = Array.isArray(sent.prices) ? (sent.prices as { optionKey: string; priceMinor: number }[]) : [];
  const now = new Map(current.savedPrices.map((p) => [p.optionKey, p.priceMinor]));
  if (sentPrices.length !== now.size || sentPrices.some((p) => now.get(p.optionKey) !== p.priceMinor)) return false;
  const ready = service.express ? current.expressReadyTime : current.readyTime;
  if (sent.readyTime !== undefined && sent.readyTime !== ready) return false;
  const unit = record(sent.unit);
  if (unit && service.units && !service.units.fixed) {
    const code = unit.code === "other" ? "custom" : unit.code;
    if (code !== current.unit.code) return false;
    if (typeof unit.packQty === "number" && unit.packQty !== current.unit.packQty) return false;
    if (typeof unit.customName === "string" && unit.customName !== (current.unit.customName ?? "")) return false;
  }
  const minimum = record(sent.minimumOrder);
  if (minimum && minimum.pieces !== current.chosenMinimumPieces) return false;
  const names = record(sent.rowNames);
  if (names) {
    for (const [key, name] of Object.entries(names)) if ((name ?? null) !== (current.rowNames[key] ?? null)) return false;
  }
  return true;
}

/**
 * Whether the listing's files and line are what was sent (review C1): the
 * Files mode, the exact set of files it now takes, and the line it sits under.
 */
export function listingMatchesSent(
  service: AddProductsService,
  sent: Record<string, unknown>,
  body: SaveBody,
  current: ServicePriceDraft,
): boolean {
  const listing = current.savedListing;
  if (!listing) return false;
  const files = record(sent.files);
  if (files) {
    if (listing.filesMode !== files.mode) return false;
    const wanted =
      files.mode === "just_this"
        ? Array.isArray(files.formatCodes)
          ? (files.formatCodes as string[])
          : []
        : (body.acceptedFormats?.formatCodes ?? null);
    if (wanted && !sameSet(listing.acceptedFormats, wanted)) return false;
  }
  const line =
    typeof sent.supplierServiceId === "string"
      ? sent.supplierServiceId
      : service.serviceLine?.supplierServiceIds.length === 1
        ? service.serviceLine.supplierServiceIds[0]
        : null;
  if (line && listing.supplierServiceId !== line) return false;
  return !current.readyNeedsChoice;
}

/** One sent service as GRIDGO holds it now. */
export type ServiceEvidence =
  /** The catalogue lists the service with no listing. */
  | { kind: "none" }
  /** The listing this visit sent a version for is gone (its read answered not found). */
  | { kind: "gone" }
  /** GRIDGO's listing as read now; `catalogueVersion` is the version `GET /me/add-products` lists for it. */
  | { kind: "listing"; current: ServicePriceDraft; catalogueVersion: number | null }
  /** The read failed or could not be understood. */
  | { kind: "unreadable" };

/**
 * What a save whose answer was lost did (review C1), from GRIDGO's state:
 *
 * - `landed`: every sent service's version moved on from the one sent (or a
 *   new listing now exists), and its table, files and line are exactly what
 *   was sent; the shop's lines likewise for "Same for all my services";
 * - `not_landed`: nothing moved anywhere; the same attempt may be sent again;
 * - `moved`: something moved but is not exactly what was sent: shown to the
 *   shop as a listing that changed, never written over on its own;
 * - `unknown`: a read failed or left anything unproved; nothing is concluded
 *   and nothing is sent.
 *
 * Proof is all or nothing: a service with no evidence, a listing with no
 * version, a catalogue and table that disagree on the version, a line missing
 * from the read or read without a version: each is `unknown`, never a
 * difference.
 */
export type AttemptVerdict =
  | { kind: "landed" }
  | { kind: "not_landed" }
  | { kind: "moved"; serviceIds: string[]; linesMoved: boolean }
  | { kind: "unknown" };

export function judgeAttempt(input: {
  body: SaveBody;
  sequence: AddProductsService[];
  evidence: Record<string, ServiceEvidence>;
  /** The shop's lines as read now; null when that read failed. Only needed for Same for all. */
  lines: ShopServiceLine[] | null;
}): AttemptVerdict {
  let matched = 0;
  let unchanged = 0;
  const moved: string[] = [];
  for (const sent of input.body.services) {
    const id = sent.addProductsServiceId;
    const service = input.sequence.find((s) => s.id === id);
    const seen = typeof id === "string" ? input.evidence[id] : undefined;
    if (!service || !seen || seen.kind === "unreadable") return { kind: "unknown" };
    const sentVersion = typeof sent.expectedVersion === "number" ? sent.expectedVersion : null;
    if (seen.kind === "none") {
      if (sentVersion === null) unchanged += 1;
      else moved.push(service.id);
      continue;
    }
    if (seen.kind === "gone") {
      moved.push(service.id);
      continue;
    }
    const version = seen.current.existingItemVersion;
    // A version is proved only when the table and the catalogue both give it and agree.
    if (version === null || seen.catalogueVersion !== version) return { kind: "unknown" };
    if (sentVersion !== null && version === sentVersion) {
      unchanged += 1;
      continue;
    }
    if (sentVersion !== null && version < sentVersion) return { kind: "unknown" };
    if (tableMatchesSent(service, sent, seen.current) && listingMatchesSent(service, sent, input.body, seen.current)) matched += 1;
    else moved.push(service.id);
  }
  let linesMoved = false;
  const formats = input.body.acceptedFormats;
  if (formats) {
    if (!input.lines) return { kind: "unknown" };
    for (const [lineId, version] of Object.entries(formats.expectedVersions)) {
      const line = input.lines.find((row) => row.id === lineId);
      if (!line || line.versionRead === false || line.version < version) return { kind: "unknown" };
      if (line.version === version) unchanged += 1;
      else if (sameSet(line.acceptedFormats, formats.formatCodes)) matched += 1;
      else linesMoved = true;
    }
  }
  if (!moved.length && !linesMoved && unchanged === 0) return { kind: "landed" };
  if (!moved.length && !linesMoved && matched === 0) return { kind: "not_landed" };
  // Partly moved: one all-or-nothing save cannot explain it, so the shop sees what is there now.
  const all = input.body.services.map((entry) => String(entry.addProductsServiceId));
  return { kind: "moved", serviceIds: moved.length ? moved : all, linesMoved };
}

/** The result screen from listings as GRIDGO stands them now (a save that landed but whose answer was lost). */
export function standingResult(sequence: AddProductsService[], catalogue: AddProductsCatalogue): SaveResultItem[] | null {
  const out: SaveResultItem[] = [];
  for (const service of sequence) {
    const listed = catalogue.services.find((s) => s.id === service.id);
    const listing = listed?.listingsRead ? listed.added[0] : undefined;
    if (!listing?.status) return null;
    out.push({ serviceId: service.id, name: serviceShortName(service), status: listing.status, reasons: listing.reasons });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* What Review may promise (review B5)                                 */
/* ------------------------------------------------------------------ */

/**
 * "Students can order as soon as you save." is said only where the state this
 * visit already holds proves it for **every** service in the save, each on its
 * own (review C4; CEO answer of 7 December 2026, Q4). Otherwise Review says
 * "GRIDGO checks this before clients can order.":
 *
 * - auto-approve on and the service one GRIDGO approves at save
 *   (`goLive: "auto"`; every other service is checked first);
 * - its own line known and live (a suspended line is held);
 * - at least one price;
 * - nothing of this service held or waiting: its listing live (one in review
 *   waits on a price check), or (a new listing) another of the shop's
 *   listings live and nothing held, so no shop-wide hold is waiting;
 * - no rule of its own against it: a home printer sells Document printing
 *   only (gridgo-api `home_documents_only`), and an unread home-printer
 *   answer cannot rule that out;
 * - an Express listing can start an order from the files it will take:
 *   Express needs an uploaded file of a type the listing accepts (gridgo-api
 *   `listingAcceptsArtwork`), so links alone cannot.
 *
 * Where any of this cannot be told, the promise is not made.
 */
export function visitGoesLiveAtSave(input: {
  sequence: AddProductsService[];
  catalogue: AddProductsCatalogue;
  lines: ShopServiceLine[] | null;
  autoApprove: boolean;
  drafts: Record<string, ServicePriceDraft>;
  /** true / false from `GET /me/home-printer`; null while unknown. */
  homePrinter: boolean | null;
  files: FilesChoice;
}): boolean {
  if (!input.autoApprove || !input.sequence.length || !input.lines) return false;
  // A service whose listings GRIDGO did not send proves nothing about holds or live listings.
  if (input.catalogue.services.some((s) => !s.listingsRead)) return false;
  const allAdded = input.catalogue.services.flatMap((s) => s.added);
  if (allAdded.some((listing) => listing.status === "held")) return false;
  const shopClear = allAdded.some((listing) => listing.status === "live");
  return input.sequence.every((service) => {
    if (service.goLive !== "auto") return false;
    const draft = input.drafts[service.id];
    if (!(draft?.prices.length ?? 0)) return false;
    if (service.express !== "documents" && input.homePrinter !== false) return false;
    if (draft.unshownPrices?.length) return false;
    // Files proved active by GRIDGO's own records only: a saved listing whose files stay as they are.
    // Codes the app would send, or a line's bare codes, say nothing of whether GRIDGO still takes them.
    const serviceKept = Boolean(
      input.files.kept || (input.files.mode === "just_this" && input.files.keptServices?.includes(service.id)),
    );
    const active = serviceKept && draft.existingItemId ? (draft.savedListing?.activeFormats ?? null) : null;
    if (!active?.length) return false;
    if (service.express && !active.some((code) => UPLOAD_CODES.has(code))) return false;
    const line = lineOf(service, input.lines, draft);
    if (line?.state !== "live") return false;
    // The standing must be for the table this visit read: a listing that moved on between the two reads
    // (a photo change, say) can be put into review by the save (review of #364, 4).
    const standing = service.added.find((listing) => listing.id === draft.existingItemId);
    if (!standing || typeof standing.version !== "number" || standing.version !== draft.existingItemVersion) return false;
    if (service.added.some((listing) => listing.status !== "live")) return false;
    return service.added.length ? true : shopClear;
  });
}

/** Review's line under the summary: the drawn promise only when it is true (CEO answer of 7 December 2026, Q4). */
export function reviewGoLiveLine(liveAtSave: boolean): string {
  return liveAtSave ? COPY.review.liveOnSave : COPY.review.checkedFirst;
}

/** The route's services this visit can save: not one holding saved prices its table no longer shows (review of #364, 3). */
export function savableSequence(
  sequence: AddProductsService[],
  drafts: Record<string, ServicePriceDraft>,
): AddProductsService[] {
  return sequence.filter((service) => !drafts[service.id]?.unshownPrices?.length);
}

/** "No longer on the table: Flyers / A5 / Per piece (₱400). Contact GRIDGO support to change these prices." */
export function unshownPricesLine(service: AddProductsService, draft: ServicePriceDraft): string | null {
  const unshown = draft.unshownPrices ?? [];
  if (!unshown.length) return null;
  const name = serviceShortName(service);
  return `${COPY.optionsChanged.gone} ${unshown.map((label) => `${name} / ${label}`).join(", ")}. ${COPY.prices.unshownSupport}`;
}

/** Services on Review with no price at all: GRIDGO refuses the whole save for one (review C4). */
export function servicesWithoutPrices(
  sequence: AddProductsService[],
  drafts: Record<string, ServicePriceDraft>,
): AddProductsService[] {
  return sequence.filter((service) => !(drafts[service.id]?.prices.length ?? 0));
}

/** Non-Express services on Review, one card per kind of work, headed with GRIDGO's category name (issue question 3). */
export function regularCards(
  sequence: AddProductsService[],
  catalogue: AddProductsCatalogue,
  rows: SummaryRow[],
): { categoryCode: string; heading: string; rows: SummaryRow[] }[] {
  const cards: { categoryCode: string; heading: string; rows: SummaryRow[] }[] = [];
  for (const service of sequence) {
    if (service.express) continue;
    const row = rows.find((r) => r.serviceId === service.id);
    if (!row) continue;
    let card = cards.find((c) => c.categoryCode === service.categoryCode);
    if (!card) {
      const name = catalogue.categories.find((c) => c.code === service.categoryCode)?.name ?? service.categoryCode;
      card = { categoryCode: service.categoryCode, heading: name.toUpperCase(), rows: [] };
      cards.push(card);
    }
    card.rows.push(row);
  }
  return cards;
}

/* ------------------------------------------------------------------ */
/* What a refusal names (review B4)                                    */
/* ------------------------------------------------------------------ */

export type RefusalTarget = {
  /** The box GRIDGO named, or the box beside a renamed row. */
  optionKey: string | null;
  /** The file or link chip GRIDGO named. */
  formatCode: string | null;
  /** `unit`, `minimumOrder`, `readyTime`, `rowNames.<key>` or `prices`: the control to mark. */
  field: string | null;
};

/** Read the control a refusal names back from the body that was sent. */
export function refusalTarget(
  body: SaveBody,
  serviceIndex: number | null,
  field: string | null,
  optionKey: string | null,
): RefusalTarget {
  const target: RefusalTarget = { optionKey, formatCode: null, field };
  if (!field) return target;
  const formats = /^(acceptedFormats|files)\.formatCodes\[(\d+)\]/.exec(field);
  if (formats) {
    const list =
      formats[1] === "acceptedFormats"
        ? body.acceptedFormats?.formatCodes
        : (record(serviceIndex !== null ? body.services[serviceIndex]?.files : null)?.formatCodes as string[] | undefined);
    target.formatCode = Array.isArray(list) ? (list[Number(formats[2])] ?? null) : null;
    return target;
  }
  if (serviceIndex !== null && /^prices\[\d+\]/.test(field)) target.optionKey = refusedOptionKey(body, serviceIndex, field) ?? optionKey;
  return target;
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
