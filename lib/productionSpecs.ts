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

/** Production values only. Money and evidence never become specification rows. */
export function productionSpecRows(item: ProductionItem, orderFlow = false): SpecValue[] {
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
    if (orderFlow && key === "box" && item.options?.some((option) => option.label)) continue;
    if (/price|cost|amount|payment|commission|settlement|receipt|file|token|secret/i.test(key)) continue;
    const text = typeof value === "string" ? readableSpec(value) : typeof value === "number" ? String(value) : typeof value === "boolean" ? (value ? "Yes" : "No") : null;
    if (!text) continue;
    const label = readableSpec(key);
    rows.push({ label: label.charAt(0).toUpperCase() + label.slice(1), value: text });
  }
  for (const option of item.options ?? []) {
    if (option.label) rows.push({ label: option.groupName || "Selected option", value: orderFlow ? specName(option.label) : option.label });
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
