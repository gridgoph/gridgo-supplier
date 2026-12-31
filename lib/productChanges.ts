import { formatPhpShort as money } from "@/lib/money";
import {
  categoryLabel,
  modes,
  productName,
  type Product,
  type PriceSummary,
  type ProductDraft,
  type Choices,
} from "@/lib/previewProducts";
import { choiceLine, readProductionChoice, type ProductionTimeBody } from "@/lib/productionDays";
import { fileFormatName } from "@/data/fileFormats";

type Detail = { label: string; old: string; next: string };
type Terms = Map<string, string>;

function describeTime(value?: ProductionTimeBody) {
  const time = value && readProductionChoice({ productionTime: value });
  return time ? choiceLine(time) : "";
}

function terms(d: ProductDraft, summary: PriceSummary | null, choices: Choices) {
  const lines: Terms = new Map();
  const line = choices.lines.find((l) => l.id === d.supplierServiceId);
  const type = choices.catalogue.find((t) => t.code === d.subcategoryCode);
  const category = choices.lines.find((l) => l.categoryCode === d.categoryCode)?.name;
  lines.set("Product name", d.name);
  lines.set("Description", d.description);
  lines.set(
    "Product type",
    (d.custom ? "Custom" : "") +
      (d.custom && d.subcategoryCode ? " · " : "") +
      (type ? productName(type) : (d.subcategoryCode ?? "")),
  );
  lines.set("Category", d.categoryCode ? categoryLabel(d.categoryCode, category ?? d.categoryCode) : "");
  lines.set(
    "Service",
    line ? categoryLabel(line.categoryCode, line.name) + " · " + line.id : (d.supplierServiceId ?? ""),
  );
  const p = d.pricing;
  if (summary) lines.set("How you charge", modes[summary.mode]);
  if (p?.mode === "area" || p?.mode === "ask") {
    if (p.printerMaxWidthFeet) lines.set("Widest print", p.printerMaxWidthFeet + " ft");
    if (p.mode === "area" && p.minWidthMilli && p.minHeightMilli)
      lines.set("Smallest size", p.minWidthMilli / 1000 + " × " + p.minHeightMilli / 1000 + " ft");
  }
  if (p?.mode === "length" && p.minLengthMilli)
    lines.set("Shortest length", p.minLengthMilli / 1000 + " " + p.unit);
  if (summary?.rushFeeMinor != null) lines.set("Rush price", money(summary.rushFeeMinor));
  lines.set("Ready time", describeTime(d.productionTime));
  lines.set("Rush time", describeTime(d.rush?.productionTime));
  lines.set("Preparation", d.prep);
  lines.set("Files accepted", d.formatCodes.map((code) => fileFormatName(code, choices.formats)).join(", "));
  return lines;
}

function rates(summary: PriceSummary | null): Terms {
  const values: Terms = new Map();
  for (const r of summary?.rates ?? []) {
    // A changed pack count or a renamed cell needs the label from BOTH sides.
    const key = summary!.mode + ":" + (r.cellId ?? r.minQty ?? "single");
    values.set(key, r.label + " · " + money(r.priceMinor));
  }
  return values;
}

function extras(d: ProductDraft): Terms {
  return new Map(
    d.groups.flatMap((g) =>
      g.options.map(
        (o) =>
          [
            o.id,
            [
              g.name,
              o.name,
              g.kind === "spec" ? "Required" : "Optional",
              o.active ? money(o.extraMinor) : "Off (" + money(o.extraMinor) + ")",
            ].join(" · "),
          ] as const,
      ),
    ),
  );
}

export function productChanges(p: Product, choices: Choices) {
  const before = p.approved,
    after = p.draft;
  const changes: Detail[] = [];
  if (!before) return changes;
  function compare(a: Terms, b: Terms, label?: string) {
    for (const key of new Set([...a.keys(), ...b.keys()])) {
      const old = a.get(key) || "Off",
        next = b.get(key) || "Off";
      if (old !== next) changes.push({ label: label ?? key, old, next });
    }
  }
  const prices = p.priceComparison;
  compare(terms(before, prices.approved, choices), terms(after, prices.draft, choices));
  compare(rates(prices.approved), rates(prices.draft), "Your price");
  compare(extras(before), extras(after), "Choice");
  if (before.photoFileIds.join() !== after.photoFileIds.join()) {
    const photos = (d: ProductDraft) =>
      d.photoFileIds
        .map((id) => {
          const index = before.photoFileIds.indexOf(id);
          return index < 0 ? "New photo" : index === 0 ? "Original cover" : "Photo " + (index + 1);
        })
        .join(", ");
    changes.push({ label: "Photos · cover first", old: photos(before), next: photos(after) });
  }
  return changes;
}
