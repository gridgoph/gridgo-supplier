import { formatPhpShort, moneyInputValue, parseMoney } from "@/lib/money";

export const services = ["documents", "plans", "scanCopy"] as const;
export type Service = typeof services[number];
export type Product = Exclude<Service, "scanCopy">;
export const titles = { documents: "Documents", plans: "Plans", scanCopy: "Scan and copy" };
export const printerWidths = [24, 36, 42] as const;
export const scannerWidths = [297, 610, 914] as const;
export type PrinterWidth = typeof printerWidths[number];
const planMm: Record<string, number> = { a2: 420, "20x30": 508, a1: 594, "24x36": 610, "30x40": 762, a0: 841, "36x42": 914 };
const scanMm: Record<string, number> = { a4: 210, a3: 297, ...planMm, other: 0 };
export const sizes = { documents: ["a4", "short", "long", "a3"], plans: Object.keys(planMm) };
export const sizeName = (size: string) => size.includes("x") ? size.replace("x", "×") :
  size.startsWith("a") ? size.toUpperCase() : size[0].toUpperCase() + size.slice(1);
export const scannerLabel = (mm: number) => mm === 297 ? "A3" : mm === 610 ? "24 in" : mm === 914 ? "36 in" : mm + " mm";
export const fitsPrinter = (size: string, width: PrinterWidth | null) =>
  width !== 24 || !(size in planMm) || planMm[size] <= 610;
export const scanSizes = (mm: number | null) => Object.keys(scanMm).filter(size => mm && scanMm[size] <= mm);

type Rates<T> = Record<string, Record<string, T>>;
type DocumentSize = "a4" | "short" | "long" | "a3";
type Pricing<T> = { plans?: Record<string, Rates<T>> } & Partial<Record<DocumentSize, Record<string, T>>>;
export type PaperListing = {
  itemId: string;
  supplierServiceId: string;
  name: string;
  productType: Product;
  reviewStatus: string;
  editable: boolean;
  table: boolean;
  conversionPrices?: Partial<Record<DocumentSize, Record<string, number>>>;
  readOnlySizes?: Partial<Record<DocumentSize, string>>;
  readOnlyReason?: string;
  expressPricing: Pricing<number> | null;
  approvedExpressPricing: Pricing<number> | null;
};
export type Scanner = {
  supplierServiceId: string;
  enabled: boolean;
  maxScanWidthMm: number | null;
  scanFeesMinor: Record<string, number>;
};
type Summary = { shopId: string; version: string; services: Record<Service, boolean> };
export type PaperEditor = Summary & {
  canEdit: true;
  twoSided: boolean;
  trueScale: boolean;
  printerWidthInches: PrinterWidth | null;
  needsPrinterWidth: boolean;
  sizes: Record<Product, Record<string, boolean>>;
  listings: PaperListing[];
  minimumScanFeeMinor: number;
  scanners: Scanner[];
};
export type PaperPrices = PaperEditor | (Summary & { canEdit: false });
type ScannerPatch = Pick<Scanner, "supplierServiceId"> & Partial<Pick<Scanner, "enabled" | "maxScanWidthMm">> & {
  scanFeesMinor?: Record<string, number | null>;
};
export type PaperPatch = {
  expectedVersion: string;
  services?: Partial<Summary["services"]>;
  printerWidthInches?: PrinterWidth;
  twoSided?: boolean;
  trueScale?: boolean;
  sizes?: Partial<PaperEditor["sizes"]>;
  listings?: { itemId: string; expressPricing: Pricing<number | null> }[];
  scanners?: ScannerPatch[];
};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validAmounts(values: unknown, minimum = 0) {
  return record(values) && Object.values(values).every(n => typeof n === "number" && Number.isSafeInteger(n) && n >= minimum);
}

function validLegacyGrid({ conversionPrices, readOnlySizes, readOnlyReason }: PaperListing) {
  const reason = (value: unknown) => typeof value === "string" && !!value.trim();
  return (readOnlyReason === undefined || reason(readOnlyReason)) &&
    (readOnlySizes === undefined || (record(readOnlySizes) && Object.entries(readOnlySizes)
      .every(([size, why]) => sizes.documents.includes(size) && reason(why)))) &&
    (conversionPrices === undefined || (record(conversionPrices) && Object.entries(conversionPrices)
      .every(([size, rates]) => sizes.documents.includes(size) && validAmounts(rates, 1) &&
        Object.keys(rates).length > 0 && Object.keys(rates).every(ink => tiers.documents.some(t => t.ink === ink)))));
}

function validPricing(pricing: Pricing<number> | null) {
  if (pricing === null) return true;
  if (!record(pricing)) return false;
  return Object.entries(pricing).every(([key, value]) =>
    key === "plans" ? !!value && Object.values(value).every(rows => rows && Object.values(rows).every(rates => validAmounts(rates, 1))) :
      validAmounts(value, 1));
}

export function readPaperPrices(body: { paperPrices?: PaperPrices }, shopId: string): PaperPrices {
  const row = body?.paperPrices;
  if (!row || !shopId || row.shopId !== shopId || typeof row.version !== "string" || !row.version ||
      typeof row.canEdit !== "boolean" || services.some(k => typeof row.services?.[k] !== "boolean")) {
    throw new Error("Couldn’t confirm this shop’s settings.");
  }
  if (!row.canEdit) return { shopId, version: row.version, services: row.services, canEdit: false };
  if (![row.twoSided, row.trueScale, row.needsPrinterWidth].every(v => typeof v === "boolean") ||
      (row.printerWidthInches !== null && !printerWidths.includes(row.printerWidthInches)) ||
      !Number.isSafeInteger(row.minimumScanFeeMinor) || row.minimumScanFeeMinor < 0 || !Array.isArray(row.listings) || !Array.isArray(row.scanners) ||
      row.listings.some(item => !item?.itemId || typeof item.name !== "string" || !["documents", "plans"].includes(item.productType) ||
        typeof item.editable !== "boolean" || typeof item.table !== "boolean" ||
        !validLegacyGrid(item) || !validPricing(item.expressPricing) || !validPricing(item.approvedExpressPricing)) ||
      row.scanners.some(line => !line?.supplierServiceId || !validAmounts(line.scanFeesMinor) || typeof line.enabled !== "boolean" ||
        (line.maxScanWidthMm !== null && !Number.isSafeInteger(line.maxScanWidthMm))) ||
      (["documents", "plans"] as const).some(type => sizes[type].some(k => typeof row.sizes?.[type]?.[k] !== "boolean"))) {
    throw new Error("Couldn’t read the paper settings.");
  }
  return row;
}

export type Tier = { label: string; hint: string; ink: string; type?: string };
export const tiers: Record<Product, Tier[]> = {
  documents: [
    { label: "B&W", hint: "Black text", ink: "bw" },
    { label: "Light colour", hint: "Some colour", ink: "light" },
    { label: "Full colour", hint: "Mostly colour", ink: "full" },
  ],
  plans: [
    { label: "Whiteprint", hint: "B&W lines", type: "whiteprint", ink: "bw" },
    { label: "Whiteprint", hint: "Colour lines", type: "whiteprint", ink: "colour" },
    { label: "Blue ink", hint: "White paper", type: "blue_ink", ink: "blue" },
    { label: "Blue paper", hint: "Blueprint", type: "blue_paper", ink: "blue" },
  ],
};
export function rate(pricing: Pricing<number> | null, size: string, tier: Tier) {
  const row = tier.type ? pricing?.plans?.[tier.type]?.[size] : pricing?.[size as DocumentSize];
  return row?.[tier.ink] ?? null;
}

// A stored paper row supersedes the entire option row, including omitted tiers.
// The API can quote options only for the specific sizes and inks it returned.
export function listingCell(item: PaperListing, size: string, tier: Tier) {
  const paper = size as DocumentSize;
  const legacy = item.productType === "documents" && !item.table;
  const stored = legacy && item.expressPricing?.[paper];
  const fallback = legacy && !stored ? item.conversionPrices?.[paper] : undefined;
  const amount = fallback ? fallback[tier.ink] ?? null : rate(item.expressPricing, size, tier);
  const locked = !!item.readOnlyReason || !!item.readOnlySizes?.[paper];
  const readOnly = !item.editable || locked || (legacy && !stored && amount === null);
  // Pending conversions have no approved matrix row. The original options
  // may still be live, and the private conversion marker is never projected.
  const approved = item.approvedExpressPricing && (!legacy || item.approvedExpressPricing[paper])
    ? rate(item.approvedExpressPricing, size, tier) : undefined;
  const keep = legacy && amount !== null && (tier.ink !== "light" || !stored ||
    Object.keys(stored).length === 1 || (item.reviewStatus === "pending" && !item.approvedExpressPricing?.[paper]));
  return { key: rateKey(item.itemId, size, tier), amount, approved, readOnly, locked, keep };
}

export class ProtectedPrice extends Error {
  constructor(readonly key: string, readonly price: number, readonly size: string, name: string) {
    super(name + " · " + sizeName(size) + " — enter a new price or keep this one and switch off the size.");
  }
}

// A table box edits both sizes. Never collapse distinct legacy rates into a single field.
export function columns(item: PaperListing) {
  const paired = item.table && item.productType === "plans";
  const boxes = paired ? [["a2", "20x30"], ["a1", "24x36"], ["30x40"], ["a0", "36x42"]] :
    sizes[item.productType].map(size => [size]);
  return boxes.flatMap(box => {
    const same = box.length === 1 || tiers.plans.every(tier =>
      [item.expressPricing, item.approvedExpressPricing].every(pricing => rate(pricing, box[0], tier) === rate(pricing, box[1], tier)));
    return same ? [box] : box.map(size => [size]);
  });
}

export type Draft = Record<string, string | boolean | number>;
export const rateKey = (id: string, size: string, tier: Tier) => [id, size, tier.type, tier.ink].join(":");
export const feeKey = (id: string, size: string) => "fee:" + id + ":" + size;
export const amountText = (minor: number | null | undefined) => minor == null ? "" : moneyInputValue(minor).replace(/\.00$/, "");

function changedAmount(input: string, old: number | null, name: string, minimum?: number) {
  const parsed = parseMoney(input);
  if (!parsed.ok || input.includes(",")) throw new Error(name + " — enter a price in pesos.");
  const value = parsed.minor;
  if (value === old) return undefined;
  if (value === null) return null;
  if (minimum === undefined) {
    if (!value || value % 100) throw new Error(name + " — enter whole pesos above zero.");
  } else if (value < minimum || value > 100_000_000) {
    throw new Error(name + " — enter " + formatPhpShort(minimum) + " to ₱1,000,000.");
  }
  return value;
}

// Only changed leaves go over the wire. A missing rate is distinct from an explicit removal.
export function buildPaperPatch(row: PaperPrices, draft: Draft) {
  const patch: PaperPatch = { expectedVersion: row.version };
  let removed = 0;
  for (const key of services) {
    const value = draft[key];
    if (typeof value === "boolean" && value !== row.services[key]) (patch.services ??= {})[key] = value;
  }
  if (row.canEdit) {
    const width = (draft.width ?? row.printerWidthInches) as PrinterWidth | null;
    if (width && width !== row.printerWidthInches) patch.printerWidthInches = width;
    for (const key of ["twoSided", "trueScale"] as const) {
      const value = draft[key];
      if (typeof value === "boolean" && value !== row[key]) patch[key] = value;
    }
    for (const type of ["documents", "plans"] as const) {
      for (const size of sizes[type]) {
        const value = draft["size:" + size];
        if (typeof value !== "boolean" || value === row.sizes[type][size]) continue;
        if (!fitsPrinter(size, width)) throw new Error("Save your wider size changes before choosing 24 in.");
        ((patch.sizes ??= {})[type] ??= {})[size] = value;
      }
    }
    for (const item of row.listings) {
      if (!item.editable) continue;
      const changes: Pricing<number | null> = {};
      let remaining = 0;
      for (const [size] of columns(item)) {
        for (const tier of tiers[item.productType]) {
          const { key, amount: old, readOnly, keep } = listingCell(item, size, tier);
          if (readOnly) continue;
          const text = draft[key];
          const next = typeof text === "string" ? changedAmount(text, old,
            [item.name, sizeName(size), tier.label, tier.hint].join(" · ")) : undefined;
          if ((next === undefined ? old : next) !== null) remaining++;
          if (next === undefined) continue;
          if (!fitsPrinter(size, width)) throw new Error("Save your wider prices before choosing 24 in.");
          if (next === null && keep && old !== null) throw new ProtectedPrice(key, old, size, item.name + " · " + tier.label);
          if (next === null) removed++;
          const prices = tier.type
            ? (((changes.plans ??= {})[tier.type] ??= {})[size] ??= {})
            : (changes[size as DocumentSize] ??= {});
          prices[tier.ink] = next;
        }
      }
      if (!Object.keys(changes).length) continue;
      if (!remaining) throw new Error("Keep at least one price for " + item.name + ". Switch off sizes to pause them.");
      (patch.listings ??= []).push({ itemId: item.itemId, expressPricing: changes });
    }
    for (const line of row.scanners) {
      const id = line.supplierServiceId;
      const change: ScannerPatch = { supplierServiceId: id };
      const enabled = draft["enabled:" + id];
      if (typeof enabled === "boolean" && enabled !== line.enabled) change.enabled = enabled;
      const mm = Number(draft["mm:" + id] ?? line.maxScanWidthMm);
      if (mm && mm !== line.maxScanWidthMm) change.maxScanWidthMm = mm;
      for (const size of Object.keys(scanMm)) {
        const text = draft[feeKey(id, size)];
        if (typeof text !== "string") continue;
        const next = changedAmount(text, line.scanFeesMinor[size] ?? null, sizeName(size) + " scan fee", row.minimumScanFeeMinor);
        if (next === undefined) continue;
        if (scanMm[size] > mm) throw new Error("Save your wider scan fees before choosing a narrower scanner.");
        if (next === null) removed++;
        (change.scanFeesMinor ??= {})[size] = next;
      }
      if (Object.keys(change).length === 1) continue;
      if (!mm) throw new Error("Choose the widest original your scanner takes.");
      (patch.scanners ??= []).push(change);
    }
  }
  return { patch: Object.keys(patch).length > 1 ? patch : null, removed };
}
