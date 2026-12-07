/**
 * Pure domain rules for the Add products Price step (gridgo-supplier#347, PR A2).
 *
 * Whole-peso input validation, unit nouns and labels, pack-size and custom-unit
 * bounds, minimum-order stepping in pieces by pack size, Plans row rename
 * bounds, stable `<row>.<column>[.<extra>]` option keys, and the "Clients see"
 * bar all live here — never buried in screens.
 */

import {
  ADD_PRODUCTS_COPY,
  type AddProductsReadyTime,
  type AddProductsService,
  type AddProductsUnitChoice,
  type AddProductsUnitCode,
  type ReadyTimeCode,
} from "@/lib/addProducts";

export const PACK_QTY_MIN = 2;
export const PACK_QTY_MAX = 10_000;
export const MIN_ORDER_MAX = 100_000;
export const CUSTOM_UNIT_MAX = 20;
export const ROW_NAME_MAX = 30;
export const PACK_SIZE_PRESETS = [25, 50, 100, 200, 500, 1000] as const;
export const WHOLE_PESO_ERROR = "Whole pesos only, no centavos";
export const STICKERS_PER_SHEET_ONLY_SUBTITLE = "Set your price per sheet.";
const MAX_CELL_INPUT_LENGTH = 16;

export type ServiceUnitSelection = {
  /** Standard unit code, or `"custom"` for `+ Other`. */
  code: AddProductsUnitCode | "custom";
  /** Pieces per pack / box / dozen / custom pack; null for single-unit pricing. */
  packQty: number | null;
  /** Custom noun when `code === "custom"` (1–20 chars), else null. */
  customName: string | null;
};

export type PricedOption = {
  optionKey: string;
  priceMinor: number;
};

export type ServicePriceDraft = {
  serviceId: string;
  /** Existing listing ID when prefilling an already-added service (e.g. Plans in the Express pair), null for a new listing. */
  existingItemId: string | null;
  /** Listing version of `existingItemId` for `PUT /me/template-products/:id` `expectedVersion`, null for a new listing. */
  existingItemVersion: number | null;
  /** Raw whole-peso strings keyed by `<row>.<column>[.<extra>]`. Empty boxes are absent. */
  cellInputs: Record<string, string>;
  /** Positive whole-peso prices in integer PHP minor units (`pesos * 100`), in table order. */
  prices: PricedOption[];
  unit: ServiceUnitSelection;
  /** Remembered edited pack size per editable pack/box choice so toggling away and back keeps it. */
  packSizes: Partial<Record<"pack" | "box", number>>;
  /** Minimum order in pieces currently shown, or null when the service has no minimum control. */
  minimumOrderPieces: number | null;
  /** The shop's chosen minimum in pieces (or the server default); unit/pack changes re-align from this so toggling never ratchets. */
  chosenMinimumPieces: number | null;
  /** Ready-time chip code for regular services, null for Express services. */
  readyTime: ReadyTimeCode | null;
  /** Express ready time (minutes, or Plans `"same_day"`), chosen on Review; null for regular services. */
  expressReadyTime: number | "same_day" | null;
  /** Prices GRIDGO held for `existingItemId` when this visit read it, to say what changed if it moves on. */
  savedPrices: PricedOption[];
  /** Shop's custom labels for `renamable: true` rows (e.g. `{ blue_paper: "Blueprint" }`). */
  rowNames: Record<string, string>;
  /** Active extra-axis key (e.g. `"a4"` / `"a3"` on Stickers), null when there is no extraAxis. */
  activeExtraKey: string | null;
  /** Notice shown when unit changes after prices were already typed (plan section 3.3). */
  unitChangedNotice: string | null;
  /**
   * The table as GRIDGO held it when this visit read it (null for a new
   * listing): what the shop changed is measured against it, so a listing that
   * moves on keeps the shop's own edits and takes GRIDGO's for the rest.
   */
  baseline?: TableSnapshot | null;
  /**
   * What GRIDGO held for `existingItemId` beyond the table when this visit
   * read it: the facts a save that may have landed is checked against.
   */
  savedListing?: SavedListing | null;
  /**
   * GRIDGO's effective ready time is one the chips cannot show (a bulk edit
   * to another time, or Same day no longer proved): nothing is sent until the
   * shop picks a chip, so GRIDGO's newer value is never overwritten unseen.
   */
  readyNeedsChoice?: boolean;
  /**
   * Saved prices the current table cannot show (GRIDGO changed the service
   * since), named as the listing's own table named them. While any remain the
   * service is not saved from this visit, so they are never dropped unseen
   * (review of #364, 3).
   */
  unshownPrices?: string[];
};

/** A listing's files, line and version as `GET /me/template-products/:id` sends them. */
export type SavedListing = {
  version: number | null;
  supplierServiceId: string | null;
  /** `template.filesMode`, or `just_this` for an `override` listing saved before the mode was kept. */
  filesMode: "same_for_all" | "just_this" | null;
  /** The listing's effective accepted files (its own or its line's), sorted. */
  acceptedFormats: string[];
  /**
   * The same files where GRIDGO's own records mark each one active
   * (`active: true`), sorted; null when any record does not say. The only
   * proof Review takes that a listing can be ordered from (review of #364, 4).
   */
  activeFormats: string[] | null;
};

/**
 * GRIDGO's ready-time chips as production times (gridgo-api
 * `READY_TIME_CHIPS`): how a projected `productionTime` is read back as a chip.
 */
const READY_CHIP_TIMES: Record<string, { mode: "same_day"; hours: number } | { mode: "days"; minDays: number; maxDays: number }> = {
  same_day: { mode: "same_day", hours: 2 },
  next_day: { mode: "days", minDays: 1, maxDays: 1 },
  "2_3_days": { mode: "days", minDays: 2, maxDays: 3 },
  "4_7_days": { mode: "days", minDays: 4, maxDays: 7 },
};

type ProductionTime = { mode: "same_day"; hours: number } | { mode: "days"; minDays: number; maxDays: number };

function productionTimeOf(value: unknown): ProductionTime | null {
  const row = asRecord(value);
  if (row?.mode === "same_day" && typeof row.hours === "number" && row.hours > 0) return { mode: "same_day", hours: row.hours };
  if (row?.mode === "days" && typeof row.minDays === "number" && typeof row.maxDays === "number")
    return { mode: "days", minDays: row.minDays, maxDays: row.maxDays };
  return null;
}

function sameProductionTime(a: ProductionTime, b: ProductionTime): boolean {
  if (a.mode === "same_day" && b.mode === "same_day") return a.hours === b.hours;
  if (a.mode === "days" && b.mode === "days") return a.minDays === b.minDays && a.maxDays === b.maxDays;
  return false;
}

/**
 * The Express ready time GRIDGO projects for a listing (review C2): its
 * effective `productionTime`, never the stored chip alone, because a bulk
 * edit moves the production time and leaves `template.readyTime` behind.
 * Same day is kept only while the production time still proves it (two
 * hours, as GRIDGO stores it); `undefined` means the chips cannot show it.
 */
export function effectiveExpressReady(
  service: AddProductsService,
  template: Record<string, unknown> | null,
  productionTime: unknown,
  /** The listing's own `express` projection, as GRIDGO sent it. */
  listingExpress: unknown,
): number | "same_day" | undefined {
  const express = service.expressReadyMinutes;
  if (!express) return undefined;
  const stored = template?.readyTime;
  // Same day (ready before closing) is GRIDGO's `readyByClose`, which the listing GET does not
  // project; the stored `template.readyTime` outlives it. GRIDGO's bulk ready-time route ends it
  // and turns `express` off while leaving "same_day" stored with the same two hours. So the stored
  // chip is never evidence on its own (review C2): with no `productionTime` nothing is read, Same
  // day needs `express: true` with two hours, and a stored Same day with no `express` at all asks
  // the shop. Undefined means no chip is chosen and the shop picks one before saving.
  const effective = productionTimeOf(productionTime);
  if (!effective || effective.mode !== "same_day") return undefined;
  const sameDayStored = stored === "same_day" && express.sameDay === true;
  if (sameDayStored && typeof listingExpress !== "boolean") return undefined;
  const sameDayProved = sameDayStored && listingExpress === true;
  if (sameDayProved && sameProductionTime(effective, READY_CHIP_TIMES.same_day)) return "same_day";
  const minutes = Math.round(effective.hours * 60);
  return express.choices.includes(minutes) ? minutes : undefined;
}

/** The regular ready chip GRIDGO projects for a listing, read from its production time (review C2). */
export function effectiveReadyChip(
  service: AddProductsService,
  template: Record<string, unknown> | null,
  productionTime: unknown,
): ReadyTimeCode | undefined {
  const choices = service.readyChips?.choices ?? [];
  const stored = typeof template?.readyTime === "string" ? (template.readyTime as ReadyTimeCode) : null;
  const effective = productionTimeOf(productionTime);
  if (!effective) return stored && choices.includes(stored) ? stored : undefined;
  if (stored && choices.includes(stored) && READY_CHIP_TIMES[stored] && sameProductionTime(effective, READY_CHIP_TIMES[stored]))
    return stored;
  return choices.find((code) => READY_CHIP_TIMES[code] && sameProductionTime(effective, READY_CHIP_TIMES[code]));
}

/** A format code from either projection: a code, or a record with `code`. */
export function formatCodeOf(format: unknown): string {
  if (typeof format === "string") return format;
  const code = format && typeof format === "object" ? (format as { code?: unknown }).code : null;
  return typeof code === "string" ? code : "";
}

/** A saved box named as the listing's own table named it ("A5 / Per piece"); its key where it cannot. */
function savedBoxLabel(table: Record<string, unknown> | null, optionKey: string): string {
  const [rowKey, colKey, extraKey] = optionKey.split(".");
  const labelOf = (list: unknown, key: string | undefined) => {
    if (!key || !Array.isArray(list)) return key ?? null;
    const found = list.map(asRecord).find((entry) => entry?.key === key);
    return typeof found?.label === "string" && found.label.trim() ? found.label.trim() : key;
  };
  const extra = extraKey ? labelOf(asRecord(table?.extraAxis)?.values, extraKey) : null;
  return [extra, labelOf(table?.rows, rowKey), labelOf(table?.columns, colKey)].filter(Boolean).join(" / ");
}

function savedListingOf(item: Record<string, unknown>, template: Record<string, unknown> | null, version: number | null): SavedListing {
  const mode = template?.filesMode;
  // GRIDGO projects a listing's formats as records ({ code, inputKind, … }); a line's as codes.
  const raw: unknown[] = Array.isArray(item.acceptedFormats) ? item.acceptedFormats : [];
  const formats = raw.map(formatCodeOf).filter((code) => code !== "");
  const said = raw.every((format) => typeof asRecord(format)?.active === "boolean");
  const active = raw.filter((format) => asRecord(format)?.active === true).map(formatCodeOf).filter((code) => code !== "");
  return {
    version,
    supplierServiceId: typeof item.supplierServiceId === "string" ? item.supplierServiceId : null,
    filesMode:
      mode === "same_for_all" || mode === "just_this"
        ? mode
        : item.fileFormatMode === "override"
          ? "just_this"
          : item.fileFormatMode === "inherit"
            ? "same_for_all"
            : null,
    acceptedFormats: [...formats].sort(),
    activeFormats: said ? [...active].sort() : null,
  };
}

/** The fields of a price table a save writes, as comparable values. */
export type TableSnapshot = {
  cells: Record<string, string>;
  unit: ServiceUnitSelection;
  minimum: number | null;
  readyTime: ReadyTimeCode | null;
  express: number | "same_day" | null;
  rowNames: Record<string, string>;
};

export function snapshotOf(draft: ServicePriceDraft): TableSnapshot {
  return {
    cells: { ...draft.cellInputs },
    unit: { ...draft.unit },
    minimum: draft.minimumOrderPieces,
    readyTime: draft.readyTime,
    express: draft.expressReadyTime,
    rowNames: { ...draft.rowNames },
  };
}

/** Stable option key matching gridgo-api `derivedOptions`: `<row>.<column>[.<extra>]`. */
export function optionKeyFor(rowKey: string, columnKey: string, extraKey?: string | null): string {
  return extraKey ? `${rowKey}.${columnKey}.${extraKey}` : `${rowKey}.${columnKey}`;
}

/**
 * Keep raw box text verbatim so invalid characters (like "." in "12.50") are
 * never silently dropped into a wrong peso figure ("1250"). Only a blank /
 * whitespace-only box clears to "".
 */
export function normalizeCellInput(raw: string): string {
  if (raw.trim() === "") return "";
  return raw.slice(0, MAX_CELL_INPUT_LENGTH);
}

/**
 * Inline validation for one price box (CEO Q5: whole pesos only).
 * Returns null for an empty box (not offered) or a positive whole-peso integer
 * up to 7 digits; otherwise returns the inline error copy.
 */
export function cellPriceError(raw: string | undefined): string | null {
  const trimmed = raw?.trim() ?? "";
  if (trimmed === "") return null;
  if (/^[1-9]\d{0,6}$/.test(trimmed)) return null;
  if (/^0+$/.test(trimmed)) return "Enter a price above ₱0, or leave empty.";
  if (/^0\d+$/.test(trimmed)) return "Remove the leading 0.";
  if (/^[1-9]\d{7,}$/.test(trimmed)) return "Enter a smaller whole-peso amount.";
  return WHOLE_PESO_ERROR;
}

/** Convert a whole-peso box string to integer PHP minor units, or null when empty / invalid. */
export function wholePesoToMinor(raw: string | undefined): number | null {
  const trimmed = raw?.trim() ?? "";
  if (!/^[1-9]\d{0,6}$/.test(trimmed)) return null;
  return Number(trimmed) * 100;
}

/** Derive the exact priced-option list in table order, omitting every empty or invalid box. */
export function derivePricedOptions(
  service: AddProductsService,
  cellInputs: Record<string, string>,
): PricedOption[] {
  const table = service.table;
  if (!table) return [];
  const extras = table.extraAxis?.values ?? [null];
  const out: PricedOption[] = [];
  for (const extra of extras) {
    for (const row of table.rows) {
      for (const col of table.columns) {
        const key = optionKeyFor(row.key, col.key, extra?.key ?? null);
        const minor = wholePesoToMinor(cellInputs[key]);
        if (minor !== null) out.push({ optionKey: key, priceMinor: minor });
      }
    }
  }
  return out;
}

/** The noun drawn after `/` inside every price box (`/page`, `/sheet`, `/pack`, `/ream`, …). */
export function boxUnitNoun(unit: ServiceUnitSelection): string {
  if (unit.code === "custom") {
    return (unit.customName ?? "unit").trim().toLowerCase() || "unit";
  }
  return unit.code;
}

/** Label on a standard "Price per" chip. */
export function unitChipLabel(
  choice: AddProductsUnitChoice,
  packSizes: Partial<Record<"pack" | "box", number>>,
): string {
  switch (choice.code) {
    case "pc":
      return "Piece";
    case "page":
      return "Page";
    case "sheet":
      return "Sheet";
    case "set":
      return "Set";
    case "shirt":
      return "Shirt";
    case "dozen":
      return "Dozen";
    case "pack": {
      const qty = packSizes.pack ?? choice.packQty ?? 100;
      return `Pack of ${qty}`;
    }
    case "box": {
      const qty = packSizes.box ?? choice.packQty ?? 100;
      return `Box of ${qty}`;
    }
  }
}

/** Label on the active custom-unit chip (`Ream of 500` or `Roll`). */
export function customUnitChipLabel(unit: ServiceUnitSelection): string {
  const name = (unit.customName ?? "").trim();
  if (!name) return ADD_PRODUCTS_COPY.prices.otherUnit;
  return unit.packQty ? `${name} of ${unit.packQty}` : name;
}

/** Human phrase describing a unit (`per piece`, `per pack of 50`, `per ream of 500`). */
export function unitPhrase(unit: ServiceUnitSelection): string {
  if (unit.code === "custom") {
    const noun = boxUnitNoun(unit);
    return unit.packQty ? `per ${noun} of ${unit.packQty}` : `per ${noun}`;
  }
  if (unit.code === "pc") return "per piece";
  if (unit.code === "dozen") return "per dozen";
  if (unit.code === "pack") return unit.packQty ? `per pack of ${unit.packQty}` : "per pack";
  if (unit.code === "box") return unit.packQty ? `per box of ${unit.packQty}` : "per box";
  return `per ${unit.code}`;
}

/** Short unit phrase for the "Clients see" bar (matches Flyers `per 100`, Shirts `per shirt`, …). */
function clientsSeeUnitPhrase(unit: ServiceUnitSelection): string {
  if (unit.code === "pack" && unit.packQty) return `per ${unit.packQty}`;
  return unitPhrase(unit);
}

function minimumUnitWord(pieces: number, word: string): string {
  if (pieces !== 1) return word;
  if (word === "pcs") return "pc";
  if (word === "boxes") return "box";
  if (word.endsWith("s") && word.length > 2) return word.slice(0, -1);
  return word;
}

export function unitChangedMessage(
  unit: ServiceUnitSelection,
  options: {
    hasPrices?: boolean;
    minimumMovedTo?: { pieces: number; word: string } | null;
  } = {},
): string {
  const parts = [`Unit changed to ${unitPhrase(unit)}.`];
  if (options.hasPrices ?? true) {
    parts.push("Your typed numbers stay — check that they match this unit.");
  }
  if (options.minimumMovedTo) {
    const { pieces, word } = options.minimumMovedTo;
    parts.push(`Minimum order moved to ${pieces} ${minimumUnitWord(pieces, word)}.`);
  }
  return parts.join(" ");
}

/** Step size for the Minimum order stepper: pack quantity when pricing by pack/box/dozen/custom pack, else 1. */
export function packStepForUnit(unit: ServiceUnitSelection): number {
  return unit.packQty && unit.packQty >= PACK_QTY_MIN ? unit.packQty : 1;
}

/** Align a piece count up to a positive multiple of `step`, within `step..MIN_ORDER_MAX`. */
export function alignMinimumToStep(pieces: number, step: number): number {
  const safeStep = Math.max(1, Math.floor(step));
  const max = Math.max(safeStep, Math.floor(MIN_ORDER_MAX / safeStep) * safeStep);
  const rounded = Math.ceil(Math.max(safeStep, pieces) / safeStep) * safeStep;
  return Math.min(max, Math.max(safeStep, rounded));
}

export function stepMinimum(currentPieces: number, deltaSteps: number, step: number): number {
  const safeStep = Math.max(1, Math.floor(step));
  const max = Math.max(safeStep, Math.floor(MIN_ORDER_MAX / safeStep) * safeStep);
  const next = currentPieces + deltaSteps * safeStep;
  return Math.min(max, Math.max(safeStep, next));
}

export function validatePackQty(raw: string): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: `Enter a whole number from ${PACK_QTY_MIN} to 10,000.` };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < PACK_QTY_MIN || value > PACK_QTY_MAX) {
    return { ok: false, error: `Enter a whole number from ${PACK_QTY_MIN} to 10,000.` };
  }
  return { ok: true, value };
}

export function validateCustomUnit(
  nameRaw: string,
  packQtyRaw: string,
): { ok: true; name: string; packQty: number | null } | { ok: false; field: "name" | "packQty"; error: string } {
  const name = nameRaw.trim();
  if (!name) {
    return { ok: false, field: "name", error: "Enter a unit name, such as roll or ream." };
  }
  if (name.length > CUSTOM_UNIT_MAX) {
    return { ok: false, field: "name", error: `Use up to ${CUSTOM_UNIT_MAX} characters.` };
  }
  if (name.includes("/")) {
    return { ok: false, field: "name", error: 'Do not include "/" in the unit name.' };
  }
  const qtyTrimmed = packQtyRaw.trim();
  if (qtyTrimmed === "") {
    return { ok: true, name, packQty: null };
  }
  const checked = validatePackQty(qtyTrimmed);
  if (!checked.ok) {
    return {
      ok: false,
      field: "packQty",
      error: `Enter a whole number from ${PACK_QTY_MIN} to 10,000, or leave blank.`,
    };
  }
  return { ok: true, name, packQty: checked.value };
}

export function validateRowName(raw: string): { ok: true; value: string | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: null };
  if (trimmed.length > ROW_NAME_MAX) {
    return { ok: false, error: `Use up to ${ROW_NAME_MAX} characters.` };
  }
  return { ok: true, value: trimmed };
}

/** Short chip labels as drawn on the Price screens (`2–3 days`, `4–7 days`). */
export function readyChipLabel(code: ReadyTimeCode, readyTimes: AddProductsReadyTime[]): string {
  switch (code) {
    case "same_day":
      return "Same day";
    case "next_day":
      return "Next working day";
    case "2_3_days":
      return "2–3 days";
    case "4_7_days":
      return "4–7 days";
    default:
      return readyTimes.find((r) => r.code === code)?.label ?? code;
  }
}

/** Lowercase summary labels for the "Clients see" bar (`same day`, `next day`, `2–3 days`, `4–7 days`). */
export function readySummaryLabel(code: ReadyTimeCode, readyTimes: AddProductsReadyTime[]): string {
  switch (code) {
    case "same_day":
      return "same day";
    case "next_day":
      return "next day";
    case "2_3_days":
      return "2–3 days";
    case "4_7_days":
      return "4–7 days";
    default:
      return (readyTimes.find((r) => r.code === code)?.label ?? code).toLowerCase();
  }
}

/**
 * Short service name for the overline (`Step 3 of 3 · Price · Documents`),
 * "Clients see" bar, and paging Next button (`Next: Plans prices`).
 */
export function serviceShortName(service: AddProductsService): string {
  if (service.id === "ap_document_printing") return "Documents";
  if (service.id === "ap_stickers") return "Stickers";
  return service.name;
}

/** Default unit selection for a service from its server `units` definition. */
export function defaultUnitFor(service: AddProductsService): ServiceUnitSelection {
  const units = service.units;
  if (!units) return { code: "pc", packQty: null, customName: null };
  if (units.fixed) return { code: units.fixed, packQty: null, customName: null };
  const choice = units.choices.find((c) => c.code === units.default) ?? units.choices[0];
  if (!choice) return { code: units.default, packQty: null, customName: null };
  return {
    code: choice.code,
    packQty: choice.packQty,
    customName: null,
  };
}

/** Build the clean initial draft for one service — never prefills prices. */
export function defaultServiceDraft(service: AddProductsService): ServicePriceDraft {
  const unit = defaultUnitFor(service);
  const step = packStepForUnit(unit);
  const chosenMinimumPieces = service.minimumOrder ? service.minimumOrder.default : null;
  const minimumOrderPieces = service.minimumOrder
    ? alignMinimumToStep(service.minimumOrder.default, step)
    : null;
  return {
    serviceId: service.id,
    existingItemId: null,
    existingItemVersion: null,
    cellInputs: {},
    prices: [],
    unit,
    packSizes: {},
    minimumOrderPieces,
    chosenMinimumPieces,
    readyTime: service.readyChips?.default ?? null,
    expressReadyTime: service.express ? (service.expressReadyMinutes?.default ?? null) : null,
    savedPrices: [],
    rowNames: {},
    activeExtraKey: service.table?.extraAxis?.values[0]?.key ?? null,
    unitChangedNotice: null,
  };
}

/**
 * Single condition for whether Stickers' "Per logo" tab is hidden (CEO Q6).
 * While Per logo is hidden (`status !== "open"`), Stickers uses "Set your price
 * per sheet."; once Per logo opens, the server's two-way line returns.
 */
export function isPerLogoTabHidden(service: AddProductsService): boolean {
  const perLogo = service.tabs?.find((tab) => tab.key === "per_logo");
  return Boolean(perLogo && perLogo.status !== "open");
}

/** Subtitle under the Price screen title, applying the CEO Q6 Stickers rule in one place. */
export function priceTableSubtitle(service: AddProductsService): string {
  if (!service.table) return "";
  if (isPerLogoTabHidden(service)) return STICKERS_PER_SHEET_ONLY_SUBTITLE;
  return service.table.subtitle;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/**
 * Hydrate an existing Add products listing from `GET /me/template-products/:id`
 * into a `ServicePriceDraft` so an already-added service (such as Plans reached
 * via the Express pair) renders prefilled and carries `existingItemId` /
 * `existingItemVersion` rather than creating a duplicate listing.
 */
export function hydrateServiceDraft(
  service: AddProductsService,
  rawPayload: unknown,
): ServicePriceDraft | null {
  const table = service.table;
  const root = asRecord(rawPayload);
  const item = asRecord(root?.item);
  if (!table || !root || !item || !Array.isArray(root.prices)) return null;

  const existingItemId = typeof item.id === "string" && item.id.trim() ? item.id.trim() : null;
  if (!existingItemId) return null;

  const template = asRecord(item.template);
  const savedServiceId =
    typeof template?.addProductsServiceId === "string" ? template.addProductsServiceId.trim() : null;
  if (savedServiceId && savedServiceId !== service.id) return null;

  const existingItemVersion =
    typeof item.version === "number" && Number.isSafeInteger(item.version) && item.version > 0
      ? item.version
      : null;

  const base = defaultServiceDraft(service);

  // Unit & remembered pack size (Plans is fixed /sheet; general services restore saved unit).
  let unit = base.unit;
  const packSizes: ServicePriceDraft["packSizes"] = {};
  const savedUnit = asRecord(template?.addProductsUnit);
  if (service.units && !service.units.fixed && savedUnit && typeof savedUnit.code === "string") {
    const savedPack =
      typeof savedUnit.packQty === "number" &&
      Number.isSafeInteger(savedUnit.packQty) &&
      savedUnit.packQty >= PACK_QTY_MIN &&
      savedUnit.packQty <= PACK_QTY_MAX
        ? savedUnit.packQty
        : null;
    if (savedUnit.code === "other" && service.units.allowOther) {
      const customName = typeof savedUnit.customName === "string" ? savedUnit.customName.trim() : "";
      if (customName && customName.length <= CUSTOM_UNIT_MAX) {
        unit = { code: "custom", customName, packQty: savedPack };
      }
    } else {
      const choice = service.units.choices.find((c) => c.code === savedUnit.code);
      if (choice) {
        const packQty = choice.editable ? (savedPack ?? choice.packQty) : choice.packQty;
        unit = { code: choice.code, packQty, customName: null };
        if ((choice.code === "pack" || choice.code === "box") && packQty) {
          packSizes[choice.code] = packQty;
        }
      }
    }
  }

  // Minimum order in pieces (when the service has a minimum control).
  let chosenMinimumPieces = base.chosenMinimumPieces;
  let minimumOrderPieces = base.minimumOrderPieces;
  if (service.minimumOrder) {
    const savedMin =
      typeof item.minimumOrderPieces === "number" &&
      Number.isSafeInteger(item.minimumOrderPieces) &&
      item.minimumOrderPieces > 0
        ? item.minimumOrderPieces
        : null;
    if (savedMin !== null) {
      chosenMinimumPieces = savedMin;
      minimumOrderPieces = alignMinimumToStep(savedMin, packStepForUnit(unit));
    }
  }

  // The ready time GRIDGO projects now (review C2): a chip only where it still shows it exactly.
  let readyTime = base.readyTime;
  let expressReadyTime = base.expressReadyTime;
  let readyNeedsChoice = false;
  if (service.express && service.expressReadyMinutes) {
    const effective = effectiveExpressReady(service, template, item.productionTime, item.express);
    if (effective === undefined) {
      expressReadyTime = null;
      readyNeedsChoice = true;
    } else expressReadyTime = effective;
  } else if (service.readyChips) {
    const effective = effectiveReadyChip(service, template, item.productionTime);
    if (effective === undefined) {
      readyTime = null;
      readyNeedsChoice = true;
    } else readyTime = effective;
  }

  // Renamable row names from `template.rowNames`, falling back to `item.table.rows[].shopName`.
  const renamableKeys = new Set(table.rows.filter((r) => r.renamable).map((r) => r.key));
  const rowNames: Record<string, string> = {};
  const savedRowNames = asRecord(template?.rowNames);
  if (savedRowNames) {
    for (const [key, raw] of Object.entries(savedRowNames)) {
      if (!renamableKeys.has(key) || typeof raw !== "string") continue;
      const checked = validateRowName(raw);
      if (checked.ok && checked.value) rowNames[key] = checked.value;
    }
  }
  const savedTable = asRecord(item.table);
  if (Array.isArray(savedTable?.rows)) {
    for (const entry of savedTable.rows) {
      const row = asRecord(entry);
      const key = typeof row?.key === "string" ? row.key : "";
      if (!renamableKeys.has(key) || rowNames[key] || typeof row?.shopName !== "string") continue;
      const checked = validateRowName(row.shopName);
      if (checked.ok && checked.value) rowNames[key] = checked.value;
    }
  }

  // Filled boxes only, constrained to valid option keys on the current table.
  const validOptionKeys = new Set<string>();
  const extras = table.extraAxis?.values ?? [null];
  for (const extra of extras) {
    for (const row of table.rows) {
      for (const col of table.columns) {
        validOptionKeys.add(optionKeyFor(row.key, col.key, extra?.key ?? null));
      }
    }
  }
  const cellInputs: Record<string, string> = {};
  const unshownPrices: string[] = [];
  for (const entry of root.prices) {
    const row = asRecord(entry);
    const key = typeof row?.optionKey === "string" ? row.optionKey : "";
    const minor = typeof row?.priceMinor === "number" ? row.priceMinor : NaN;
    if (!Number.isSafeInteger(minor) || minor <= 0) continue;
    const pesos = minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2);
    if (!validOptionKeys.has(key)) {
      unshownPrices.push(`${savedBoxLabel(asRecord(template?.table) ?? savedTable, key)} (₱${pesos})`);
      continue;
    }
    cellInputs[key] = pesos;
  }
  const prices = derivePricedOptions(service, cellInputs);

  const hydrated: ServicePriceDraft = {
    ...base,
    existingItemId,
    existingItemVersion,
    cellInputs,
    prices,
    unit,
    packSizes,
    minimumOrderPieces,
    chosenMinimumPieces,
    readyTime,
    expressReadyTime,
    savedPrices: prices,
    rowNames,
    unitChangedNotice: null,
    savedListing: savedListingOf(item, template, existingItemVersion),
    readyNeedsChoice,
    ...(unshownPrices.length ? { unshownPrices } : {}),
  };
  return { ...hydrated, baseline: snapshotOf(hydrated) };
}

/** Bottom "Clients see" bar text split into bold service name + plain details. */
export function clientsSeeParts(
  service: AddProductsService,
  draft: ServicePriceDraft,
  readyTimes: AddProductsReadyTime[],
): { serviceName: string; details: string } {
  const parts: string[] = [clientsSeeUnitPhrase(draft.unit)];
  if (service.minimumOrder && draft.minimumOrderPieces !== null && draft.minimumOrderPieces > 1) {
    parts.push(`min ${draft.minimumOrderPieces}`);
  }
  if (service.readyChips && draft.readyTime) {
    parts.push(readySummaryLabel(draft.readyTime, readyTimes));
  }
  return {
    serviceName: serviceShortName(service),
    details: parts.join(" · "),
  };
}

/** Primary button label on the Price step (Plan 6B B5: regular services use "Next"). */
export function priceNextButtonLabel(
  current: AddProductsService,
  nextService: AddProductsService | null,
): string {
  if (nextService) return `Next: ${serviceShortName(nextService)} prices`;
  if (current.express) return ADD_PRODUCTS_COPY.prices.nextReadyTime;
  return ADD_PRODUCTS_COPY.prices.next;
}
