import type { PublishedFileFormat } from "@/data/fileFormats";
import { ApiError, apiErrorCode } from "@/lib/apiErrors";
import { formatPhpShort } from "@/lib/money";
import type { ProductionTimeBody } from "@/lib/productionDays";

export const modes = {
  each: "Per piece",
  area: "Per square foot",
  table: "Size and material",
  pack: "Per pack",
  length: "Per metre or foot",
  job: "One price for the whole job",
  unit: "My own unit",
  ask: "Ask me for a price",
};
export type Mode = keyof typeof modes;
type Rate = { priceMinor: number };
type ClientRate = { clientPriceMinor: number; serviceFeeMinor?: number };
export type Cell = { id: string; size: string; material: string };
type Pricing<T> =
  | { mode: "each"; tiers: ({ minQty: number } & T)[] }
  | { mode: "table"; cells: (Cell & T)[] }
  | { mode: "ask"; printerMaxWidthFeet?: number }
  | ({
      mode: "area";
      printerMaxWidthFeet?: number;
      minWidthMilli?: number;
      minHeightMilli?: number;
    } & Partial<T>)
  | ({ mode: "length"; unit?: "metre" | "foot"; minLengthMilli?: number } & Partial<T>)
  | ({ mode: "pack"; packQty?: number } & Partial<T>)
  | ({ mode: "unit"; unit: string } & Partial<T>)
  | ({ mode: "job" } & Partial<T>);

type Group<T> = { name: string; kind: "spec" | "addon"; options: ({ id: string; name: string } & T)[] };
export type ProductDraft = {
  name: string;
  description: string;
  prep: string;
  custom: boolean;
  categoryCode?: string;
  subcategoryCode?: string;
  supplierServiceId?: string;
  pricing?: Pricing<Rate>;
  groups: Group<{ active: boolean; extraMinor: number }>[];
  productionTime?: ProductionTimeBody;
  rush?: { productionTime: ProductionTimeBody; feeMinor: number };
  photoFileIds: string[];
  formatCodes: string[];
};
export const paperCategory = "document_publication";
// The plan's picker order and labels. A category or type outside it follows
// in GRIDGO's order under its own name.
const planCategories = [
  [paperCategory, "Paper"],
  ["marketing_collateral", "Marketing"],
  ["corporate_event_merch", "Merchandise"],
  ["recognition_awards_signage", "Awards", "Awards and signs"],
  ["specialized_prototyping", "Specialty"],
];
const planTypes = [
  "custom_apparel",
  "tarpaulins_outdoor_banners",
  "business_cards",
  "flyers",
  "drinkware",
  "booth_panels",
  "stickers_packaging_labels",
  "posters_standees",
  "three_d_printing_scale_models",
  "business_store_signages",
  "brochures",
  "binding_hardbound",
  "id_photos",
  "tote_bags",
  "lanyards_id_accessories",
  "corporate_giveaways",
  "certificates_diplomas",
  "plaques_trophies",
  "medals_ribbons",
  "packaging_box_production",
];
function planned<T extends { code: string }>(rows: T[], codes: string[]) {
  const place = (code: string) => (codes.includes(code) ? codes.indexOf(code) : codes.length);
  return [...rows].sort((a, b) => place(a.code) - place(b.code));
}
/** The plan's short name. `full` is the wording beside "Where does it fit?". */
export function categoryLabel(code: string, name: string, full = false) {
  const match = planCategories.find((c) => c[0] === code);
  return match ? ((full && match[2]) || match[1]) : name;
}
/** Paper is always offered: its price tables need no service. */
export function pickerCategories(categories: Category[]) {
  const rows = categories.some((c) => c.code === paperCategory)
    ? categories
    : [{ code: paperCategory, name: "Paper" }, ...categories];
  return planned(
    rows.map(({ code, name }) => ({ code, label: categoryLabel(code, name) })),
    planCategories.map((c) => c[0]),
  );
}

export type PaperDestination = import("@/lib/paperPrices").Service;
export type PriceSummary = {
  mode: Mode;
  rates: { label: string; priceMinor: number; minQty?: number; cellId?: string }[];
  rushFeeMinor: number | null;
};
export type RevisionSection = "prices" | "photos" | "time" | "files";
export type Product = {
  submitAction: "review" | "immediate" | "incomplete" | "unavailable" | null;
  paperDestination: PaperDestination | null;
  priceComparison: { approved: PriceSummary | null; draft: PriceSummary | null };
  id: string;
  supplierId: string;
  version: number;
  status: "approved" | "pending" | "needs_revision" | "draft";
  reason: string | null;
  revisionSection?: RevisionSection | null;
  paused: boolean;
  approvedVersion: number | null;
  draft: ProductDraft;
  approved: ProductDraft | null;
  photos: { fileId: string }[];
};

const revisionSections = new Set<RevisionSection>(["prices", "photos", "time", "files"]);
export function revisionTarget(product: Pick<Product, "revisionSection">): RevisionSection | null {
  const section = product.revisionSection;
  return section && revisionSections.has(section) ? section : null;
}
export type Selection = {
  optionIds: string[];
  quantity: number;
  rush: boolean;
  cellId?: string;
  widthMilli?: number;
  heightMilli?: number;
  lengthMilli?: number;
};
export type ProductPreview = {
  item: {
    name: string;
    description: string;
    prep: string;
    formatCodes: string[];
    photos: { fileId: string }[];
    clientFromPriceMinor: number | null;
    pricing: Pricing<ClientRate>;
    groups: Group<{ clientExtraMinor: number }>[];
    productionTime: ProductionTimeBody;
    rush?: { productionTime: ProductionTimeBody; clientFeeMinor: number };
  };
  quote: {
    priceMinor: number | null;
    serviceFeeMinor?: number | null;
    clientItemSubtotalMinor: number | null;
    productionTime: ProductionTimeBody;
  };
};
export type ProductLine = {
  id: string;
  categoryCode: string;
  name: string;
  state: string;
  /** Omitted when the shop has no consistent working day. */
  dayMinutes?: number;
};
export type PriceDraft = Pick<ProductDraft, "subcategoryCode" | "groups"> & {
  pricing: NonNullable<ProductDraft["pricing"]>;
  rush?: { feeMinor: number };
};
export type PricePreview = {
  item: Pick<ProductPreview["item"], "pricing" | "groups" | "clientFromPriceMinor"> & {
    requiredExtraMinor: number;
    rush?: { clientFeeMinor: number };
  };
  quote?: {
    priceMinor: number | null;
    serviceFeeMinor?: number | null;
    clientItemSubtotalMinor: number | null;
    extrasMinor?: number;
    clientExtrasMinor?: number;
  };
};
type Category = { code: string; name: string; supplierServiceIds: string[] };
export type ProductStarter = Required<
  Pick<ProductDraft, "name" | "description" | "pricing" | "groups" | "formatCodes" | "productionTime">
>;
export type ProductOption = Category & {
  starter?: ProductStarter;
  categoryCode: string;
  examples: string[];
  imageUrl: string | null;
  usable: boolean;
  paperDestination: PaperDestination | null;
};
export type ProductOptions = {
  services: (Omit<ProductLine, "name"> & { usable: boolean; expressAskPriceOnly: boolean })[];
  categories: Category[];
  productTypes: ProductOption[];
};
export type Choices = {
  categories: Category[];
  catalogue: ProductOption[];
  lines: ProductLine[];
  types: ProductOption[];
  paper: ProductOption[];
  formats: PublishedFileFormat[];
};

export function productChoices(
  { services, categories, productTypes }: ProductOptions,
  formats: PublishedFileFormat[],
): Choices {
  const lines: ProductLine[] = [];
  for (const row of services) {
    if (!row.usable || row.expressAskPriceOnly || row.state === "withdrawn") continue;
    const category = categories.find(
      (c) => c.code === row.categoryCode && c.supplierServiceIds.includes(row.id),
    );
    if (category) lines.push({ ...row, name: category.name });
  }
  // Discovery includes types outside the shop's services. Only types with a
  // matching usable line participate in the editor or batch.
  const catalogue = planned(productTypes.filter((t) => !t.paperDestination), planTypes);
  return {
    categories,
    catalogue,
    lines,
    formats,
    paper: productTypes.filter((t) => t.paperDestination),
    types: catalogue.filter(
      (t) =>
        t.usable &&
        lines.some((l) => l.categoryCode === t.categoryCode && t.supplierServiceIds.includes(l.id)),
    ),
  };
}

export function productName(type: ProductOption) {
  return type.starter?.name || type.name;
}

const aliases: Record<string, string> = {
  custom_apparel: "shirts tshirts uniforms",
  tarpaulins_outdoor_banners: "tarps",
  business_cards: "calling cards",
  flyers: "leaflets",
  drinkware: "mugs cups",
  booth_panels: "events displays",
  posters_standees: "paper prints",
  three_d_printing_scale_models: "3d models prototypes",
  binding_hardbound: "books thesis booklets",
  corporate_giveaways: "gifts",
  scan_copy: "photocopy",
};

export function matchingProducts(types: ProductOption[], query: string) {
  const words = query
    .toLowerCase()
    .split(/[\s_-]+/)
    .filter(Boolean);
  return types.filter((t) => {
    const text = [productName(t), t.name, t.code, aliases[t.code], ...t.examples]
      .join(" ")
      .toLowerCase()
      .replace(/[_-]/g, " ");
    return words.every((w) => text.includes(w));
  });
}

export function eligibleLines(c: Choices, code?: string) {
  if (!code) return c.lines;
  const type = c.types.find((t) => t.code === code);
  return c.lines.filter(
    (l) => type?.categoryCode === l.categoryCode && type.supplierServiceIds.includes(l.id),
  );
}

export const statusLabels = {
  approved: "Approved",
  pending: "Pending review",
  needs_revision: "Needs changes",
  draft: "Draft",
};
export function unitLabel(p: NonNullable<ProductDraft["pricing"]> | ProductPreview["item"]["pricing"]) {
  switch (p.mode) {
    case "length":
      return p.unit ?? "metre";
    case "unit":
      return p.unit;
    case "pack":
      return p.packQty ? "pack of " + p.packQty : "pack";
    case "area":
      return "sq ft";
    case "job":
      return "job";
    case "ask":
      return "order";
    default:
      return "piece";
  }
}
export function income(d: ProductDraft) {
  const p = d.pricing;
  if (!p) return "No price yet";
  if (p.mode === "ask") return "Ask for a price";
  const rates = p.mode === "each" ? p.tiers : p.mode === "table" ? p.cells : [p];
  let amount = Math.min(...rates.map((r) => r.priceMinor ?? Infinity));
  for (const group of d.groups)
    if (group.kind === "spec") {
      const active = group.options.filter((o) => o.active);
      if (active.length) amount += Math.min(...active.map((o) => o.extraMinor));
    }
  return Number.isFinite(amount)
    ? "You get from " + formatPhpShort(amount) + " per " + unitLabel(p)
    : "No price yet";
}

export const shopHoursMessage =
  "In Shop hours, set the same number of usual hours on each open day. Give shorter days their own hours.";

export function productError(error: unknown) {
  const code = apiErrorCode(error);
  if (code === "production_day_length_unavailable" || code === "invalid_schedule") return shopHoursMessage;
  if (code === "paper_prices_required") return "Open Paper and prices to change this service.";
  if (code === "service_not_live") return "This service needs to be live. Check Services you offer.";
  if (code === "product_stale")
    return "Someone changed this product. Reopen it from Products to use the latest version.";
  if (code === "product_name_taken") return "Choose a different name for your copy.";
  if (code === "file_not_ready") return "Replace the unavailable photo with a new upload from this shop.";
  if (error instanceof ApiError) {
    if (error.status === 404) return "GRIDGO could not find this product. Try again or reopen Products.";
    if (error.status === 403)
      return "This product or preview is unavailable for this shop. Return to My shop.";
    const body = error.body;
    const details = body && typeof body === "object" && "details" in body ? body.details : body;
    const field = details && typeof details === "object" && "field" in details ? details.field : null;
    switch (field) {
      case "rush":
        return "Choose a rush time faster than your usual time.";
      case "formatCodes":
        return "Choose an available file type or link.";
      case "supplierServiceId":
      case "categoryCode":
      case "subcategoryCode":
        return "Check your product type and choose an eligible service for this shop.";
      case "printerMaxWidthFeet":
        return "Enter the widest print your printer takes, from 1 to 20 feet.";
      case "priceMinor":
        return "Check the price or change the sample size or quantity.";
    }
    if (error.status === 400) return "Check the product details, prices and choices, then try again.";
  }
  return "Could not reach GRIDGO. Check your connection and try again.";
}
