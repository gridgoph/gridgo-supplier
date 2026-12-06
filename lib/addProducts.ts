/**
 * The new Add products flow (gridgo-supplier#347, gridgo-api
 * `docs/PRODUCT_TEMPLATES_API.md` → "Add products catalogue"): Category →
 * Services → Prices → Files → Review. The only place `GET /me/add-products`
 * and the `GET /settings` `addProducts` switch are read.
 *
 * Every name, subtitle, symbol and count comes from GRIDGO, so a new service is
 * a catalogue edit, not a new screen. The read is defensive: a row that cannot
 * be named is dropped rather than drawn half-empty.
 */

export type AddProductsStatus = "open" | "soon";

export type AddProductsCategory = {
  code: string;
  /** The card's name: GRIDGO's `shortName`, which falls back to the taxonomy name. */
  name: string;
  subtitle: string | null;
  symbol: string | null;
  status: AddProductsStatus;
  openCount: number;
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
  /** Service tabs (for example Stickers Per sheet / Per logo), read by the price step. */
  tabs: unknown[] | null;
  /** The shop's own listings already made from this service. */
  addedItemIds: string[];
  /** The rest of the service (table, units, minimum, ready chips, options), read by the price step. */
  raw: Record<string, unknown>;
};

export type AddProductsCatalogue = {
  categories: AddProductsCategory[];
  services: AddProductsService[];
  /** Shared ready-time chip definitions returned by `GET /me/add-products`, read by the price step. */
  readyTimes: unknown[];
};

/** The words drawn on the Category and Services steps (report 58944121). */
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
    next: "Next: Prices",
    nextLocal: "Sunod",
  },
} as const;

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const status = (value: unknown): AddProductsStatus => (value === "open" ? "open" : "soon");

/** On only when GRIDGO says exactly `true`; absent, malformed or unread is off. */
export function addProductsSwitchedOn(settings: unknown): boolean {
  return record(record(settings)?.addProducts)?.enabled === true;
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
    tabs: Array.isArray(row.tabs) ? row.tabs : null,
    addedItemIds: Array.isArray(row.addedItemIds)
      ? row.addedItemIds.filter((itemId): itemId is string => typeof itemId === "string" && itemId !== "")
      : [],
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
    readyTimes: list(root?.readyTimes),
  };
}

export function servicesIn(catalogue: AddProductsCatalogue, categoryCode: string): AddProductsService[] {
  return catalogue.services.filter((service) => service.categoryCode === categoryCode);
}

/** A service the shop can tick: open, and not already one of its products. */
export function canTick(service: AddProductsService): boolean {
  return service.status === "open" && service.addedItemIds.length === 0;
}

/** "2 open" — GRIDGO's count, never one the phone made up. */
export function openCountLabel(count: number): string {
  return `${count} open`;
}

/** The "Selected" line: ticked names in GRIDGO's order. */
export function selectedLine(services: AddProductsService[], picked: string[]): string {
  const names = services.filter((service) => picked.includes(service.id)).map((service) => service.name);
  return names.length ? names.join(", ") : ADD_PRODUCTS_COPY.services.none;
}

/**
 * The ticked, still-tickable services for one category in GRIDGO's order.
 * Shared with the price step (next PR) so every step reads the exact same selection.
 */
export function selectedServicesFor(
  catalogue: AddProductsCatalogue | null,
  categoryCode: string,
  picked: string[],
): AddProductsService[] {
  if (!catalogue || picked.length === 0) return [];
  return servicesIn(catalogue, categoryCode).filter(
    (service) => picked.includes(service.id) && canTick(service),
  );
}
