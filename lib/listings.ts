import { formatPhp } from "@/lib/api";
import { isActiveLine } from "@/lib/supplierServices";
import {
  resolveCategoryCode,
  type CatalogCategory,
  type CatalogCoverage,
  type ServiceCatalog,
} from "@/lib/taxonomy";
import {
  readDayMinutes,
  readListingTime,
  readProductionChoice,
  readProductionTimeReview,
  readServiceLineTime,
  readSpeedTierTime,
  readStarterTime,
  timeLabel,
  timeMinutes,
  type ProductionChoice,
  type ProductionTime,
  type ProductionTimeReview,
} from "@/lib/productionDays";
import { listingOwnSteps, type ListingReadiness } from "@/lib/readiness";
import {
  PRICE_CHECK_REVISION_NOTE,
  PRICE_CHECK_TODAY_LABEL,
  PRICE_CHECK_TODAY_NOTE,
  readStockPhotoUrl,
  readTemplateFacts,
  type TemplateFacts,
} from "@/lib/productTemplates";
import { readPrintLayouts, type PrintLayoutCode } from "@/lib/printLayout";
import { EXPRESS_LAYOUT_ERROR_CODE } from "@/lib/express";
import { readExpressPricing, type ExpressPricing } from "@/lib/expressPlanPricing";
import {
  COLOUR_PRICES_NEEDED,
  lowestSheetRate,
  readColourPricing,
  readPaperSize,
  type ListingColourPricing,
} from "@/lib/colourPricing";

/**
 * The shop's board — what clients see.
 *
 * This is the only place a listing's raw shape is read, the same way
 * `lib/taxonomy.ts` is the only place the GRIDGO chart's shape is read. The
 * platform is building these routes in parallel with these screens, so every
 * field is read defensively and a renamed one costs one normaliser here rather
 * than a hunt through six screens.
 *
 * It is also where the shop-facing vocabulary lives, and that vocabulary is not
 * decoration. A shop owner does not have catalog items, SKUs, variants, option
 * groups or `kind=addon`; it has listings on a board, with steps a customer
 * walks and extras they can add. Two rules follow and both are load-bearing:
 *
 * - **A listing goes on the board or stays hidden.** The action is pinning it
 *   up; the standing chip is Live / Hidden / Not ready yet / Waiting for shop
 *   approval. "Publish" and "active" stay off the screen.
 * - **A blocker names the missing thing.** "Add at least one sample photo
 *   before it can go on the board", never a disabled button with no reason. A
 *   control that refuses without saying why is how a shop learns to stop
 *   pressing things.
 * - **The wall's standing comes from GRIDGO.** When `/me/supplier-readiness`
 *   reports a listing (`lib/readiness.ts`), that matching verdict decides the
 *   chip outright. Otherwise `boardStanding` reads the listing's `blockers`
 *   (and `active`, service state, shop approval). The phone's fuller
 *   checklist (`boardBlockers` / `editorGuidance`) is editor guidance only —
 *   it must not decide the chip.
 *
 * The caps are the platform's (8 photos, 6 steps, 20 options each) and are
 * repeated here so a screen can stop a shop before GRIDGO has to.
 */

/**
 * How a shop sells the thing.
 *
 * It was two: a piece, or a pack. Three of the five shops on the platform
 * price work that cannot say -- a tarpaulin by the square foot, a plaque by the
 * inch of its height, a document by the page. The unit is what decides which
 * questions a client is asked, so getting it wrong means asking the wrong ones.
 */
export type PricingUnit =
  | "per_unit"
  | "per_package"
  | "per_page"
  | "per_area"
  | "per_length"
  | "whole_job";

export const PRICING_UNITS: readonly PricingUnit[] = [
  "per_unit", "per_package", "per_page", "per_area", "per_length", "whole_job",
] as const;

/** The unit a shop states its measurements in. Area is that unit squared. */
export type MeasureUnit = "mm" | "cm" | "in" | "ft" | "m";
export const MEASURE_UNITS: readonly MeasureUnit[] = ["mm", "cm", "in", "ft", "m"] as const;

/** A bulk break: at this many, the rate becomes this. */
export type PriceTier = { minQuantity: number; unitPriceMinor: number };

/**
 * A speed the shop sells. It either replaces the price outright -- hardbound is
 * PHP 250 at five days and PHP 700 at one day, which are two prices for the
 * same book -- or adds a flat fee to the order, which is how a rush charge
 * works. Never both.
 */
export type SpeedTier = {
  id: string;
  label: string;
  /** Hours for a same-day speed, working days for longer. */
  turnaround: ProductionTime;
  priceMinor: number | null;
  surchargeMinor: number | null;
};

/** What a client has to be asked before this listing can be priced at all. */
export function measurementKind(unit: PricingUnit): "none" | "area" | "length" | "pages" {
  if (unit === "per_area") return "area";
  if (unit === "per_length") return "length";
  if (unit === "per_page") return "pages";
  return "none";
}

/** `whole_job` is one thing at one price: asking "how many" would be wrong. */
export function asksQuantity(unit: PricingUnit): boolean {
  return unit !== "whole_job";
}
export type TurnaroundMode = "inherit" | "override";
export type FileFormatMode = "inherit" | "override";

/** A step the customer walks, or an extra they can add. Same table, one word each. */
export type GroupKind = "spec" | "addon";

/** Operations' review of a listing's current draft. */
export type ReviewStatus = "pending" | "approved" | "needs_revision";
const REVIEW_STATUSES: readonly ReviewStatus[] = ["pending", "approved", "needs_revision"];

export const LISTING_CAPS = {
  photos: 8,
  specGroups: 6,
  optionsPerGroup: 20,
  prepSteps: 8,
  nameChars: 80,
  descriptionChars: 4000,
  optionLabelChars: 100,
  helpTextChars: 240,
} as const;

/** The only kind of work that names a printer's max width. */
export const TARP_SUBCATEGORY_CODE = "tarpaulins_outdoor_banners";

/** Whole feet the shop's machine can print, as GRIDGO stores it. */
export const PRINTER_MAX_WIDTH_FEET = { min: 1, max: 20 } as const;

export function needsPrinterCap(subcategoryCode: string): boolean {
  return subcategoryCode === TARP_SUBCATEGORY_CODE;
}

/** True when the shop has named a cap GRIDGO will accept. */
export function isPrinterCapSet(feet: number | null | undefined): feet is number {
  return (
    feet != null &&
    Number.isInteger(feet) &&
    feet >= PRINTER_MAX_WIDTH_FEET.min &&
    feet <= PRINTER_MAX_WIDTH_FEET.max
  );
}

/**
 * What goes on the wire for `printerMaxWidthFeet`.
 *
 * A number only for tarpaulin, and only when it is in range. Every other family
 * is `null` so a leftover 5 ft from a switched listing cannot hitch a ride.
 */
export function printerMaxWidthFeetForPayload(
  subcategoryCode: string,
  feet: number | null | undefined,
): number | null {
  if (!needsPrinterCap(subcategoryCode) || !isPrinterCapSet(feet)) return null;
  return feet;
}

/** "Prints up to 5 ft" — absent when the listing has no cap to show. */
export function printerCapLine(
  listing: Pick<Listing, "printerMaxWidthFeet">,
): string | null {
  return isPrinterCapSet(listing.printerMaxWidthFeet)
    ? `Prints up to ${listing.printerMaxWidthFeet} ft`
    : null;
}

export type SamplePhoto = {
  fileId: string;
  sortOrder: number;
  altText: string | null;
  /**
   * Short-lived signed GET from this board read. Capability, not identity —
   * the file id is what a shop keeps. Dropped a minute before GRIDGO stops
   * honouring it so a tile is never handed a link that is about to 403.
   */
  downloadUrl?: string | null;
  downloadUrlExpiresAt?: string | null;
  /** On a template product: the shop's own photo, not GRIDGO's stock one ("Real photo"). */
  realPhoto?: boolean;
};

/**
 * The signed viewing link from this board read, if GRIDGO still honours it.
 *
 * Identity stays `fileId`. A link that has less than a minute left is treated
 * as already gone, matching the in-memory cache on the plate.
 */
/**
 * The first tile's picture: the shop's own photo, or — on a template product
 * with none yet — GRIDGO's stock photo.
 */
export function firstPhotoUrl(listing: Pick<Listing, "photos" | "stockPhotoUrl">): string | null {
  const first = listing.photos[0];
  return first ? photoViewUrl(first) : (listing.stockPhotoUrl ?? null);
}

export function photoViewUrl(photo: SamplePhoto | null | undefined): string | null {
  if (!photo?.downloadUrl) return null;
  if (!photo.downloadUrlExpiresAt) return photo.downloadUrl;
  const until = Date.parse(photo.downloadUrlExpiresAt);
  if (!Number.isFinite(until) || until - 60_000 <= Date.now()) return null;
  return photo.downloadUrl;
}

export type SpecOption = {
  id: string;
  label: string;
  /** Signed centavos added to the base price. Zero when this multiplies. */
  priceModifierMinor: number;
  /**
   * An extra that multiplies the price instead of adding to it, in basis
   * points — "x2 the price" is 20000.
   *
   * The shape a flat amount cannot hold: back-to-back doubles whatever the
   * price is now, where a flat amount has to be re-entered by hand every time
   * the price moves and in practice stops being right. An extra does one or
   * the other, never both.
   */
  priceMultiplierBps: number | null;
  active: boolean;
  sortOrder: number;
  /**
   * The paper this option prints on, when it is bound to a paper field: the
   * binding's value, else the label. The binding wins, as in GRIDGO's print
   * layout and colour pricing (a "20x30 / A2" option bound to A2 is A2).
   */
  paper?: string | null;
};

/** "x2", "x1.5" — a multiplier in the words a shop writes it in. */
export function multiplierLabel(bps: number): string {
  const times = bps / 10_000;
  return `x${Number.isInteger(times) ? times : times.toFixed(2).replace(/0+$/, "")}`;
}

/** Basis points from what a shop typed, or null when it is not a multiple. */
export function toMultiplierBps(text: string): number | null {
  const times = Number.parseFloat(text.trim().replace(/^x/i, ""));
  if (!Number.isFinite(times) || times <= 0) return null;
  const bps = Math.round(times * 10_000);
  return bps > 0 ? bps : null;
}

export type SpecGroup = {
  id: string;
  name: string;
  kind: GroupKind;
  required: boolean;
  helpText: string | null;
  sortOrder: number;
  options: SpecOption[];
  /**
   * The group's own version, not the listing's. Renaming a group, deleting it
   * and every option inside it are all checked against this one — sending the
   * item's version instead is a `409`, not a silent write.
   */
  version: number | null;
};

export type Listing = {
  id: string;
  /** The accredited category line this sits under. Matching still uses that. */
  serviceLineId: string;
  subcategoryCode: string;
  name: string;
  description: string;
  basePriceMinor: number;
  pricingUnit: PricingUnit;
  packageQty: number | null;
  /** The shop's chosen unit noun on Add products listings ("box", "pack", "dozen"…), absent on legacy listings and older servers. */
  unitName?: string | null;
  /** Required by an area or length unit, meaningless to the others. */
  measureUnit: MeasureUnit | null;
  /** Smallest size the shop bills for, in thousandths of `measureUnit`. */
  minimumWidthMilli: number | null;
  minimumHeightMilli: number | null;
  minimumLengthMilli: number | null;
  /**
   * Widest the shop's machine can print, in whole feet.
   *
   * Required on tarpaulin & outdoor banners before the listing can go on the
   * board. Other families omit it — never a millimetre figure, and never a
   * leftover number after the kind of work changes.
   */
  printerMaxWidthFeet: number | null;
  /**
   * How a client's file may be placed on the paper (`lib/printLayout.ts`).
   * Empty: clients are not asked. Not limited by product type.
   */
  printLayouts: PrintLayoutCode[];
  /**
   * Priced per sheet by each page's strong colour, from the shop's own tier
   * table (`colourPricing`). Read through `lib/colourPricing.ts`. Fixed-price
   * listings keep it false.
   */
  pricedByColour?: boolean;
  /** Prints in one colour (blueprint, monochrome): a client with a colour file is warned. */
  oneColour?: boolean;
  /** The shop's price per sheet for each colour tier and paper size. */
  colourPricing?: ListingColourPricing | null;
  /** False from a GRIDGO that predates colour pricing: nothing is shown or sent. */
  colourSupported?: boolean;
  /**
   * "Order a sample first" (gridgo-api `docs/SAMPLE_FIRST_API.md`). Applies
   * at once, without listing review. Absent (undefined) from a GRIDGO that
   * predates it: nothing is shown or sent.
   */
  sampleAvailable?: boolean;
  /** The shop's price for one sample piece, kept while the offer is off. */
  samplePriceMinor?: number | null;
  /** A private quote listing (Operations'): it never offers a sample. */
  quoteListing?: boolean;
  /**
   * Takes Express document orders (gridgo-api `docs/EXPRESS_API.md`). Saved on
   * its own and never reviewed; absent from a GRIDGO without the field.
   */
  express?: boolean;
  expressUnavailableReason?: typeof EXPRESS_LAYOUT_ERROR_CODE;
  /**
   * The shop's own Express rates (`lib/expressPlanPricing.ts`): per document
   * paper and per plan. Reviewed like the other prices; absent when unset.
   */
  expressPricing?: ExpressPricing;
  /** The least the shop will run. */
  minimumOrderQuantity: number | null;
  /** Minimum order in pieces on Add products listings (`minimumOrderQuantity * packageQty` for packs), absent on older servers. */
  minimumOrderPieces?: number | null;
  priceTiers: PriceTier[];
  speedTiers: SpeedTier[];
  turnaroundMode: TurnaroundMode;
  /** Latest this listing takes. Null when it inherits. */
  turnaround: ProductionTime | null;
  /** Soonest this listing can be ready. Null when it inherits. */
  minimumTurnaround?: ProductionTime | null;
  /** The shop's working day in minutes, which a same-day time must stay under. Null when GRIDGO did not say. */
  productionDayMinutes?: number | null;
  /**
   * The answer to "How long does this take?", as GRIDGO resolves it (its own
   * time, or its category line's). Null when it has none, or an older window
   * neither answer can hold; `turnaround*` above still describe that one.
   * Absent (undefined) from a GRIDGO that predates the question.
   */
  productionTime?: ProductionChoice | null;
  /** GRIDGO asking the shop to "Check your production time". */
  productionTimeReview?: ProductionTimeReview;
  fileFormatMode: FileFormatMode;
  /** The listing's own set when it overrides; otherwise what GRIDGO echoed back. */
  formatCodes: string[];
  /** The platform's `active`. Said in the shop's words everywhere else. */
  onTheBoard: boolean;
  /** Super Admin take-down. The shop reads this and cannot put the listing back. */
  suspendReason?: string | null;
  /** When GRIDGO took it down. Null when there is no take-down. */
  suspendedAt?: string | null;
  /**
   * Operations' review of the shop's current draft. Null on a GRIDGO that has
   * no listing review yet, which behaves as it always did: approved.
   */
  reviewStatus?: ReviewStatus | null;
  /** Why Operations sent it back. Shown to the shop as written. */
  reviewReason?: string | null;
  reviewedAt?: string | null;
  /**
   * Whether an approved version exists. While a revision is with Operations,
   * clients keep seeing that version, so a live listing stays live.
   */
  hasApprovedVersion?: boolean;
  sortOrder: number;
  photos: SamplePhoto[];
  /**
   * A GRIDGO template product's stock photo, drawn while the shop has added
   * none of its own (gridgo-supplier#268). Never a file id: it is GRIDGO's.
   */
  stockPhotoUrl?: string | null;
  /** What a template product remembers of its template; absent on a custom product. */
  template?: TemplateFacts | null;
  groups: SpecGroup[];
  /**
   * GRIDGO's own completeness codes from the list/read payload (`blockers`).
   *
   * Null when this listing was built locally or an older payload omitted them —
   * standing then applies GRIDGO's rule to the fields we have. Never confuse
   * this with `boardBlockers`, which is editor guidance and stricter.
   */
  blockers?: string[] | null;
  /** Sent back on every write so two sessions cannot overwrite each other. */
  version: number | null;
  updatedAt: string | null;
};

/**
 * One thing a client does before it sends work.
 *
 * Not a size or a material — those are choices. This is the sequence a shop
 * wants walked before artwork arrives: flatten the layers, outline the fonts,
 * export the 3MF at the right scale. Numbered because the order is the point,
 * which is also why nothing here sorts by name.
 */
export type PrepStep = {
  id: string;
  title: string;
  /** What to actually do, in the shop's own words. */
  body: string;
  sortOrder: number;
};

export function normalizePrepSteps(body: unknown): PrepStep[] {
  return collection(body, "prepSteps", "steps", "items")
    .map((raw, index): PrepStep | null => {
      const id = str(pick(raw, "id", "stepId", "prepStepId"));
      const title = str(pick(raw, "title", "name"));
      if (!id || !title) return null;
      return {
        id,
        title,
        body: typeof raw.body === "string" ? raw.body : (str(pick(raw, "detail", "text")) ?? ""),
        sortOrder: num(pick(raw, "sortOrder", "sort_order")) ?? index,
      };
    })
    .filter((step): step is PrepStep => step != null)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

/** One of GRIDGO's own starting points for a kind of work. */
export type ListingStarter = {
  id: string;
  name: string;
  subcategoryCode: string;
  pricingUnit: PricingUnit;
  packageQty: number | null;
  turnaround: ProductionTime | null;
  formatCodes: string[];
  /** What it brings, so the pick screen can say so before it is chosen. */
  specCount: number;
  addOnCount: number;
};

/* --------------------------------------------------------------------------
   Reading what GRIDGO sends
   -------------------------------------------------------------------------- */

type Raw = Record<string, unknown>;

function isRecord(value: unknown): value is Raw {
  return typeof value === "object" && value != null && !Array.isArray(value);
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

/** First populated spelling wins, so a camelCase / snake_case rename is free. */
function pick(raw: Raw, ...keys: string[]): unknown {
  for (const key of keys) {
    if (raw[key] != null) return raw[key];
  }
  return undefined;
}

function asArray(value: unknown): Raw[] {
  return Array.isArray(value) ? value.filter((entry): entry is Raw => isRecord(entry)) : [];
}

/** The list under whichever key the payload wrapped it in. */
function collection(body: unknown, ...keys: string[]): Raw[] {
  if (Array.isArray(body)) return asArray(body);
  if (!isRecord(body)) return [];
  for (const key of keys) {
    if (Array.isArray(body[key])) return asArray(body[key]);
  }
  return [];
}

/** The single record under whichever key the payload wrapped it in. */
function single(body: unknown, ...keys: string[]): Raw | null {
  if (!isRecord(body)) return null;
  for (const key of keys) {
    const value = body[key];
    if (isRecord(value)) return value;
  }
  return isRecord(body) && str(pick(body, "id")) ? body : null;
}

function readOption(raw: Raw, index: number): SpecOption | null {
  const id = str(pick(raw, "id", "optionId"));
  const label = str(pick(raw, "label", "name"));
  if (!id || !label) return null;
  return {
    id,
    label,
    priceModifierMinor: num(pick(raw, "priceModifierMinor", "price_modifier_minor")) ?? 0,
    priceMultiplierBps: num(pick(raw, "priceMultiplierBps", "price_multiplier_bps")) ?? null,
    active: pick(raw, "active") !== false,
    sortOrder: num(pick(raw, "sortOrder", "sort_order")) ?? index,
    paper: optionPaper(raw, label),
  };
}

/** Spec bindings that name the paper a size option prints on. */
const PAPER_BINDING_FIELDS = new Set(["size", "paper_size", "item_size", "dimensions"]);

function optionPaper(raw: Raw, label: string): string | null {
  const binding = pick(raw, "specBinding", "spec_binding");
  if (!isRecord(binding) || !PAPER_BINDING_FIELDS.has(String(binding.fieldCode))) return null;
  const bound = str(pick(binding, "value", "valueCode"));
  if (bound && readPaperSize(bound)) return bound;
  return readPaperSize(label) ? label : null;
}

function readGroup(raw: Raw, index: number): SpecGroup | null {
  const id = str(pick(raw, "id", "groupId", "optionGroupId"));
  const name = str(pick(raw, "name", "label"));
  if (!id || !name) return null;
  const kind = str(pick(raw, "kind")) === "addon" ? "addon" : "spec";
  return {
    id,
    name,
    kind,
    // An extra is optional by contract; only a step can be required.
    required: kind === "addon" ? false : pick(raw, "required") !== false,
    helpText: str(pick(raw, "helpText", "help_text")),
    sortOrder: num(pick(raw, "sortOrder", "sort_order")) ?? index,
    version: num(pick(raw, "version")),
    options: asArray(pick(raw, "options"))
      .map(readOption)
      .filter((option): option is SpecOption => option != null)
      .sort((a, b) => a.sortOrder - b.sortOrder),
  };
}

function readPhoto(raw: Raw, index: number): SamplePhoto | null {
  const fileId = str(pick(raw, "fileId", "file_id"));
  if (!fileId) return null;
  return {
    fileId,
    sortOrder: num(pick(raw, "sortOrder", "sort_order")) ?? index,
    altText: str(pick(raw, "altText", "alt_text")),
    downloadUrl: str(pick(raw, "downloadUrl", "download_url")),
    downloadUrlExpiresAt: str(pick(raw, "downloadUrlExpiresAt", "download_url_expires_at")),
    ...(raw.realPhoto === true ? { realPhoto: true } : {}),
  };
}

/**
 * A template product's facts and its stock photo. A custom product gets
 * neither key, so nothing about it changes.
 */
function readTemplatePart(raw: Raw): Pick<Listing, "template" | "stockPhotoUrl"> {
  const template = readTemplateFacts(raw.template);
  if (!template) return {};
  return { template, stockPhotoUrl: readStockPhotoUrl(raw) };
}

/** Photos may arrive as records or as bare file ids. Both are read. */
export function readPhotos(value: unknown): SamplePhoto[] {
  if (Array.isArray(value) && value.every((entry) => typeof entry === "string")) {
    return (value as string[]).map((fileId, index) => ({
      fileId,
      sortOrder: index,
      altText: null,
      downloadUrl: null,
      downloadUrlExpiresAt: null,
    }));
  }
  return asArray(value)
    .map(readPhoto)
    .filter((photo): photo is SamplePhoto => photo != null)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

function readPrinterCap(value: unknown): number | null {
  const feet = num(value);
  if (feet == null || !Number.isInteger(feet)) return null;
  return feet;
}

function readFormatCodes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const codes: string[] = [];
  for (const entry of value) {
    const code = typeof entry === "string" ? str(entry) : isRecord(entry) ? str(pick(entry, "code", "formatCode")) : null;
    if (code && !codes.includes(code)) codes.push(code);
  }
  return codes;
}

/**
 * The review fields. A payload without `reviewStatus` comes from a GRIDGO
 * that has no review, and its listings read as approved, as they always did.
 */
function readReview(raw: Raw): Pick<
  Listing,
  "reviewStatus" | "reviewReason" | "reviewedAt" | "hasApprovedVersion"
> {
  const declared = str(pick(raw, "reviewStatus", "review_status"));
  const reviewStatus = REVIEW_STATUSES.includes(declared as ReviewStatus)
    ? (declared as ReviewStatus)
    : null;
  const approvedFlag = pick(raw, "hasApprovedVersion", "has_approved_version");
  return {
    reviewStatus,
    reviewReason: str(pick(raw, "reviewReason", "review_reason")),
    reviewedAt: str(pick(raw, "reviewedAt", "reviewed_at")),
    hasApprovedVersion:
      typeof approvedFlag === "boolean"
        ? approvedFlag
        : reviewStatus == null || reviewStatus === "approved",
  };
}

/** GRIDGO's completeness codes, or null when the payload did not send them. */
function readBlockers(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
}

export function normalizeListing(body: unknown, index = 0): Listing | null {
  const raw = single(body, "item", "catalogItem", "listing") ?? (isRecord(body) ? body : null);
  if (!raw) return null;
  const id = str(pick(raw, "id", "itemId", "catalogItemId"));
  if (!id) return null;

  const declaredUnit = str(pick(raw, "pricingUnit", "pricing_unit"));
  const pricingUnit: PricingUnit = PRICING_UNITS.includes(declaredUnit as PricingUnit)
    ? (declaredUnit as PricingUnit)
    : "per_unit";
  const declaredMeasure = str(pick(raw, "measureUnit", "measure_unit"));
  const measureUnit: MeasureUnit | null = MEASURE_UNITS.includes(declaredMeasure as MeasureUnit)
    ? (declaredMeasure as MeasureUnit)
    : null;
  const turnaroundMode: TurnaroundMode =
    str(pick(raw, "turnaroundMode", "turnaround_mode")) === "override" ? "override" : "inherit";
  const fileFormatMode: FileFormatMode =
    str(pick(raw, "fileFormatMode", "file_format_mode")) === "override" ? "override" : "inherit";
  const time = readListingTime(raw);
  const expressPricing = readExpressPricing(pick(raw, "expressPricing", "express_pricing"));
  const unitName = str(pick(raw, "unitName", "unit_name"));
  const minimumOrderPieces = num(pick(raw, "minimumOrderPieces", "minimum_order_pieces"));

  return {
    id,
    serviceLineId:
      str(pick(raw, "supplierServiceId", "supplier_service_id", "serviceId")) ?? "",
    subcategoryCode: str(pick(raw, "subcategoryCode", "subcategory_code")) ?? "",
    name: str(pick(raw, "name")) ?? "",
    description: typeof raw.description === "string" ? raw.description : "",
    basePriceMinor: num(pick(raw, "basePriceMinor", "base_price_minor")) ?? 0,
    pricingUnit,
    packageQty: num(pick(raw, "packageQty", "package_qty")),
    ...(unitName ? { unitName } : {}),
    measureUnit,
    minimumWidthMilli: num(pick(raw, "minimumWidthMilli", "minimum_width_milli")),
    minimumHeightMilli: num(pick(raw, "minimumHeightMilli", "minimum_height_milli")),
    minimumLengthMilli: num(pick(raw, "minimumLengthMilli", "minimum_length_milli")),
    printerMaxWidthFeet: readPrinterCap(pick(raw, "printerMaxWidthFeet", "printer_max_width_feet")),
    printLayouts: readPrintLayouts(pick(raw, "printLayouts", "print_layouts")),
    pricedByColour: pick(raw, "pricedByColour", "priced_by_colour") === true,
    oneColour: pick(raw, "oneColour", "one_colour") === true,
    colourPricing: readColourPricing(pick(raw, "colourPricing", "colour_pricing")),
    colourSupported: typeof pick(raw, "pricedByColour", "priced_by_colour") === "boolean",
    ...(typeof pick(raw, "sampleAvailable", "sample_available") === "boolean"
      ? {
          sampleAvailable: pick(raw, "sampleAvailable", "sample_available") === true,
          samplePriceMinor: num(pick(raw, "samplePriceMinor", "sample_price_minor")),
        }
      : {}),
    ...(typeof raw.express === "boolean" ? { express: raw.express } : {}),
    ...(raw.expressUnavailableReason === EXPRESS_LAYOUT_ERROR_CODE
      ? { expressUnavailableReason: EXPRESS_LAYOUT_ERROR_CODE }
      : {}),
    ...(expressPricing ? { expressPricing } : {}),
    ...(str(pick(raw, "quoteRequestId", "quote_request_id")) ? { quoteListing: true } : {}),
    minimumOrderQuantity: num(pick(raw, "minimumOrderQuantity", "minimum_order_quantity")),
    ...(minimumOrderPieces != null ? { minimumOrderPieces } : {}),
    priceTiers: readPriceTiers(pick(raw, "priceTiers", "price_tiers")),
    speedTiers: readSpeedTiers(pick(raw, "speedTiers", "speed_tiers")),
    turnaroundMode,
    turnaround: time.max,
    minimumTurnaround: time.min,
    productionDayMinutes: readDayMinutes(raw),
    productionTime:
      "productionTime" in raw || "production_time" in raw ? readProductionChoice(raw) : undefined,
    productionTimeReview: readProductionTimeReview(raw),
    fileFormatMode,
    formatCodes: readFormatCodes(
      pick(raw, "formatCodes", "format_codes", "fileFormats", "acceptedFormats"),
    ),
    onTheBoard: pick(raw, "active") !== false,
    suspendReason: str(pick(raw, "suspendReason", "suspend_reason")),
    suspendedAt: str(pick(raw, "suspendedAt", "suspended_at")),
    ...readReview(raw),
    sortOrder: num(pick(raw, "sortOrder", "sort_order")) ?? index,
    photos: readPhotos(pick(raw, "photos", "samplePhotos")),
    ...readTemplatePart(raw),
    groups: asArray(pick(raw, "optionGroups", "option_groups", "groups"))
      .map(readGroup)
      .filter((group): group is SpecGroup => group != null)
      .sort((a, b) => a.sortOrder - b.sortOrder),
    blockers: readBlockers(pick(raw, "blockers")),
    version: num(pick(raw, "version", "expectedVersion")),
    updatedAt: str(pick(raw, "updatedAt", "updated_at")),
  };
}

export function normalizeListings(body: unknown): Listing[] {
  return collection(body, "items", "catalogItems", "listings")
    .map((raw, index) => normalizeListing(raw, index))
    .filter((listing): listing is Listing => listing != null)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

/** One page of the board, exactly as GRIDGO ordered and counted it. */
export type BoardPage = {
  listings: Listing[];
  /** Feed back as `cursor` to ask for the page after this one. */
  nextCursor: string | null;
  /** How many listings match, across every page. */
  total: number;
};

/**
 * A page of the board.
 *
 * Deliberately *not* `normalizeListings`. That one re-sorts by the shop's own
 * wall order, which is the right answer when the whole board arrives at once
 * and the wrong one now: GRIDGO ranks a hunt, and sorts by name, quote or
 * ready-in, in PostgreSQL. Re-sorting a ranked page on the phone would put the
 * worst match first and quietly undo the sort the shop just picked.
 */
export function normalizeBoardPage(body: unknown): BoardPage {
  const listings = collection(body, "items", "catalogItems", "listings")
    .map((raw, index) => normalizeListing(raw, index))
    .filter((listing): listing is Listing => listing != null);
  const raw = body && typeof body === "object" ? (body as Raw) : {};
  const total = num(pick(raw, "total"));
  return {
    listings,
    nextCursor: str(pick(raw, "nextCursor", "next_cursor")),
    // No `total` means GRIDGO answered with a bare page; this page is all of it.
    total: total ?? listings.length,
  };
}

export function normalizeStarters(body: unknown): ListingStarter[] {
  return collection(body, "starters", "listingStarters", "items")
    .map((raw): ListingStarter | null => {
      const id = str(pick(raw, "id", "starterId"));
      const name = str(pick(raw, "name"));
      if (!id || !name) return null;
      const groups = asArray(pick(raw, "groups", "optionGroups", "starterGroups"));
      return {
        id,
        name,
        subcategoryCode: str(pick(raw, "subcategoryCode", "subcategory_code")) ?? "",
        pricingUnit:
          str(pick(raw, "defaultPricingUnit", "default_pricing_unit", "pricingUnit")) ===
          "per_package"
            ? "per_package"
            : "per_unit",
        packageQty: num(pick(raw, "defaultPackageQty", "default_package_qty", "packageQty")),
        turnaround: readStarterTime(raw),
        formatCodes: readFormatCodes(
          pick(raw, "defaultFormatCodes", "default_format_codes", "formatCodes"),
        ),
        specCount: groups.filter((group) => str(pick(group, "kind")) !== "addon").length,
        addOnCount: groups.filter((group) => str(pick(group, "kind")) === "addon").length,
      };
    })
    .filter((starter): starter is ListingStarter => starter != null);
}

/**
 * The first position on a listing that nothing already holds.
 *
 * GRIDGO numbers a listing's steps, its choices and its prep steps by position
 * and refuses one that is already taken, so "put it at the end" cannot be the
 * count. Remove the first of three steps and the two that are left sit at 1 and
 * 2: the count is 2, which is taken, and a shop that never chose a position at
 * all is told its position is already used. The first free slot is the only
 * answer that survives a gap, and there is always one below the cap while the
 * cap has not been reached.
 */
export function nextFreeSlot(taken: readonly number[], cap: number): number {
  const used = new Set(taken);
  for (let slot = 0; slot < cap; slot += 1) if (!used.has(slot)) return slot;
  return cap - 1;
}

/* --------------------------------------------------------------------------
   What a listing says on screen
   -------------------------------------------------------------------------- */

export function specs(listing: Listing): SpecGroup[] {
  return listing.groups.filter((group) => group.kind === "spec");
}

export function addOns(listing: Listing): SpecGroup[] {
  return listing.groups.filter((group) => group.kind === "addon");
}

/**
 * How a client will be asked, said in three words.
 *
 * The captain's reference is a food-order sheet, and that is the right one: a
 * required single-select group is "Pick 1" and an optional one is something you
 * may add. Saying it the same way on the shop's editor and on the client's
 * order is what stops a shop being surprised by its own listing.
 */
export function pickLine(group: SpecGroup): string {
  return group.required ? "Pick 1" : "Optional";
}

const KNOWN_UNIT_NOUNS: Record<string, { singular: string; plural: string }> = {
  piece: { singular: "piece", plural: "pieces" },
  pieces: { singular: "piece", plural: "pieces" },
  page: { singular: "page", plural: "pages" },
  pages: { singular: "page", plural: "pages" },
  sheet: { singular: "sheet", plural: "sheets" },
  sheets: { singular: "sheet", plural: "sheets" },
  pack: { singular: "pack", plural: "packs" },
  packs: { singular: "pack", plural: "packs" },
  box: { singular: "box", plural: "boxes" },
  boxes: { singular: "box", plural: "boxes" },
  dozen: { singular: "dozen", plural: "dozens" },
  dozens: { singular: "dozen", plural: "dozens" },
  set: { singular: "set", plural: "sets" },
  sets: { singular: "set", plural: "sets" },
  pad: { singular: "pad", plural: "pads" },
  pads: { singular: "pad", plural: "pads" },
  ream: { singular: "ream", plural: "reams" },
  reams: { singular: "ream", plural: "reams" },
  roll: { singular: "roll", plural: "rolls" },
  rolls: { singular: "roll", plural: "rolls" },
  book: { singular: "book", plural: "books" },
  books: { singular: "book", plural: "books" },
  booklet: { singular: "booklet", plural: "booklets" },
  booklets: { singular: "booklet", plural: "booklets" },
  copy: { singular: "copy", plural: "copies" },
  copies: { singular: "copy", plural: "copies" },
  pair: { singular: "pair", plural: "pairs" },
  pairs: { singular: "pair", plural: "pairs" },
  bundle: { singular: "bundle", plural: "bundles" },
  bundles: { singular: "bundle", plural: "bundles" },
};

function normalizedUnitName(unitName: string): string {
  const trimmed = unitName.trim();
  const stripped = trimmed.replace(/^per\s+/i, "").trim();
  return stripped || trimmed;
}

function endsWithPackageCount(raw: string, packageQty: number): boolean {
  return new RegExp(`\\bof\\s+${packageQty}$`, "i").test(raw);
}

function stripTrailingPackageCount(raw: string, packageQty?: number | null): string {
  if (!packageQty) return raw;
  const stripped = raw.replace(new RegExp(`\\s+of\\s+${packageQty}$`, "i"), "").trim();
  return stripped || raw;
}

function unitDisplayNoun(unitName: string, packageQty?: number | null): { singular: string; plural: string } {
  const normalized = stripTrailingPackageCount(normalizedUnitName(unitName), packageQty);
  const known = KNOWN_UNIT_NOUNS[normalized.toLowerCase()];
  if (known) return known;
  if (/s$/i.test(normalized)) return { singular: normalized, plural: normalized };
  if (/(?:sh|ch|x|z)$/i.test(normalized)) return { singular: normalized, plural: `${normalized}es` };
  return { singular: normalized, plural: `${normalized}s` };
}

/**
 * The unit, in the words a shop and a client both use.
 *
 * Uses `unitName` when GRIDGO sends it (Add products listings: "per box of 100",
 * "per dozen", "per roll") and falls back to `pricingUnit` for legacy listings
 * and older servers.
 */
export function unitLine(
  listing: Pick<Listing, "pricingUnit" | "packageQty" | "measureUnit"> &
    Pick<Partial<Listing>, "pricedByColour" | "unitName">,
): string {
  if (listing.pricedByColour) return "per sheet";
  if (typeof listing.unitName === "string" && listing.unitName.trim()) {
    const raw = normalizedUnitName(listing.unitName);
    if (listing.pricingUnit === "per_package") {
      if (raw.toLowerCase() === "dozen" && (!listing.packageQty || listing.packageQty === 12)) {
        return "per dozen";
      }
      if (listing.packageQty) {
        if (endsWithPackageCount(raw, listing.packageQty)) return `per ${raw}`;
        const { singular } = unitDisplayNoun(raw);
        return `per ${singular} of ${listing.packageQty}`;
      }
      const { singular } = unitDisplayNoun(raw);
      return `per ${singular}`;
    }
    const { singular } = unitDisplayNoun(raw);
    return `per ${singular}`;
  }
  switch (listing.pricingUnit) {
    case "per_package":
      return listing.packageQty ? `per pack of ${listing.packageQty}` : "per pack";
    case "per_page":
      return "per page";
    case "per_area":
      return listing.measureUnit ? `per sq.${listing.measureUnit}` : "per square unit";
    case "per_length":
      return listing.measureUnit ? `per ${listing.measureUnit}` : "per unit of length";
    case "whole_job":
      return "for the whole job";
    default:
      return "per piece";
  }
}

/**
 * The minimum order with its unit, for the product page (e.g. "1 box of 100
 * (100 pieces)", "50 pieces", "1 dozen (12 pieces)"). Null when no minimum is
 * set. Works on older servers without `unitName` or `minimumOrderPieces`.
 */
export function minimumOrderLine(
  listing: Pick<Listing, "pricingUnit" | "packageQty" | "measureUnit" | "minimumOrderQuantity"> &
    Pick<Partial<Listing>, "unitName" | "minimumOrderPieces">,
): string | null {
  const ordered =
    listing.minimumOrderQuantity != null && listing.minimumOrderQuantity > 0
      ? listing.minimumOrderQuantity
      : null;
  const piecesFromApi =
    listing.minimumOrderPieces != null && listing.minimumOrderPieces > 0
      ? listing.minimumOrderPieces
      : null;
  if (ordered == null && piecesFromApi == null) return null;

  if (listing.pricingUnit === "per_package" && listing.packageQty && listing.packageQty > 1) {
    const qty = listing.packageQty;
    const packs = ordered ?? Math.ceil((piecesFromApi ?? qty) / qty);
    const pieces = piecesFromApi ?? packs * qty;
    const rawUnit =
      typeof listing.unitName === "string" && listing.unitName.trim()
        ? normalizedUnitName(listing.unitName)
        : "pack";
    const noun = unitDisplayNoun(rawUnit, qty);
    const word = packs === 1 ? noun.singular : noun.plural;
    const piecesText = `${pieces} ${pieces === 1 ? "piece" : "pieces"}`;
    if (noun.singular.toLowerCase() === "dozen" && qty === 12) {
      return `${packs} ${word} (${piecesText})`;
    }
    return `${packs} ${word} of ${qty} (${piecesText})`;
  }

  const count = ordered ?? piecesFromApi!;
  if (listing.pricingUnit === "per_page") {
    return `${count} ${count === 1 ? "page" : "pages"}`;
  }
  if (listing.pricingUnit === "per_area") {
    return listing.measureUnit ? `${count} sq.${listing.measureUnit}` : `${count} square units`;
  }
  if (listing.pricingUnit === "per_length") {
    return listing.measureUnit ? `${count} ${listing.measureUnit}` : `${count} units`;
  }
  const rawUnit =
    typeof listing.unitName === "string" && listing.unitName.trim()
      ? normalizedUnitName(listing.unitName)
      : "piece";
  const noun = unitDisplayNoun(rawUnit);
  return `${count} ${count === 1 ? noun.singular : noun.plural}`;
}

/** What the shop is choosing between, said plainly, for the price block. */
export function unitChoiceLabel(unit: PricingUnit): string {
  switch (unit) {
    case "per_package": return "Per pack";
    case "per_page": return "Per page";
    case "per_area": return "Per area";
    case "per_length": return "Per length";
    case "whole_job": return "Whole job";
    default: return "Per piece";
  }
}

function readPriceTiers(value: unknown): PriceTier[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((row) => {
      if (!isRecord(row)) return null;
      const minQuantity = num(pick(row, "minQuantity", "min_quantity"));
      const unitPriceMinor = num(pick(row, "unitPriceMinor", "unit_price_minor"));
      if (!minQuantity || minQuantity < 1 || unitPriceMinor == null || unitPriceMinor < 0) return null;
      return { minQuantity, unitPriceMinor };
    })
    .filter((row): row is PriceTier => row !== null)
    .sort((left, right) => left.minQuantity - right.minQuantity);
}

function readSpeedTiers(value: unknown): SpeedTier[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((row, index) => {
      if (!isRecord(row)) return null;
      const turnaround = readSpeedTierTime(row);
      if (!turnaround) return null;
      return {
        id: str(pick(row, "id")) ?? `speed_${index}`,
        label: str(pick(row, "label")) ?? timeLabel(turnaround),
        turnaround,
        priceMinor: num(pick(row, "priceMinor", "price_minor")),
        surchargeMinor: num(pick(row, "surchargeMinor", "surcharge_minor")),
      };
    })
    .filter((row): row is SpeedTier => row !== null)
    .sort((left, right) => timeMinutes(left.turnaround) - timeMinutes(right.turnaround));
}

/**
 * The cheapest a customer can leave with.
 *
 * Base plus the cheapest option of every required step, floored at zero exactly
 * as the platform floors it. Never a struck-through "was" — a shop's board is
 * not a sale.
 */
export function fromPriceMinor(listing: Listing): number {
  // A colour listing's base price is not a sheet price; its lowest tier is.
  if (listing.pricedByColour) return lowestSheetRate(listing.colourPricing ?? null) ?? 0;
  const required = specs(listing).filter((group) => group.required);
  const additions = required.reduce((total, group) => {
    const active = group.options.filter((option) => option.active);
    if (!active.length) return total;
    return total + Math.min(...active.map((option) => option.priceModifierMinor));
  }, 0);
  return Math.max(0, listing.basePriceMinor + additions);
}

/** Paper names the listing's size choices are bound to, for its colour table. */
export function paperChoices(listing: Listing): string[] {
  return specs(listing).flatMap((group) =>
    group.options.flatMap((option) => (option.active && option.paper ? [option.paper] : [])),
  );
}

/** True when a required step can push the price above the base. */
export function hasPriceRange(listing: Listing): boolean {
  if (listing.pricedByColour) return true;
  return specs(listing).some(
    (group) =>
      group.required &&
      group.options.filter((option) => option.active).length > 1,
  );
}

export function priceLine(listing: Listing): string {
  if (listing.pricedByColour) {
    const lowest = lowestSheetRate(listing.colourPricing ?? null);
    return lowest == null
      ? "Priced by colour, no sheet prices yet"
      : `From ${formatPhp(lowest)} per sheet, priced by colour`;
  }
  const from = fromPriceMinor(listing);
  const money = formatPhp(from);
  return hasPriceRange(listing) ? `From ${money} ${unitLine(listing)}` : `${money} ${unitLine(listing)}`;
}

/** What the shop's usual time means for this listing. */
export function effectiveTurnaround(
  listing: Listing,
  inherited: ProductionTime | null,
): ProductionTime | null {
  return listing.turnaroundMode === "override" ? listing.turnaround : inherited;
}

/** The soonest a client reads beside it, or null when there is no range to show. */
export function effectiveMinimumTurnaround(listing: Listing): ProductionTime | null {
  return listing.turnaroundMode === "override" ? (listing.minimumTurnaround ?? null) : null;
}

export { readyInLine } from "@/lib/productionDays";

/** The formats this listing actually accepts, override or inherited. */
export function effectiveFormatCodes(
  listing: Listing,
  inheritedCodes: string[],
): string[] {
  return listing.fileFormatMode === "override" ? listing.formatCodes : inheritedCodes;
}

/* --------------------------------------------------------------------------
   What is stopping it going on the board
   -------------------------------------------------------------------------- */

export type BoardContext = {
  /** The service line's own production time, used when this listing inherits it. */
  inheritedTurnaround: ProductionTime | null;
  /** The service line's own accepted formats, used when this listing inherits. */
  inheritedFormatCodes: string[];
  /**
   * Whether the accredited line is live. False demotes Live. Absent or null
   * means we have not loaded the line yet — do not invent a wait.
   */
  serviceLive?: boolean | null;
};

export const PHOTO_NEEDED = "Add at least one sample photo before it can go on the board.";
export const NAME_NEEDED = "Give this listing a name a client would recognise.";
export const PRICE_NEEDED = "Set your price before it can go on the board.";
const KIND_NEEDED = "Choose the kind of work this listing is.";
const PRINTER_CAP_NEEDED = "Set your max printer width in feet before it can go on the board.";
export const FORMATS_NEEDED = "Say which artwork files you accept for this listing.";
export const SPECS_NEEDED =
  "Add at least one required choice a client must pick, such as size or paper, with an option under it.";
const SERVICE_NEEDED = "This listing has no accredited category to sit under.";
const SERVICE_NOT_LIVE = "This kind of work is not live yet.";

/** GRIDGO's completeness codes → the sentence a shop reads. */
const GRIDGO_BLOCKER_COPY: Record<string, string> = {
  name: NAME_NEEDED,
  base_price: PRICE_NEEDED,
  subcategory: KIND_NEEDED,
  printer_max_width_feet: PRINTER_CAP_NEEDED,
  accepted_file_formats: FORMATS_NEEDED,
  photo: PHOTO_NEEDED,
  owning_service: SERVICE_NEEDED,
  specs_required: SPECS_NEEDED,
};

function emptyGroupSentence(group: SpecGroup): string {
  return group.kind === "addon"
    ? `Add at least one choice under the add-on “${group.name}”, or remove it.`
    : `Add at least one option under “${group.name}”, or remove that step.`;
}

export function presentGridgoCode(code: string, listing: Listing): string {
  if (code.startsWith("option_group:")) {
    const id = code.slice("option_group:".length);
    const group = listing.groups.find((candidate) => candidate.id === id);
    if (group) return emptyGroupSentence(group);
    return "Add at least one option to every step, or remove the empty one.";
  }
  return GRIDGO_BLOCKER_COPY[code] ?? "GRIDGO still needs something on this listing.";
}

/**
 * GRIDGO's own completeness rule, applied to the fields on the phone.
 *
 * Matches `catalogItemBlockers` in gridgo-api: name, price, subcategory,
 * printer cap for tarpaulins, accepted formats, at least one photo (none for an
 * Add products listing), an active option in every group. Description, measure
 * unit, pack count and production days are not here — those are editor guidance.
 *
 * A photo still `pending_upload` is invisible to this local pass (we only have
 * file ids). When the payload sent `blockers`, `gridgoNeeds` trusts that list.
 */
function localGridgoNeeds(listing: Listing, context: BoardContext): string[] {
  const out: string[] = [];

  // An Add products listing has no photo step: GRIDGO does not ask it for one (gridgo-supplier#347).
  if (!listing.photos.length && !listing.template?.addProductsServiceId) out.push(PHOTO_NEEDED);
  if (!listing.name.trim()) out.push(NAME_NEEDED);
  if (!Number.isSafeInteger(listing.basePriceMinor) || listing.basePriceMinor < 0) {
    out.push(PRICE_NEEDED);
  }
  if (!listing.subcategoryCode) out.push(KIND_NEEDED);
  if (needsPrinterCap(listing.subcategoryCode) && !isPrinterCapSet(listing.printerMaxWidthFeet)) {
    out.push(PRINTER_CAP_NEEDED);
  }
  const emptyGroup = listing.groups.find(
    (group) => !group.options.filter((option) => option.active).length,
  );
  if (emptyGroup) out.push(emptyGroupSentence(emptyGroup));
  if (!effectiveFormatCodes(listing, context.inheritedFormatCodes).length) {
    out.push(FORMATS_NEEDED);
  }

  return out;
}

/**
 * What GRIDGO still needs, in shop-facing sentences.
 *
 * Prefers the payload's `blockers` when GRIDGO sent them, then unions any
 * local misses so an unsaved draft that cleared the name still gates Put on
 * the board. The wall's chip is this list, never `boardBlockers`.
 */
export function gridgoNeeds(listing: Listing, context: BoardContext): string[] {
  const local = localGridgoNeeds(listing, context);
  if (!Array.isArray(listing.blockers)) return local;
  const fromApi = listing.blockers.map((code) => presentGridgoCode(code, listing));
  const seen = new Set(fromApi);
  return [...fromApi, ...local.filter((line) => !seen.has(line))];
}

/**
 * Extra asks the editor makes that GRIDGO does not require to put a listing
 * on the board. The wall must never consult this list.
 */
export function editorGuidance(listing: Listing, context: BoardContext): string[] {
  const out: string[] = [];

  if (!listing.description.trim()) {
    out.push("Say what this is, so a client knows what they are ordering.");
  }
  if (listing.pricedByColour) {
    if (lowestSheetRate(listing.colourPricing ?? null) == null) out.push(COLOUR_PRICES_NEEDED);
  } else if (!Number.isSafeInteger(listing.basePriceMinor) || listing.basePriceMinor < 0) {
    out.push(PRICE_NEEDED);
  }
  if (listing.pricingUnit === "per_package" && (listing.packageQty ?? 0) < 2) {
    out.push("Say how many pieces are in a pack.");
  }
  if (measurementKind(listing.pricingUnit) === "area" || measurementKind(listing.pricingUnit) === "length") {
    if (!listing.measureUnit) {
      out.push("Say what you measure in — feet, inches, metres — so a client can be asked for a size.");
    }
  }
  if ((listing.minimumWidthMilli == null) !== (listing.minimumHeightMilli == null)) {
    out.push("A smallest billable size needs both a width and a height.");
  }
  if (listing.turnaroundMode === "override" && !listing.turnaround) {
    out.push("Set how long this takes, or use your shop's usual production time.");
  } else if (effectiveTurnaround(listing, context.inheritedTurnaround) == null) {
    out.push("Your shop has no usual production time yet. Set the production time for this listing.");
  }

  return out;
}

/**
 * The editor's full checklist: GRIDGO's rule plus the extra guidance.
 *
 * Ordered by where a shop would go next. The first GRIDGO miss is what
 * disables Put on the board; the extras are shown, not enforced, on the wall.
 */
export function boardBlockers(listing: Listing, context: BoardContext): string[] {
  const gridgo = localGridgoNeeds(listing, context);
  const extras = editorGuidance(listing, context).filter((line) => !gridgo.includes(line));
  return [...gridgo, ...extras];
}

export function isComplete(listing: Listing, context: BoardContext): boolean {
  return gridgoNeeds(listing, context).length === 0;
}

/**
 * Every state a listing can be in, in the one set of words the board, the
 * editor, the preview and the alerts all use. A listing GRIDGO took down is
 * never just "Hidden" — the shop did not hide it and cannot undo it.
 */
export const BOARD_STANDING_LABEL = {
  live: "Live",
  pending_review: "Pending review",
  needs_changes: "Needs changes",
  hidden: "Hidden by you",
  suspended: "Taken down by GRIDGO",
  not_ready: "Not ready yet",
  waiting_approval: "Waiting for shop approval",
} as const;

export type BoardStandingKind = keyof typeof BOARD_STANDING_LABEL;

export type StandingTone = "success" | "warning" | "error" | "neutral" | "info";
export type StandingIcon =
  | "circle-check"
  | "triangle-alert"
  | "square-pen"
  | "clock"
  | "circle-x"
  | "circle-pause";

/**
 * Operations' review of edits to a listing that already has an approved
 * version. Clients keep seeing the approved version meanwhile, so this rides
 * beside the main state rather than replacing it.
 */
export type RevisionStanding = {
  kind: "pending_review" | "needs_changes";
  label: string;
  tone: StandingTone;
  icon: StandingIcon;
  note: string;
  /** Operations' reason when it sent the changes back. */
  reason: string | null;
};

export type BoardStanding = {
  kind: BoardStandingKind;
  /** One of `BOARD_STANDING_LABEL`, except an Add products listing in review, which says "Price check today". */
  label: string;
  tone: StandingTone;
  icon: StandingIcon;
  /** One line under it, or null when the label says everything. */
  note: string | null;
  /** Operations' reason, or GRIDGO's take-down reason, as written. */
  reason?: string | null;
  /** When it was taken down or sent back. */
  since?: string | null;
  /** A pending or sent-back revision of an approved listing. */
  revision?: RevisionStanding | null;
};

const WAITING_NOTE = "Clients will see it as soon as Operations approves your shop.";
const HIDDEN_NOTE = "Ready to go up. Clients cannot see it while it is hidden.";
export const TAKEN_DOWN_NOTE = "Only GRIDGO can put it back on the board.";
const SENT_BACK_NOTE = "Fix what Operations asked for, then submit it for review again.";
/** Readiness codes the review states already say in their own words. */
const REVIEW_CODES = new Set(["item_inactive", "listing_not_approved", "listing_suspended"]);

/** Whether GRIDGO reviews listings at all. Older deployments send no review fields. */
export function reviewsListings(listing: Pick<Listing, "reviewStatus">): boolean {
  return listing.reviewStatus != null;
}

/** A listing GRIDGO took down. The shop's own switch cannot undo it. */
export function isTakenDown(listing: Pick<Listing, "suspendReason" | "suspendedAt">): boolean {
  return Boolean(listing.suspendReason || listing.suspendedAt);
}

/** A listing no client has ever been shown, which goes through review first. */
export function awaitsFirstApproval(listing: Listing): boolean {
  return reviewsListings(listing) && listing.hasApprovedVersion === false;
}

/** At least one required step with a named option — what review asks for as specs. */
export function hasRequiredSpec(listing: Listing): boolean {
  return listing.groups.some(
    (group) =>
      group.kind === "spec" &&
      group.required &&
      group.options.some((option) => option.active && option.label.trim().length > 0),
  );
}

/**
 * What a listing still needs before Operations will review it: GRIDGO's
 * completeness rule plus a required spec. Same order as `gridgoNeeds`.
 */
export function reviewNeeds(listing: Listing, context: BoardContext): string[] {
  const needs = gridgoNeeds(listing, context);
  if (!hasRequiredSpec(listing) && !needs.includes(SPECS_NEEDED)) needs.push(SPECS_NEEDED);
  return needs;
}

/**
 * Where this listing stands, said once: wall, list, editor header, preview.
 *
 * In order: a GRIDGO take-down, then a listing still waiting for its first
 * approval (needs changes, not ready, hidden by the shop, pending review), then
 * GRIDGO's matching verdict or the phone's own check for a listing that has an
 * approved version. That last one may carry a `revision` — edits that are with
 * Operations while clients keep seeing the approved version.
 */
export function boardStanding(
  listing: Listing,
  context: BoardContext,
  shopApproved: boolean,
  readiness?: ListingReadiness | null,
): BoardStanding {
  if (isTakenDown(listing)) {
    return {
      kind: "suspended",
      label: BOARD_STANDING_LABEL.suspended,
      tone: "error",
      icon: "circle-x",
      note: TAKEN_DOWN_NOTE,
      reason: listing.suspendReason ?? null,
      since: listing.suspendedAt ?? null,
    };
  }
  if (awaitsFirstApproval(listing)) return firstReviewStanding(listing, context, shopApproved, readiness);

  const base = readiness
    ? standingFromReadiness(readiness)
    : localStanding(listing, context, shopApproved);
  return { ...base, revision: revisionStanding(listing) };
}

function firstReviewStanding(
  listing: Listing,
  context: BoardContext,
  shopApproved: boolean,
  readiness?: ListingReadiness | null,
): BoardStanding {
  if (listing.reviewStatus === "needs_revision") {
    return {
      kind: "needs_changes",
      label: BOARD_STANDING_LABEL.needs_changes,
      tone: "warning",
      icon: "square-pen",
      note: SENT_BACK_NOTE,
      reason: listing.reviewReason ?? null,
      since: listing.reviewedAt ?? null,
    };
  }
  // The draft is what Operations will review, so the phone's own check of it
  // counts beside GRIDGO's verdict, which may have been read before an edit.
  const work = [
    ...gridgoNeeds(listing, context),
    ...(readiness
      ? listingOwnSteps(readiness)
          .filter((step) => !REVIEW_CODES.has(step.code))
          .map((step) => step.message)
      : []),
  ];
  if (!hasRequiredSpec(listing)) work.push(SPECS_NEEDED);
  if (work.length) {
    return {
      kind: "not_ready",
      label: BOARD_STANDING_LABEL.not_ready,
      tone: "warning",
      icon: "triangle-alert",
      note: work[0],
    };
  }
  if (!listing.onTheBoard) {
    return {
      kind: "hidden",
      label: BOARD_STANDING_LABEL.hidden,
      tone: "neutral",
      icon: "circle-pause",
      note: "Ready to send. Submit it for review when you want clients to see it.",
    };
  }
  if (listing.template?.addProductsServiceId) {
    return {
      kind: "pending_review",
      label: PRICE_CHECK_TODAY_LABEL,
      tone: "info",
      icon: "clock",
      note: shopApproved
        ? PRICE_CHECK_TODAY_NOTE
        : "The GRIDGO team checks the prices today. Clients see it once your shop and this product are approved.",
    };
  }
  return {
    kind: "pending_review",
    label: BOARD_STANDING_LABEL.pending_review,
    tone: "info",
    icon: "clock",
    note: shopApproved
      ? "Operations is checking it. Clients see it once it is approved."
      : "Operations is checking it. Clients see it once your shop and this listing are approved.",
  };
}

function revisionStanding(listing: Listing): RevisionStanding | null {
  if (!reviewsListings(listing)) return null;
  if (listing.reviewStatus === "pending") {
    if (listing.template?.addProductsServiceId) {
      return {
        kind: "pending_review",
        label: PRICE_CHECK_TODAY_LABEL,
        tone: "info",
        icon: "clock",
        note: PRICE_CHECK_REVISION_NOTE,
        reason: null,
      };
    }
    return {
      kind: "pending_review",
      label: BOARD_STANDING_LABEL.pending_review,
      tone: "info",
      icon: "clock",
      note: "Your latest changes are with Operations. Clients see the approved version until then.",
      reason: null,
    };
  }
  if (listing.reviewStatus === "needs_revision") {
    return {
      kind: "needs_changes",
      label: BOARD_STANDING_LABEL.needs_changes,
      tone: "warning",
      icon: "square-pen",
      note: "Clients still see the approved version. Fix what Operations asked for, then submit it again.",
      reason: listing.reviewReason ?? null,
    };
  }
  return null;
}

/** The phone's own check, for a listing with an approved version and no verdict. */
function localStanding(
  listing: Listing,
  context: BoardContext,
  shopApproved: boolean,
): BoardStanding {
  const needs = gridgoNeeds(listing, context);

  if (needs.length) {
    return {
      kind: "not_ready",
      label: BOARD_STANDING_LABEL.not_ready,
      tone: "warning",
      icon: "triangle-alert",
      note: needs[0],
    };
  }
  if (!listing.onTheBoard) {
    return {
      kind: "hidden",
      label: BOARD_STANDING_LABEL.hidden,
      tone: "neutral",
      icon: "circle-pause",
      note: HIDDEN_NOTE,
    };
  }
  if (!shopApproved) {
    return {
      kind: "waiting_approval",
      label: BOARD_STANDING_LABEL.waiting_approval,
      tone: "info",
      icon: "clock",
      note: WAITING_NOTE,
    };
  }
  if (context.serviceLive === false) {
    return {
      kind: "not_ready",
      label: BOARD_STANDING_LABEL.not_ready,
      tone: "warning",
      icon: "triangle-alert",
      note: SERVICE_NOT_LIVE,
    };
  }
  return {
    kind: "live",
    label: BOARD_STANDING_LABEL.live,
    tone: "success",
    icon: "circle-check",
    note: null,
  };
}

/**
 * The chip from GRIDGO's matching verdict (`operational.listings[]`).
 *
 * When GRIDGO reports a listing, its verdict wins over everything the phone
 * can work out: a listing GRIDGO matches is Live, full stop, and one it does
 * not match names the first step it lacks. This is what stops a listing that
 * is reaching clients from reading "Not ready yet" because of a check the
 * phone made on its own.
 */
function standingFromReadiness(entry: ListingReadiness): BoardStanding {
  if (entry.ready) {
    return {
      kind: "live",
      label: BOARD_STANDING_LABEL.live,
      tone: "success",
      icon: "circle-check",
      note: null,
    };
  }
  const own = listingOwnSteps(entry);
  const work = own.filter((step) => !REVIEW_CODES.has(step.code));
  if (work.length) {
    return {
      kind: "not_ready",
      label: BOARD_STANDING_LABEL.not_ready,
      tone: "warning",
      icon: "triangle-alert",
      note: work[0].message,
    };
  }
  if (own.some((step) => step.code === "item_inactive")) {
    return {
      kind: "hidden",
      label: BOARD_STANDING_LABEL.hidden,
      tone: "neutral",
      icon: "circle-pause",
      note: HIDDEN_NOTE,
    };
  }
  // Only shop gates hold it. Anything the shop can fix comes before approval,
  // which is a wait.
  const shopStep = entry.missing.find((step) => step.code !== "supplier_not_approved");
  if (shopStep) {
    return {
      kind: "not_ready",
      label: BOARD_STANDING_LABEL.not_ready,
      tone: "warning",
      icon: "triangle-alert",
      note: shopStep.message,
    };
  }
  return {
    kind: "waiting_approval",
    label: BOARD_STANDING_LABEL.waiting_approval,
    tone: "info",
    icon: "clock",
    note: WAITING_NOTE,
  };
}

/** The board's own empty line. One place, so it cannot drift. */
export const EMPTY_BOARD_TITLE = "No products yet";
export const EMPTY_BOARD_BODY =
  "Add a product so clients can see what you print.";

/* --------------------------------------------------------------------------
   Where a listing sits in the shop's accreditation
   -------------------------------------------------------------------------- */

/**
 * One accredited category line, as the board needs it.
 *
 * Read from `/me/supplier-services` rather than the older `/supplier-services`
 * the accreditation screens use, because only that projection carries
 * `acceptedFormats` — which is exactly what a listing inherits. A line whose
 * formats this app could not see would push every listing into overriding them.
 */
export type ServiceLine = {
  id: string;
  categoryCode: string;
  state: string;
  /** The line's usual production time. */
  turnaround: ProductionTime | null;
  formatCodes: string[];
};

export function normalizeServiceLines(body: unknown): ServiceLine[] {
  return collection(body, "services", "supplierServices")
    .map((raw): ServiceLine | null => {
      const id = str(pick(raw, "id", "serviceId"));
      const categoryCode = str(pick(raw, "categoryCode", "category_code"));
      if (!id || !categoryCode) return null;
      return {
        id,
        categoryCode,
        state: str(pick(raw, "state")) ?? "draft",
        turnaround: readServiceLineTime(raw),
        formatCodes: readFormatCodes(
          pick(raw, "acceptedFormats", "formatCodes", "accepted_formats", "fileFormats"),
        ),
      };
    })
    .filter((line): line is ServiceLine => line != null);
}

/** The accredited category line a listing hangs off, if the shop still has it. */
export function serviceLineFor(
  listing: Pick<Listing, "serviceLineId">,
  services: ServiceLine[],
): ServiceLine | null {
  return services.find((service) => service.id === listing.serviceLineId) ?? null;
}

/**
 * What this listing inherits from its service line.
 *
 * Turnaround and accepted formats live on the accreditation line because they
 * follow a production capability, not a single sample. A listing overrides
 * either one when the exception is real.
 */
export function boardContextFor(
  listing: Pick<Listing, "serviceLineId">,
  services: ServiceLine[],
): BoardContext {
  const line = serviceLineFor(listing, services);
  return {
    inheritedTurnaround: line?.turnaround ?? null,
    inheritedFormatCodes: line?.formatCodes ?? [],
    serviceLive: line ? line.state === "live" : null,
  };
}

/** The kind of work a code names, in the chart's own words. */
export function coverageFor(
  catalog: ServiceCatalog | null,
  subcategoryCode: string,
): CatalogCoverage | null {
  if (!catalog) return null;
  for (const category of catalog.categories) {
    const match = category.covers.find((cover) => cover.code === subcategoryCode);
    if (match) return match;
  }
  return null;
}

export function subcategoryName(
  catalog: ServiceCatalog | null,
  subcategoryCode: string,
): string {
  return coverageFor(catalog, subcategoryCode)?.name ?? subcategoryCode;
}

/** One category a shop may file a listing under, and the work inside it. */
export type BoardTarget = {
  service: ServiceLine;
  category: CatalogCategory;
  covers: CatalogCoverage[];
};

/**
 * Where this shop is allowed to put a listing.
 *
 * Accreditation is by category, so the choice on the create screen is one of
 * the shop's own lines — never the whole GRIDGO chart. A line still with
 * Operations counts: a shop waiting on approval is exactly the shop that should
 * be building its board, and nothing it builds is shown to a client until
 * GRIDGO approves it anyway. A removed line does not, because work can no
 * longer reach it.
 */
export function boardTargets(
  catalog: ServiceCatalog | null,
  services: ServiceLine[],
): BoardTarget[] {
  if (!catalog) return [];
  const out: BoardTarget[] = [];

  for (const service of services) {
    if (!isActiveLine(service)) continue;
    const code = resolveCategoryCode(catalog, service.categoryCode);
    const category = catalog.categories.find((entry) => entry.code === code);
    if (!category || !category.covers.length) continue;
    if (out.some((target) => target.category.code === category.code)) continue;
    out.push({ service, category, covers: category.covers });
  }

  return out;
}

/* --------------------------------------------------------------------------
   What the floor says about the board
   -------------------------------------------------------------------------- */

export type BoardPrompt = {
  kind: "empty" | "incomplete" | "ready";
  title: string;
  body: string;
  actionLabel: string;
};

/**
 * The board, counted aloud: "3 listings", "1 listing", "No listings yet".
 *
 * Written as its own sentence rather than a fragment, because both places that
 * say it follow "Open your board." — and a label that reads "Open your board.
 * no listings yet." is a label somebody wrote without listening to it.
 */
export function boardCountLine(count: number): string {
  if (count === 0) return "No listings yet";
  return count === 1 ? "1 listing" : `${count} listings`;
}

/**
 * Whether the job floor should say anything about the board, and what.
 *
 * Home is the job floor and must stay that. So the board only earns space there
 * while it is empty or unfinished — the two states a shop cannot see from
 * anywhere else and can fix in a minute — and once it is done, it drops to a
 * quiet strip of samples that links across. There is exactly one ranking on
 * Home and it belongs to the work; this is a card at the foot, not a rival.
 */
export function boardPrompt(
  listings: Listing[],
  services: ServiceLine[],
  shopApproved: boolean,
): BoardPrompt {
  if (!listings.length) {
    return {
      kind: "empty",
      title: EMPTY_BOARD_TITLE,
      body: shopApproved
        ? "Clients pick a shop by looking at its work. Put up one listing with a photo, a price and how fast you turn it round."
        : "Operations wants at least one finished listing before they accredit you. Build it now and they review it with your shop.",
      actionLabel: "Put something on the board",
    };
  }

  const unfinished = listings.filter(
    (listing) => gridgoNeeds(listing, boardContextFor(listing, services)).length > 0,
  );

  if (unfinished.length) {
    return {
      kind: "incomplete",
      title:
        unfinished.length === 1
          ? "One listing is not finished"
          : `${unfinished.length} listings are not finished`,
      body: `${unfinished[0].name || "A listing"} still needs something before clients can see it. ${
        gridgoNeeds(unfinished[0], boardContextFor(unfinished[0], services))[0]
      }`,
      actionLabel: "Finish your board",
    };
  }

  return {
    kind: "ready",
    title: "Your board",
    body: "What clients see: listings, prices, samples.",
    actionLabel: "Open your board",
  };
}
