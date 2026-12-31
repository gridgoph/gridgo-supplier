import type { Order, ProductionItem } from "@/lib/api";

export type SpecValue = { label: string; value: string };
export function readableSpec(value: string): string {
  return value.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
}

/** Keep published names intact. Some older material names are still codes. */
export function specName(value: string): string {
  if (!value.includes("_")) return value;
  const name = readableSpec(value);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function capitalizeWord(value: string): string {
  const name = specName(value);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function positiveNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function formatMilli(milli: number): string {
  return Number((milli / 1000).toFixed(3)).toString();
}

/** Display abbreviation for measured dimensions (`foot`/`ft` -> `ft`, `metre`/`meter`/`m` -> `m`). */
function displayMeasureUnit(unit: string | null): string | null {
  if (!unit) return null;
  const lower = unit.toLowerCase();
  if (lower === "foot" || lower === "feet" || lower === "ft") return "ft";
  if (lower === "metre" || lower === "metres" || lower === "meter" || lower === "meters" || lower === "m") return "m";
  return unit;
}

function formatMeasured(milli: number, unit: string | null): string {
  const shortUnit = displayMeasureUnit(unit);
  return `${formatMilli(milli)}${shortUnit ? ` ${shortUnit}` : " (unit not recorded)"}`;
}

export type NormalizedProductSelection = {
  name: string | null;
  description: string | null;
  mode: string | null;
  quantity: number | null;
  unit: string | null;
  packQty: number | null;
  size: string | null;
  material: string | null;
  widthMilli: number | null;
  heightMilli: number | null;
  lengthMilli: number | null;
  choices: { group: string; name: string }[];
  rush: boolean;
};

export type NormalizedAgreedTerms = {
  use: string | null;
  placement: string | null;
  recommendedOptions: string | null;
};

/** Units shops commonly type, singular to plural. Anything else keeps the shop's own words. */
const UNIT_PLURALS: Record<string, string> = {
  bag: "bags", book: "books", booklet: "booklets", bottle: "bottles", box: "boxes", bundle: "bundles", card: "cards",
  carton: "cartons", copy: "copies", dozen: "dozens", item: "items", kit: "kits", pack: "packs", pad: "pads", page: "pages",
  pair: "pairs", piece: "pieces", ream: "reams", roll: "rolls", set: "sets", sheet: "sheets", unit: "units",
};
const UNIT_SINGULARS = Object.fromEntries(Object.entries(UNIT_PLURALS).map(([one, many]) => [many, one]));

/** "set of 3 cards" or "box of cards": the last word is not the unit, so the wording stays as typed. */
function describesUnit(unit: string): boolean {
  return /\d|\bof\b/i.test(unit);
}

/** The shop's unit with its last word made singular or plural, or null when that word is not a known unit. */
function inflectUnit(unit: string, plural: boolean): string | null {
  if (describesUnit(unit)) return null;
  const last = /[a-z]+$/i.exec(unit)?.[0];
  if (!last) return null;
  const word = last.toLowerCase();
  const one = Object.hasOwn(UNIT_PLURALS, word) ? word : Object.hasOwn(UNIT_SINGULARS, word) ? UNIT_SINGULARS[word] : null;
  if (!one) return null;
  const next = plural ? UNIT_PLURALS[one] : one;
  if (next === word) return unit;
  const cased = last === last.toUpperCase() ? next.toUpperCase() : last[0] + next.slice(1);
  return unit.slice(0, -last.length) + cased;
}

/** "Per set" for "set" or "sets". An unknown word that looks plural is shown as typed. */
function perUnitLabel(unit: string): string {
  const one = inflectUnit(unit, false);
  if (one) return `Per ${one}`;
  return !describesUnit(unit) && /[^s]s$/i.test(unit) ? unit : `Per ${unit}`;
}

function selectionUnitLabel(mode: string | null, unit: string | null): string | null {
  const shortUnit = displayMeasureUnit(unit);
  switch (mode) {
    case "each":
    case "table":
      return "Per piece";
    case "pack":
      return "Per pack";
    case "area":
      return shortUnit ? `Per sq ${shortUnit}` : "Per sq ft";
    case "length":
      if (shortUnit === "m") return "Per metre";
      if (shortUnit === "ft") return "Per foot";
      return unit ? `Per ${unit}` : "Per length";
    case "unit":
      return unit ? perUnitLabel(unit) : "Per unit";
    case "job":
      return "Whole job";
    case "ask":
      return null;
    default:
      return unit ? `Per ${unit}` : null;
  }
}

/**
 * On Ask preview orders, the client's written size lives in `structuredSpec.size`
 * (not `productSelection.size` or `agreedTerms`). Surface it when present.
 */
function askWrittenSize(
  item: Partial<Pick<ProductionItem, "structuredSpec" | "agreedTerms">>,
  selection: NormalizedProductSelection,
): string | null {
  if (selection.mode !== "ask" && !readAgreedTerms(item)) return null;
  const spec = item.structuredSpec;
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return null;
  const raw = cleanText((spec as Record<string, unknown>).size);
  return raw ? specName(raw) : null;
}

/** True when any line carries a confirmed preview-product selection. */
export function hasProductSelection(order: Pick<Order, "productionItems">): boolean {
  return Boolean(order.productionItems?.some((item) => readProductSelection(item)));
}

/**
 * Real ordered quantity for one line: reads `productSelection.quantity` when a
 * stored selection exists (never falling back to `whole_job`'s dummy `1`).
 */
export function itemOrderedQuantity(item: Pick<ProductionItem, "quantity" | "productSelection">): number | null {
  const selection = readProductSelection(item);
  if (selection) return selection.quantity;
  return positiveNumber(item.quantity);
}

function safePositiveProduct(a: number, b: number): number | null {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a <= 0 || b <= 0) {
    const product = a * b;
    return Number.isFinite(product) && product > 0 && product <= Number.MAX_SAFE_INTEGER ? product : null;
  }
  const product = BigInt(a) * BigInt(b);
  return product <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(product) : null;
}

/**
 * Confirmed physical unit count for one line, used for schedule capacity.
 * - Preview selections: `pack` multiplies `quantity × packQty` safely; other modes use
 *   `quantity` (never multiplying area, length, or page counts). Missing quantity yields 0.
 * - Ordinary lines: positive finite `item.quantity`.
 */
export function itemPhysicalUnits(item: Pick<ProductionItem, "quantity" | "productSelection">): number {
  const selection = readProductSelection(item);
  if (!selection) return positiveNumber(item.quantity) ?? 0;
  if (selection.quantity == null) return 0;
  if (selection.mode === "pack" && selection.packQty != null) {
    return safePositiveProduct(selection.quantity, selection.packQty) ?? selection.quantity;
  }
  return selection.quantity;
}

/**
 * Total physical units for a job's schedule capacity.
 * Preserves legacy `order.quantity` when no preview selection is present;
 * sums confirmed physical quantities across all lines when any line has a selection.
 */
export function orderCapacityUnits(order: Pick<Order, "quantity" | "productionItems">): number {
  if (!hasProductSelection(order)) {
    return Number.isFinite(order.quantity) && order.quantity > 0 ? order.quantity : 0;
  }
  let total = 0;
  for (const item of order.productionItems ?? []) {
    const add = itemPhysicalUnits(item);
    if (total + add <= Number.MAX_SAFE_INTEGER) total += add;
  }
  return total;
}

/**
 * Whole pieces to print for the job, or null when the stored selections cannot say.
 * Stricter than `orderCapacityUnits`, because the shop sends this count to the client:
 * a missing, fractional or overflowing count, a pack with no size, a line without a
 * readable selection, or a custom unit among several lines gives null, never the
 * placeholder `item.quantity`. Area, length and pages never multiply.
 */
export function orderSelectedPieces(order: Pick<Order, "productionItems">): number | null {
  const items = order.productionItems ?? [];
  let total = 0;
  for (const item of items) {
    const selection = readProductSelection(item);
    if (!selection || !Number.isSafeInteger(selection.quantity)) return null;
    if (selection.mode === "unit" && items.length > 1) return null;
    if (selection.mode === "pack" && !Number.isSafeInteger(selection.packQty)) return null;
    const pieces = selection.mode === "pack"
      ? safePositiveProduct(selection.quantity!, selection.packQty!)
      : selection.quantity!;
    if (pieces == null || !Number.isSafeInteger(total + pieces)) return null;
    total += pieces;
  }
  return total > 0 ? total : null;
}

/**
 * The total the printing progress form starts from. An order with no stored
 * selection keeps its first line's quantity, as before.
 */
export function orderProgressTotal(order: Pick<Order, "productionItems">): number | null {
  const items = order.productionItems ?? [];
  // An unreadable selection still marks a preview line, whose `quantity` may be a placeholder.
  if (items.some((item) => item.productSelection != null)) return orderSelectedPieces(order);
  return items[0]?.quantity ?? null;
}

/** Shop's general listing copy on a preview-product line, kept apart from customer choices. */
export function productListingDescription(item: Pick<ProductionItem, "productSelection">): string | null {
  const selection = readProductSelection(item);
  if (!selection?.description) return null;
  if (selection.name && selection.description.toLowerCase() === selection.name.toLowerCase()) return null;
  return selection.description;
}

/**
 * Fallback quantity label when an order has no rider count targets (e.g. handoff).
 * Preserves legacy `order.quantity`; for preview selections, derives strictly from
 * stored `productSelection` and returns null if no reliable count is present.
 */
export function orderFallbackQuantityLabel(order: Pick<Order, "quantity" | "productionItems">): string | null {
  const items = order.productionItems ?? [];
  if (!hasProductSelection(order)) {
    // An unreadable selection still marks a preview line, whose quantity may be a placeholder.
    if (items.some((item) => item.productSelection != null)) return null;
    return typeof order.quantity === "number" && Number.isFinite(order.quantity) ? String(order.quantity) : null;
  }
  if (items.length === 1) {
    const selection = readProductSelection(items[0]);
    if (selection) {
      if (selection.quantity == null) return null;
      if (selection.mode === "pack") {
        const packs = `${selection.quantity.toLocaleString("en-PH")} ${selection.quantity === 1 ? "pack" : "packs"}`;
        return selection.packQty != null ? `${packs} (${selection.packQty} per pack)` : packs;
      }
      if (selection.mode === "unit" && selection.unit) {
        const unit = inflectUnit(selection.unit, selection.quantity !== 1) ?? selection.unit;
        return `${selection.quantity.toLocaleString("en-PH")} ${unit}`;
      }
      return selection.quantity.toLocaleString("en-PH");
    }
  }
  // Several lines add up only when every one is known to count pieces.
  const pieces = orderSelectedPieces(order);
  return pieces == null ? null : `${pieces.toLocaleString("en-PH")} ${pieces === 1 ? "piece" : "pieces"}`;
}

/**
 * Normalise the server's confirmed `productionItems[].productSelection` snapshot.
 * Returns null for non-preview orders or malformed payloads so legacy lines stay untouched.
 */
export function readProductSelection(item: Pick<ProductionItem, "productSelection">): NormalizedProductSelection | null {
  const raw = item.productSelection;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const name = cleanText(record.name);
  const description = cleanText(record.description);
  const mode = cleanText(record.mode)?.toLowerCase() ?? null;
  const quantity = positiveNumber(record.quantity);
  const unit = cleanText(record.unit);
  const packQty = positiveNumber(record.packQty);
  const size = cleanText(record.size);
  const material = cleanText(record.material);
  const widthMilli = positiveNumber(record.widthMilli);
  const heightMilli = positiveNumber(record.heightMilli);
  const lengthMilli = positiveNumber(record.lengthMilli);
  const rush = record.rush === true;
  const choices: { group: string; name: string }[] = [];
  const seenChoices = new Set<string>();
  if (Array.isArray(record.choices)) {
    for (const entry of record.choices) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const choice = entry as Record<string, unknown>;
      const choiceName = cleanText(choice.name);
      if (!choiceName) continue;
      const group = cleanText(choice.group) ?? "Option";
      const display = specName(choiceName);
      const key = `${group.toLowerCase()}::${display.toLowerCase()}`;
      if (seenChoices.has(key)) continue;
      seenChoices.add(key);
      choices.push({ group, name: display });
    }
  }
  const hasAny = Boolean(
    name || description || mode || quantity != null || unit || packQty != null
    || size || material || widthMilli != null || heightMilli != null || lengthMilli != null
    || choices.length || rush,
  );
  if (!hasAny) return null;
  return {
    name,
    description,
    mode,
    quantity,
    unit,
    packQty,
    size,
    material,
    widthMilli,
    heightMilli,
    lengthMilli,
    choices,
    rush,
  };
}

/** Normalise accepted Ask terms (`productionItems[].agreedTerms`), ignoring internal keys. */
export function readAgreedTerms(item: Pick<ProductionItem, "agreedTerms">): NormalizedAgreedTerms | null {
  const raw = item.agreedTerms;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const use = cleanText(record.use);
  const placement = cleanText(record.placement);
  const recommendedOptions = cleanText(record.recommendedOptions);
  if (!use && !placement && !recommendedOptions) return null;
  return { use, placement, recommendedOptions };
}

function previewSelectionRows(item: ProductionItem, selection: NormalizedProductSelection): SpecValue[] {
  const rows: SpecValue[] = [];
  if (selection.name) rows.push({ label: "Product", value: selection.name });
  if (selection.quantity != null) rows.push({ label: "Quantity", value: String(selection.quantity) });
  const unitLabel = selectionUnitLabel(selection.mode, selection.unit);
  if (unitLabel) rows.push({ label: "Unit", value: unitLabel });
  if (selection.packQty != null) rows.push({ label: "Pack size", value: `${selection.packQty} per pack` });
  const packPieces = selection.mode === "pack" ? orderSelectedPieces({ productionItems: [item] }) : null;
  if (packPieces != null) rows.push({ label: "Total pieces", value: packPieces.toLocaleString("en-PH") });
  if (selection.size) rows.push({ label: "Size", value: specName(selection.size) });
  if (selection.material) rows.push({ label: "Material", value: specName(selection.material) });
  if (selection.widthMilli != null) rows.push({ label: "Width", value: formatMeasured(selection.widthMilli, selection.unit) });
  if (selection.heightMilli != null) rows.push({ label: "Height", value: formatMeasured(selection.heightMilli, selection.unit) });
  if (selection.lengthMilli != null) rows.push({ label: "Length", value: formatMeasured(selection.lengthMilli, selection.unit) });

  for (const choice of selection.choices) {
    // Table-mode cells already emit Size/Material above; skip only an exact repeat of those.
    if (selection.size && /^size$/i.test(choice.group) && choice.name.toLowerCase() === specName(selection.size).toLowerCase()) continue;
    if (selection.material && /^material$/i.test(choice.group) && choice.name.toLowerCase() === specName(selection.material).toLowerCase()) continue;
    rows.push({ label: choice.group, value: choice.name });
  }

  const writtenSize = askWrittenSize(item, selection);
  if (writtenSize) {
    const matchesSize = selection.size?.toLowerCase() === writtenSize.toLowerCase()
      || selection.choices.some((choice) => /^size$/i.test(choice.group) && choice.name.toLowerCase() === writtenSize.toLowerCase());
    if (!matchesSize) rows.push({ label: "Requested size", value: writtenSize });
  }

  if (selection.rush) rows.push({ label: "Rush", value: "Yes" });

  const terms = readAgreedTerms(item);
  if (terms?.use) rows.push({ label: "Agreed use", value: terms.use });
  if (terms?.placement) rows.push({ label: "Agreed placement", value: capitalizeWord(terms.placement) });
  if (terms?.recommendedOptions) rows.push({ label: "Recommended options", value: terms.recommendedOptions });
  return rows;
}

/** Compact detail segments for a preview-product line, without repeating choices or money. */
export function previewSelectionHighlights(
  item: Partial<Pick<ProductionItem, "productSelection" | "agreedTerms" | "structuredSpec">>,
): string[] {
  const selection = readProductSelection(item);
  if (!selection) return [];
  const parts: string[] = [];
  const shortUnit = displayMeasureUnit(selection.unit);
  if (selection.widthMilli != null && selection.heightMilli != null) {
    const dim = `${formatMilli(selection.widthMilli)} × ${formatMilli(selection.heightMilli)}`;
    parts.push(shortUnit ? `${dim} ${shortUnit}` : dim);
  } else {
    if (selection.widthMilli != null) parts.push(formatMeasured(selection.widthMilli, selection.unit));
    if (selection.heightMilli != null) parts.push(formatMeasured(selection.heightMilli, selection.unit));
  }
  if (selection.lengthMilli != null) parts.push(formatMeasured(selection.lengthMilli, selection.unit));
  if (selection.packQty != null) parts.push(`${selection.packQty} per pack`);
  if (selection.size) parts.push(specName(selection.size));
  if (selection.material) parts.push(specName(selection.material));
  for (const choice of selection.choices) parts.push(choice.name);
  const writtenSize = askWrittenSize(item, selection);
  if (writtenSize) parts.push(writtenSize);
  if (selection.rush) parts.push("Rush");
  const terms = readAgreedTerms(item);
  if (terms?.use) parts.push(terms.use);
  if (terms?.placement) parts.push(capitalizeWord(terms.placement));
  return distinctIgnoringCase(parts);
}

/** Production values only. Money and evidence never become specification rows. */
export function productionSpecRows(item: ProductionItem): SpecValue[] {
  const selection = readProductSelection(item);
  if (selection) return previewSelectionRows(item, selection);
  const rows: SpecValue[] = [{ label: "Quantity", value: String(item.quantity) }];
  if (item.pricingUnit) rows.push({ label: "Unit", value: readableSpec(item.pricingUnit) });
  if (item.packageQty) rows.push({ label: "Pack size", value: String(item.packageQty) });
  if (item.documentPages) {
    rows.push({ label: "File pages", value: String(item.documentPages.total) });
    rows.push({ label: "Pages to print", value: item.documentPages.range ?? "All pages" });
    rows.push({ label: "Pages per copy", value: String(item.documentPages.printed) });
  }
  const measurement = item.measurement;
  if (measurement) {
    if (measurement.pages != null && !item.documentPages) rows.push({ label: "Pages", value: String(measurement.pages) });
    for (const [key, label] of [["widthMilli", "Width"], ["heightMilli", "Height"], ["lengthMilli", "Length"]] as const) {
      const value = measurement[key];
      if (value != null) rows.push({ label, value: `${value / 1000}${measurement.unit ? ` ${measurement.unit}` : " (unit not recorded)"}` });
    }
  }
  for (const [key, value] of Object.entries(item.structuredSpec ?? {})) {
    // The request's box is a catalogue key for the selected option below.
    if (key === "box" && item.options?.some((option) => option.label)) continue;
    if (/price|cost|amount|payment|commission|settlement|receipt|file|token|secret/i.test(key)) continue;
    const text = typeof value === "string" ? readableSpec(value) : typeof value === "number" ? String(value) : typeof value === "boolean" ? (value ? "Yes" : "No") : null;
    if (!text) continue;
    const label = readableSpec(key);
    rows.push({ label: label.charAt(0).toUpperCase() + label.slice(1), value: text });
  }
  for (const option of item.options ?? []) {
    if (option.label) rows.push({ label: option.groupName || "Selected option", value: specName(option.label) });
  }
  return rows;
}

export function orderProductionItems(order: Pick<Order, "id" | "title" | "quantity" | "size" | "material" | "finish" | "productionItems">): ProductionItem[] {
  if (order.productionItems?.length) return order.productionItems;
  return [{ id: order.id, itemName: order.title, quantity: order.quantity, pricingUnit: null, packageQty: null, measurement: null,
    structuredSpec: { size: order.size, material: order.material, finish: order.finish }, options: [], artworkFileId: null, mockupFileId: null }];
}

/** Keep the first spelling of each value, preferring one written with a capital. */
function distinctIgnoringCase(values: string[]): string[] {
  const kept = new Map<string, string>();
  for (const value of values) {
    const key = value.trim().toLowerCase();
    const held = kept.get(key);
    if (held == null || (held === held.toLowerCase() && value !== value.toLowerCase())) kept.set(key, value.trim());
  }
  return [...kept.values()];
}

/** Compact item specs, using the same production snapshots as the job brief. */
export function orderSpecSummary(order: Parameters<typeof orderProductionItems>[0]): string {
  return orderProductionItems(order).map((item) => {
    const selection = readProductSelection(item);
    if (selection) {
      const qty = selection.quantity;
      const qtyLead = qty != null
        ? (selection.mode === "pack" ? `${qty} ${qty === 1 ? "pack" : "packs"}` : String(qty))
        : null;
      const highlights = previewSelectionHighlights(item);
      const detail = highlights.length ? highlights.join(" · ") : (selection.name || item.itemName);
      return qtyLead ? `${qtyLead} × ${detail}` : detail;
    }
    const rows = productionSpecRows(item);
    // Said once (UX review S-05): a size GRIDGO sends twice, once as its code
    // and once as its name, read "standard / Standard".
    const size = distinctIgnoringCase(
      rows.filter((row) => /\bsize\b/i.test(row.label) && row.label !== "Pack size").map((row) => row.value),
    ).join(" / ");
    const material = rows.find((row) => row.label.toLowerCase() === "material")?.value;
    return [`${item.quantity} × ${size || "size not set"}`, material].filter(Boolean).join(" · ");
  }).join("; ");
}
