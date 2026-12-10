/**
 * The new Add products flow (gridgo-supplier#347, gridgo-api
 * `docs/PRODUCT_TEMPLATES_API.md` → "Add products catalogue"): Category →
 * Services → Prices → Files → Review. The only place `GET /me/add-products`
 * and the `GET /settings` `addProducts` switch are read.
 *
 * Every name, subtitle, symbol, count, table, unit, minimum, ready chip and
 * note comes from GRIDGO, so a new service is a catalogue edit, not a new
 * screen. The read is defensive: a row that cannot be named is dropped rather
 * than drawn half-empty.
 */

export type AddProductsStatus = "open" | "soon";
export type AddProductsGoLive = "auto" | "review";
export type AddProductsUnitCode = "page" | "sheet" | "pc" | "pack" | "box" | "set" | "shirt" | "dozen";
export type ReadyTimeCode = "same_day" | "next_day" | "2_3_days" | "4_7_days";

const UNIT_CODES: ReadonlySet<string> = new Set<AddProductsUnitCode>([
  "page",
  "sheet",
  "pc",
  "pack",
  "box",
  "set",
  "shirt",
  "dozen",
]);

const READY_CODES: ReadonlySet<string> = new Set<ReadyTimeCode>([
  "same_day",
  "next_day",
  "2_3_days",
  "4_7_days",
]);

export type AddProductsCategory = {
  code: string;
  /** The card's name: GRIDGO's `shortName`, which falls back to the taxonomy name. */
  name: string;
  subtitle: string | null;
  symbol: string | null;
  status: AddProductsStatus;
  openCount: number;
};

export type AddProductsTab = {
  key: string;
  label: string;
  hint: string | null;
  status: AddProductsStatus;
};

export type AddProductsTableRow = {
  key: string;
  label: string;
  hint: string | null;
  renamable: boolean;
};

export type AddProductsTableColumn = {
  key: string;
  label: string;
  hint: string | null;
};

export type AddProductsExtraAxis = {
  key: string;
  label: string;
  values: { key: string; label: string; hint: string | null }[];
};

export type AddProductsPriceNote = {
  title: string | null;
  body: string;
};

export type AddProductsTable = {
  title: string;
  subtitle: string;
  rowHeader: string;
  rows: AddProductsTableRow[];
  columns: AddProductsTableColumn[];
  extraAxis: AddProductsExtraAxis | null;
  notes: string[];
  priceNote: AddProductsPriceNote | null;
};

export type AddProductsUnitChoice = {
  code: AddProductsUnitCode;
  packQty: number | null;
  editable: boolean;
};

export type AddProductsUnits = {
  fixed: AddProductsUnitCode | null;
  choices: AddProductsUnitChoice[];
  default: AddProductsUnitCode;
  allowOther: boolean;
};

export type AddProductsMinimumOrder = {
  default: number;
  word: string;
  hint: string | null;
};

export type AddProductsReadyChips = {
  choices: ReadyTimeCode[];
  default: ReadyTimeCode;
};

export type AddProductsExpressReadyMinutes = {
  choices: number[];
  sameDay: boolean;
  default: number | "same_day";
};

export type AddProductsReadyTime = {
  code: string;
  label: string;
};

/**
 * Whether the shop can save a service's table without choosing a line
 * (gridgo-api `GET /me/add-products` `serviceLine`): `ready` (one line in the
 * category), `choose` (several: the save must name one) or `missing` (none).
 */
export type AddProductsServiceLine = {
  status: "ready" | "choose" | "missing";
  supplierServiceIds: string[];
};

export type AddProductsService = {
  /** Service ID from `add_products_services` (e.g. `ap_flyers`). */
  id: string;
  version: number | null;
  categoryCode: string;
  subcategoryCode: string | null;
  name: string;
  subtitle: string | null;
  symbol: string | null;
  status: AddProductsStatus;
  /** `documents` or `plans` for an Express service, else null. */
  express: string | null;
  /** Service tabs (for example Stickers Per sheet / Per logo). */
  tabs: AddProductsTab[] | null;
  table: AddProductsTable | null;
  units: AddProductsUnits | null;
  minimumOrder: AddProductsMinimumOrder | null;
  readyChips: AddProductsReadyChips | null;
  expressReadyMinutes: AddProductsExpressReadyMinutes | null;
  goLive: AddProductsGoLive;
  /** The shop's own listings already made from this service. */
  addedItemIds: string[];
  /** Each of those listings as GRIDGO stands it now: live, in review or held, with GRIDGO's reasons. */
  added: AddedListing[];
  /**
   * Whether GRIDGO sent both `addedItemIds` and `added` as lists. Only an
   * explicit empty list proves the shop has no listing here; when either is
   * absent, `addedItemIds` and `added` are empty stand-ins and prove nothing
   * (review C1, third confirmation).
   */
  listingsRead: boolean;
  /** The shop's service lines for this service's category; null from a GRIDGO that does not say. */
  serviceLine: AddProductsServiceLine | null;
  /** Raw wire object retained for forward compatibility with later steps. */
  raw: Record<string, unknown>;
};

export type AddProductsCatalogue = {
  categories: AddProductsCategory[];
  services: AddProductsService[];
  readyTimes: AddProductsReadyTime[];
};

/** The words drawn on the Add products steps (report 58944121). */
export const ADD_PRODUCTS_COPY = {
  title: "Add products",
  stepCount: 3,
  category: {
    progress: "Step 1 of 3 · Category",
    title: "What kind of printing?",
    lede: "Pick a category. You can come back and add more.",
    footer: "Tap a category to see its services.",
    soon: "SOON",
  },
  services: {
    progress: "Step 2 of 3 · Service",
    title: "What do you offer?",
    lede: "Tick all that you make. You set prices next.",
    selected: "Selected",
    none: "None yet",
    added: "Added",
    express: "EXPRESS",
    pairExistingHint: "Already added — loads your current prices",
    /**
     * CEO Q4 (6 Dec 2026): with two live lines in one kind of work the shop is
     * told to contact GRIDGO. Wording: CEO answer of 7 December 2026, Q7
     * ("Operations" became "GRIDGO support": shops do not know who Operations is).
     */
    lineChooseHint: "You have more than one service line for this kind of work. Contact GRIDGO support to choose one.",
    next: "Next: Prices",
    nextLocal: "Sunod",
  },
  prices: {
    progressPrefix: "Step 3 of 3 · Price",
    pricePer: "Price per",
    otherUnit: "+ Other",
    minimumOrder: "Minimum order",
    readyIn: "Ready in",
    clientsSee: "Clients see",
    next: "Next",
    nextReadyTime: "Next: ready time",
    nextLocal: "Sunod",
    youCallIt: "you call it:",
    /**
     * A saved price the table can no longer show (CEO answer of 8 December 2026,
     * 2A): paired with `optionsChanged.gone` as
     * "No longer on the table: {service} / {row} / {column} (₱{price}). Contact GRIDGO support to change these prices."
     */
    unshownSupport: "Contact GRIDGO support to change these prices.",
    tapToName: "Tap to name",
  },
  /** "Files you accept" (reference image 5, left). */
  files: {
    progress: "Step 3 of 3 · Files",
    title: "Files you accept",
    lede: "Clients can only send what you tick.",
    sameForAll: "Same for all my services",
    justThis: "Just this service",
    uploadTitle: "Files they upload",
    uploadHint: "Up to 10 files or links per item",
    linksTitle: "Links you accept",
    linksHint: "For big files or designs online",
    helper: "Big files like plans or photobooks? Tick Google Drive or WeTransfer.",
    clientsSee: "Clients see",
    save: "Save",
    saveLocal: "I-save",
  },
  /** "Review and go live" (reference image 5, right). */
  review: {
    progress: "Review",
    title: "How fast is it ready?",
    lede: "Counted from when you accept an Express order, during your opening hours.",
    expressCard: "GOES LIVE ON THE EXPRESS MAP",
    /** Drawn, and said only when every listing in the visit goes live at save (CEO answer of 7 December 2026, Q4). */
    liveOnSave: "Students can order as soon as you save.",
    /** Said instead of `liveOnSave` whenever that is not proved (CEO answer of 7 December 2026, Q4). */
    checkedFirst: "GRIDGO checks this before clients can order.",
    /** Drawn; kept as drawn, made true by the Home entry (CEO answer of 7 December 2026, Q5). */
    editLater: "Change prices or times anytime from Home.",
    /** GRIDGO's own sentence for an empty table (`template_price_required`). */
    noPrices: "Fill at least one price box.",
    /** GRIDGO's own sentence for a ready time it cannot take (`invalid_ready_time`). */
    chooseReady: "Choose one of this service's ready times.",
    /** Opens the service's own prices page from Review. */
    addPrices: "Add prices",
    /** Re-reads the shop's lines after Operations settles them. */
    checkLinesAgain: "Check again",
    /** Re-reads GRIDGO after a save whose answer was lost; never sends. */
    checkSaveAgain: "Check again",
    sameDay: "Same day",
    save: "Save and go live",
    saveLocal: "I-save",
  },
  /** After "Save and go live": each listing as GRIDGO reports it. */
  result: {
    title: "Saved",
    live: "Live",
    inReview: "Pending review",
    held: "On hold",
    home: "Go to Home",
    homeLocal: "Adto sa Home",
  },
  /** A listing that changed on GRIDGO while the shop worked (not drawn; issue question 7 and the PR). */
  /** A table GRIDGO changed under the visit (`invalid_template_options`, review C3). Needs the CEO's wording. */
  optionsChanged: {
    lead: "GRIDGO changed this price table. Check your prices, then save again.",
    gone: "No longer on the table:",
    renamed: "Now called:",
  },
  stale: {
    /** A ready time GRIDGO holds that the chips cannot show. */
    otherTime: "another time",
    gone: "It is no longer on GRIDGO. Saving adds it again.",
    replaced: "It was replaced on GRIDGO. Saving updates the new one.",
    acknowledge: "Got it",
    keepMine: "Keep yours",
    takeTheirs: "Use GRIDGO's",
    conflictsLead: "You and GRIDGO both changed these. Choose one for each:",
    readyTime: "Ready in",
    unit: "Unit",
    minimum: "Minimum order",
  },
  /**
   * Home's way back into the flow (CEO answer of 7 December 2026, Q5;
   * wording confirmed 8 December 2026, 1A).
   */
  home: {
    entry: "Change prices or times",
  },
  /** Leaving the flow before saving (not drawn; listed in the PR). */
  leave: {
    question: "Leave Add products?",
    consequence: "What you entered here is not saved yet.",
    confirm: "Leave",
    cancel: "Keep editing",
  },
} as const;

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const status = (value: unknown): AddProductsStatus => (value === "open" ? "open" : "soon");

const positiveInt = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;

const unitCode = (value: unknown): AddProductsUnitCode | null =>
  typeof value === "string" && UNIT_CODES.has(value) ? (value as AddProductsUnitCode) : null;

const readyCode = (value: unknown): ReadyTimeCode | null =>
  typeof value === "string" && READY_CODES.has(value) ? (value as ReadyTimeCode) : null;

/**
 * On only when GRIDGO says `addProducts.shopFlowEnabled` is exactly `true`;
 * absent, malformed or unread is off. `addProducts.enabled` is deliberately
 * not read: GRIDGO keeps it false for shop callers so older builds, which read
 * it, stay on today's flow.
 */
export function addProductsSwitchedOn(settings: unknown): boolean {
  return record(record(settings)?.addProducts)?.shopFlowEnabled === true;
}

/**
 * Whether the shop has saved anything through Add products, from the board
 * page Home already holds (CEO answer of 7 December 2026, Q5): `true` when a
 * listing on it was saved from a service, `false` when the page is the whole
 * board and none was, `null` when the rest of the board was not read.
 */
export function savedAddProductsOnBoard(
  listings: readonly { template?: { addProductsServiceId?: string } | null }[],
  total: number | undefined,
): boolean | null {
  if (listings.some((listing) => Boolean(listing.template?.addProductsServiceId))) return true;
  return total !== undefined && total <= listings.length ? false : null;
}

/** Whether `GET /me/add-products` lists any service the shop already saved. */
export function hasSavedAddProducts(catalogue: AddProductsCatalogue): boolean {
  return catalogue.services.some((service) => service.addedItemIds.length > 0);
}

/** `addProducts.autoApprove`: Document printing and Plans go live at save. Off unless exactly `true`. */
export function addProductsAutoApprove(settings: unknown): boolean {
  return record(record(settings)?.addProducts)?.autoApprove === true;
}

function normalizeServiceLine(value: unknown): AddProductsServiceLine | null {
  const line = record(value);
  if (!line) return null;
  const lineStatus = line.status;
  if (lineStatus !== "ready" && lineStatus !== "choose" && lineStatus !== "missing") return null;
  const ids = Array.isArray(line.supplierServiceIds)
    ? line.supplierServiceIds.filter((id): id is string => typeof id === "string" && id !== "")
    : [];
  return { status: lineStatus, supplierServiceIds: ids };
}

function normalizeCategory(value: unknown): AddProductsCategory | null {
  const row = record(value);
  const code = text(row?.code);
  const name = text(row?.shortName) ?? text(row?.name);
  if (!row || !code || !name) return null;
  const openCount =
    typeof row.openCount === "number" && Number.isFinite(row.openCount) && row.openCount > 0
      ? Math.floor(row.openCount)
      : 0;
  return {
    code,
    name,
    subtitle: text(row.subtitle),
    symbol: text(row.symbol),
    // A category with nothing open cannot be entered, whatever its status says.
    status: openCount > 0 ? status(row.status) : "soon",
    openCount,
  };
}

function normalizeTabs(value: unknown): AddProductsTab[] | null {
  if (!Array.isArray(value)) return null;
  const out: AddProductsTab[] = [];
  for (const item of value) {
    const row = record(item);
    const key = text(row?.key);
    const label = text(row?.label);
    if (!row || !key || !label) continue;
    out.push({ key, label, hint: text(row.hint), status: status(row.status) });
  }
  return out.length ? out : null;
}

function normalizeTable(value: unknown): AddProductsTable | null {
  const t = record(value);
  if (!t) return null;
  const title = text(t.title);
  const subtitle = text(t.subtitle);
  const rowHeader = text(t.rowHeader);
  if (!title || !subtitle || !rowHeader || !Array.isArray(t.rows) || !Array.isArray(t.columns)) return null;

  const rows: AddProductsTableRow[] = [];
  for (const entry of t.rows) {
    const r = record(entry);
    const key = text(r?.key);
    const label = text(r?.label);
    if (!r || !key || !label) continue;
    rows.push({ key, label, hint: text(r.hint), renamable: r.renamable === true });
  }

  const columns: AddProductsTableColumn[] = [];
  for (const entry of t.columns) {
    const c = record(entry);
    const key = text(c?.key);
    const label = text(c?.label);
    if (!c || !key || !label) continue;
    columns.push({ key, label, hint: text(c.hint) });
  }

  if (!rows.length || !columns.length) return null;

  let extraAxis: AddProductsExtraAxis | null = null;
  const ea = record(t.extraAxis);
  if (ea) {
    const eaKey = text(ea.key);
    const eaLabel = text(ea.label);
    if (eaKey && eaLabel && Array.isArray(ea.values)) {
      const values = ea.values
        .map((v) => {
          const item = record(v);
          const k = text(item?.key);
          const l = text(item?.label);
          return k && l ? { key: k, label: l, hint: text(item?.hint) } : null;
        })
        .filter((v): v is { key: string; label: string; hint: string | null } => v !== null);
      if (values.length >= 2) extraAxis = { key: eaKey, label: eaLabel, values };
    }
  }

  const notes = Array.isArray(t.notes)
    ? t.notes.map(text).filter((n): n is string => n !== null)
    : [];

  const pn = record(t.priceNote);
  const pnBody = text(pn?.body);
  const priceNote: AddProductsPriceNote | null = pnBody
    ? { title: text(pn?.title), body: pnBody }
    : null;

  return { title, subtitle, rowHeader, rows, columns, extraAxis, notes, priceNote };
}

function normalizeUnits(value: unknown): AddProductsUnits | null {
  const u = record(value);
  if (!u) return null;
  const fixed = unitCode(u.fixed);
  const defaultUnit = unitCode(u.default) ?? fixed;
  if (!defaultUnit) return null;
  const choices: AddProductsUnitChoice[] = Array.isArray(u.choices)
    ? u.choices
        .map((entry) => {
          const c = record(entry);
          const code = unitCode(c?.code);
          if (!c || !code) return null;
          return {
            code,
            packQty: positiveInt(c.packQty),
            editable: c.editable === true,
          };
        })
        .filter((c): c is AddProductsUnitChoice => c !== null)
    : [];
  return {
    fixed,
    choices: fixed ? [] : choices,
    default: defaultUnit,
    allowOther: fixed ? false : u.allowOther === true,
  };
}

function normalizeMinimumOrder(value: unknown): AddProductsMinimumOrder | null {
  const m = record(value);
  const def = positiveInt(m?.default);
  const word = text(m?.word);
  if (!m || def === null || !word) return null;
  return { default: def, word, hint: text(m.hint) };
}

function normalizeReadyChips(value: unknown): AddProductsReadyChips | null {
  const r = record(value);
  if (!r || !Array.isArray(r.choices)) return null;
  const choices = r.choices.map(readyCode).filter((c): c is ReadyTimeCode => c !== null);
  const def = readyCode(r.default) ?? choices[0] ?? null;
  if (!choices.length || !def) return null;
  return { choices, default: def };
}

function normalizeExpressReady(value: unknown): AddProductsExpressReadyMinutes | null {
  const e = record(value);
  if (!e || !Array.isArray(e.choices)) return null;
  const choices = e.choices.map(positiveInt).filter((m): m is number => m !== null);
  if (!choices.length) return null;
  const sameDay = e.sameDay === true;
  const def = e.default === "same_day" && sameDay ? "same_day" : positiveInt(e.default) ?? choices[0];
  return { choices, sameDay, default: def };
}

function normalizeReadyTimes(value: unknown): AddProductsReadyTime[] {
  if (!Array.isArray(value)) return [];
  const out: AddProductsReadyTime[] = [];
  for (const item of value) {
    const r = record(item);
    const code = text(r?.code);
    const label = text(r?.label);
    if (code && label) out.push({ code, label });
  }
  return out;
}

function normalizeService(value: unknown): AddProductsService | null {
  const row = record(value);
  const id = text(row?.id);
  const categoryCode = text(row?.categoryCode);
  const name = text(row?.name);
  if (!row || !id || !categoryCode || !name) return null;
  return {
    id,
    version: typeof row.version === "number" ? row.version : null,
    categoryCode,
    subcategoryCode: text(row.subcategoryCode),
    name,
    subtitle: text(row.subtitle),
    symbol: text(row.symbol),
    status: status(row.status),
    express: text(row.express),
    tabs: normalizeTabs(row.tabs),
    table: normalizeTable(row.table),
    units: normalizeUnits(row.units),
    minimumOrder: normalizeMinimumOrder(row.minimumOrder),
    readyChips: normalizeReadyChips(row.readyChips),
    expressReadyMinutes: normalizeExpressReady(row.expressReadyMinutes),
    goLive: row.goLive === "auto" ? "auto" : "review",
    addedItemIds: Array.isArray(row.addedItemIds)
      ? row.addedItemIds.filter((itemId): itemId is string => typeof itemId === "string" && itemId !== "")
      : [],
    added: normalizeAdded(row.added),
    listingsRead: Array.isArray(row.addedItemIds) && Array.isArray(row.added),
    serviceLine: normalizeServiceLine(row.serviceLine),
    raw: row,
  };
}

/** GRIDGO's order is kept: both lists arrive sorted by `sortOrder`. */
export function normalizeAddProducts(body: unknown): AddProductsCatalogue {
  const root = record(body);
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  return {
    categories: list(root?.categories)
      .map(normalizeCategory)
      .filter((row): row is AddProductsCategory => row !== null),
    services: list(root?.services)
      .map(normalizeService)
      .filter((row): row is AddProductsService => row !== null),
    readyTimes: normalizeReadyTimes(root?.readyTimes),
  };
}

export function servicesIn(catalogue: AddProductsCatalogue, categoryCode: string): AddProductsService[] {
  return catalogue.services.filter((service) => service.categoryCode === categoryCode);
}

/**
 * An added service that still opens for editing here: the shop's Plans table,
 * which loads its current prices whichever way the shop reaches it (from
 * Specialized or as Document printing's Express pair), never a second listing.
 */
export function editableWhenAdded(service: AddProductsService): boolean {
  return service.express === "plans" && service.addedItemIds.length > 0 && canPairExpressCompanion(service);
}

/**
 * A service the shop can tick: open, and not already one of its products
 * (Plans excepted: it edits). Opened from Home to change prices or times
 * (`editSaved`, CEO answer of 7 December 2026, Q5), a saved service ticks too
 * and opens with its saved table, never a second listing.
 */
export function canTick(service: AddProductsService, editSaved = false): boolean {
  return service.status === "open" && (service.addedItemIds.length === 0 || editSaved || editableWhenAdded(service));
}

/** A saved service that opens with its current prices on this visit. */
export function editsSavedService(service: AddProductsService, editSaved = false): boolean {
  return service.addedItemIds.length > 0 && (editSaved ? service.status === "open" : editableWhenAdded(service));
}

/** A listing's standing as GRIDGO reports it (`added[]` on `GET /me/add-products`, `items[]` on the save). */
export type ListingStanding = "live" | "in_review" | "held";

export type AddedListing = {
  id: string;
  version: number | null;
  /** Null from a GRIDGO that does not say. */
  status: ListingStanding | null;
  /** GRIDGO's own sentences: each hold, or why it waits for review. */
  reasons: string[];
};

/** The reasons GRIDGO gives for a standing: each hold's message, or the review's. */
export function standingReasons(row: Record<string, unknown>, status: ListingStanding | null): string[] {
  const out: string[] = [];
  if (status === "held" && Array.isArray(row.holds)) {
    for (const hold of row.holds) {
      const message = text(record(hold)?.message);
      if (message) out.push(message);
    }
  }
  if (status === "in_review") {
    const message = text(record(row.review)?.message);
    if (message) out.push(message);
  }
  return out;
}

export function listingStanding(value: unknown): ListingStanding | null {
  return value === "live" || value === "in_review" || value === "held" ? value : null;
}

function normalizeAdded(value: unknown): AddedListing[] {
  if (!Array.isArray(value)) return [];
  const out: AddedListing[] = [];
  for (const entry of value) {
    const row = record(entry);
    const id = text(row?.id);
    if (!row || !id) continue;
    const status = listingStanding(row.status);
    out.push({ id, version: positiveInt(row.version), status, reasons: standingReasons(row, status) });
  }
  return out;
}

/** One of the shop's service lines as `GET /me/supplier-services` sends it. */
export type ShopServiceLine = {
  id: string;
  categoryCode: string | null;
  state: string;
  version: number;
  /** False when GRIDGO sent no version: `version` is then a stand-in, never evidence (review C1). */
  versionRead?: false;
  /** The files and links this line takes, as GRIDGO's codes. */
  acceptedFormats: string[];
};

export function normalizeShopLines(body: unknown): ShopServiceLine[] {
  const list = record(body)?.services;
  if (!Array.isArray(list)) return [];
  const out: ShopServiceLine[] = [];
  for (const entry of list) {
    const row = record(entry);
    const id = text(row?.id);
    if (!row || !id) continue;
    out.push({
      id,
      categoryCode: text(row.categoryCode),
      state: text(row.state) ?? "",
      version: positiveInt(row.version) ?? 1,
      ...(positiveInt(row.version) === null ? { versionRead: false as const } : {}),
      // Codes, or format records ({ code, … }) as a listing projects them.
      acceptedFormats: Array.isArray(row.acceptedFormats)
        ? row.acceptedFormats
            .map((format) => (typeof format === "string" ? format : text(record(format)?.code)))
            .filter((code): code is string => typeof code === "string" && code !== "")
        : [],
    });
  }
  return out;
}

/**
 * Which of the shop's lines a service's table is saved under
 * (`supplierServiceId`). `ready`: GRIDGO uses the one line, nothing is sent.
 * `choose`: the live one (CEO Q4); two live lines, or none, and the shop is
 * told to contact Operations. `missing`: the shop has no line in that kind of
 * work. `unknown` while the shop's lines have not been read.
 */
export type LineChoice =
  | { ok: true; supplierServiceId: string | null }
  | { ok: false; reason: "missing" | "contact_operations" | "unknown" };

export function lineChoiceFor(service: AddProductsService, lines: ShopServiceLine[] | null): LineChoice {
  const line = service.serviceLine;
  if (!line) return { ok: false, reason: "unknown" };
  if (line.status === "ready") return { ok: true, supplierServiceId: null };
  if (line.status === "missing") return { ok: false, reason: "missing" };
  if (!lines) return { ok: false, reason: "unknown" };
  const live = line.supplierServiceIds.filter((id) => lines.some((row) => row.id === id && row.state === "live"));
  if (live.length === 1) return { ok: true, supplierServiceId: live[0] };
  // More than one line and not exactly one live: the shop cannot pick here
  // (CEO Q4), and GRIDGO's default line is never relied on (review C3).
  return { ok: false, reason: "contact_operations" };
}

/**
 * Whether an open service can join the Express pair (Plans alongside Document
 * printing). An already-added Plans table is still eligible so it prefills
 * instead of duplicating (CEO Q5).
 */
export function canPairExpressCompanion(service: AddProductsService): boolean {
  return service.status === "open" && service.table !== null && service.units !== null;
}

/**
 * The cross-category Express companion for Document printing (CEO Q5): when
 * the shop ticks Document printing, offer GRIDGO's open Plans service beside
 * it so the two page "1 of 2, 2 of 2" as drawn.
 */
export function expressPairCompanion(
  catalogue: AddProductsCatalogue | null,
  service: AddProductsService,
): AddProductsService | null {
  if (!catalogue || service.express !== "documents") return null;
  return (
    catalogue.services.find(
      (candidate) =>
        candidate.express === "plans" &&
        candidate.id !== service.id &&
        candidate.categoryCode !== service.categoryCode &&
        canPairExpressCompanion(candidate),
    ) ?? null
  );
}

/**
 * Whether Plans can join Document printing's Express pair: only where GRIDGO
 * says the shop can save Plans (review 358 F1), else offered unticked with why.
 */
export function expressPairAvailable(companion: AddProductsService, lines: ShopServiceLine[] | null): LineChoice {
  return lineChoiceFor(companion, lines);
}

/** Clear wording for the extra Express-pair choice under Document printing. */
export function expressPairLabel(companion: AddProductsService): string {
  return `Also set ${companion.name} prices (Express)`;
}

/** "2 open" — GRIDGO's count, never one the phone made up. */
export function openCountLabel(count: number): string {
  return `${count} open`;
}

/** The "Selected" line from an ordered list of chosen services. */
export function selectedNamesLine(services: AddProductsService[]): string {
  return services.length ? services.map((service) => service.name).join(", ") : ADD_PRODUCTS_COPY.services.none;
}

/** The "Selected" line: ticked names in GRIDGO's order. */
export function selectedLine(services: AddProductsService[], picked: string[]): string {
  const names = services.filter((service) => picked.includes(service.id)).map((service) => service.name);
  return names.length ? names.join(", ") : ADD_PRODUCTS_COPY.services.none;
}

/**
 * The ticked services for one category in paging order (GRIDGO's `sortOrder`,
 * with Plans inserted immediately after Document printing when paired).
 * Shared across Services, Prices and Files so every step reads the same order.
 */
export function selectedServicesFor(
  catalogue: AddProductsCatalogue | null,
  categoryCode: string,
  picked: string[],
  options: { pairWithPlans?: boolean; lines?: ShopServiceLine[] | null; editSaved?: boolean } = {},
): AddProductsService[] {
  if (!catalogue || picked.length === 0) return [];
  const out: AddProductsService[] = [];
  const seen = new Set<string>();
  for (const service of servicesIn(catalogue, categoryCode)) {
    if (!picked.includes(service.id) || !canTick(service, options.editSaved)) continue;
    if (!seen.has(service.id)) {
      seen.add(service.id);
      out.push(service);
    }
    if (options.pairWithPlans && service.express === "documents") {
      const companion = expressPairCompanion(catalogue, service);
      if (companion && !seen.has(companion.id) && expressPairAvailable(companion, options.lines ?? null).ok) {
        seen.add(companion.id);
        out.push(companion);
      }
    }
  }
  return out;
}

/**
 * Route params from Services to Prices: keeps `category` for single-category
 * selections, and passes explicit ordered `services` when the Express pair
 * spans categories (Document printing + Plans).
 */
export function pricesParamsForSelection(
  categoryCode: string,
  selected: AddProductsService[],
): { category: string } | { services: string } {
  const crossesCategory = selected.some((service) => service.categoryCode !== categoryCode);
  if (crossesCategory) {
    return { services: selected.map((service) => service.id).join(",") };
  }
  return { category: categoryCode };
}

/**
 * Resolve the ordered services for the Prices / Files sequence:
 * - explicit `services` list in caller order (e.g. Document printing -> Plans ->
 *   other Documents services), allowing an already-added Plans table when paired
 *   with Document printing so it prefills rather than duplicates; else
 * - ticked services in `categoryCode`, else
 * - all ticked services in the visit, always in GRIDGO's `sortOrder`.
 */
export function resolvePriceSequence(
  catalogue: AddProductsCatalogue | null,
  params: { category?: string; services?: string },
  allPicked: Record<string, string[]>,
  editSaved = false,
): AddProductsService[] {
  if (!catalogue) return [];
  if (params.services) {
    const ids = params.services
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!ids.length) return [];
    const byId = new Map(catalogue.services.map((service) => [service.id, service]));
    const hasDocuments = ids.some((id) => {
      const svc = byId.get(id);
      return Boolean(svc && svc.express === "documents" && canTick(svc, editSaved));
    });
    const seen = new Set<string>();
    const out: AddProductsService[] = [];
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const service = byId.get(id);
      if (!service) continue;
      const allowed =
        canTick(service, editSaved) ||
        (hasDocuments && service.express === "plans" && canPairExpressCompanion(service));
      if (allowed) out.push(service);
    }
    return out;
  }
  if (params.category) {
    return selectedServicesFor(catalogue, params.category, allPicked[params.category] ?? [], { editSaved });
  }
  const allIds = new Set(Object.values(allPicked).flat());
  return catalogue.services.filter((service) => allIds.has(service.id) && canTick(service, editSaved));
}
