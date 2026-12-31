import type { images } from "@/constants/images";
import { parseMoney, moneyInputValue } from "@/lib/money";
import {
  choiceProblem,
  choiceWindow,
  productionTimeBody,
  readProductionChoice,
  timeMinutes,
  type ProductionChoice,
} from "@/lib/productionDays";
import {
  eligibleLines,
  modes,
  shopHoursMessage,
  type Choices,
  type Mode,
  type ProductDraft,
  type ProductLine,
  type Selection,
  type PriceDraft,
  type ProductOption,
} from "@/lib/previewProducts";

type Illustration = keyof typeof images.previewProducts;
type Pattern = [Illustration, Mode, string, string[]];
const patterns: Record<string, Pattern> = {
  custom_apparel: ["w-shirts", "each", "Size", ["S", "M", "L", "XL"]],
  tarpaulins_outdoor_banners: ["w-banner", "area", "Edges", ["Eyelets", "Pole pockets"]],
  business_cards: ["w-cards", "each", "Paper", ["Matte", "Gloss"]],
  flyers: ["w-flyers", "each", "Sides", ["Front only", "Both sides"]],
  drinkware: ["w-mug", "each", "Inner colour", ["White"]],
  stickers_packaging_labels: ["w-labels", "pack", "Cut", ["Round", "Square"]],
  posters_standees: ["w-poster", "table", "Finish", ["Plain", "Laminated"]],
  three_d_printing_scale_models: ["w-model", "ask", "Material", ["PLA", "Resin"]],
  business_store_signages: ["w-sign", "area", "Finish", ["Matte", "Gloss"]],
  brochures: ["w-brochure", "table", "Fold", ["Tri-fold", "Half fold"]],
  binding_hardbound: ["w-book", "each", "Cover", ["Black", "Blue"]],
  id_photos: ["w-photos", "pack", "Background", ["White", "Blue"]],
  lanyards_id_accessories: ["w-lanyard", "each", "Clip", ["Hook", "Buckle"]],
  corporate_giveaways: ["w-gift", "pack", "Ink", ["Black"]],
  certificates_diplomas: ["w-cert", "table", "Border", ["Plain", "Gold"]],
  plaques_trophies: ["w-trophy", "each", "Base", ["Black", "Wood"]],
  medals_ribbons: ["w-medal", "each", "Ribbon", ["Red", "Blue"]],
  packaging_box_production: ["w-box", "pack", "Stock", ["Kraft", "White"]],
  tote_bags: ["w-bag", "each", "Colour", ["Natural", "Black"]],
  booth_panels: ["w-booth", "ask", "Use", ["Indoor", "Outdoor"]],
};
export const illustration = (code?: string): Illustration =>
  code ? (patterns[code]?.[0] ?? "w-tag") : "more";
export const banner = "tarpaulins_outdoor_banners";
export function wholePesos(code?: string) {
  return (
    !!code &&
    [
      "custom_apparel",
      "flyers",
      "business_cards",
      "brochures",
      "id_photos",
      "stickers_packaging_labels",
    ].includes(code)
  );
}
let sequence = 0;
export const newId = () => "choice-" + Date.now() + "-" + ++sequence;
export function starter(type: ProductOption | null, line?: ProductLine, name = ""): ProductDraft {
  if (type && (type.paperDestination || !type.usable)) throw new Error("Choose an available product.");
  const sample = type?.starter;
  if (sample && type) {
    // Whitelist example fields. Only the selected type and shop determine routing.
    const { pricing } = sample;
    return {
      name: sample.name,
      description: sample.description,
      prep: "",
      custom: false,
      categoryCode: type.categoryCode,
      subcategoryCode: type.code,
      supplierServiceId: line?.id,
      pricing:
        pricing.mode === "each"
          ? { mode: pricing.mode, tiers: pricing.tiers.map((tier) => ({ ...tier })) }
          : pricing.mode === "table"
            ? { mode: pricing.mode, cells: pricing.cells.map((cell) => ({ ...cell })) }
            : { ...pricing },
      groups: sample.groups.map((group) => ({
        ...group,
        options: group.options.map((option) => ({ ...option })),
      })),
      photoFileIds: [],
      formatCodes: [...sample.formatCodes],
      productionTime: { ...sample.productionTime },
    };
  }
  const [, mode, group, names] = patterns[type?.code ?? ""] ?? ["more", "ask", "Style", ["Standard"]];
  const pricing: ProductDraft["pricing"] =
    mode === "each"
      ? { mode, tiers: [] }
      : mode === "table"
        ? { mode, cells: [] }
        : mode === "unit"
          ? { mode, unit: "" }
          : { mode };
  return {
    name: (type?.name ?? name).trim().slice(0, 70),
    description: "",
    prep: "",
    custom: !type,
    categoryCode: type?.categoryCode ?? line?.categoryCode,
    subcategoryCode: type?.code,
    supplierServiceId: line?.id,
    pricing,
    groups: [
      {
        name: group,
        kind: "spec",
        options: names.map((name) => ({ id: newId(), name, active: true, extraMinor: 0 })),
      },
    ],
    photoFileIds: [],
    formatCodes: [],
  };
}

const pesos = (value?: number) => (value == null ? "" : moneyInputValue(value).replace(/\.00$/, ""));
const measure = (value?: number) => (value == null ? "" : String(value / 1000));
export const newCell = () => ({ id: newId(), price: "" });
export const newOption = () => ({ id: newId(), name: "", active: true, extra: "" });

// Keep incomplete keyboard input and stable choice IDs until the owner saves.
// Each mode keeps its own rates if the owner switches back before saving.
export function editForm(d: ProductDraft) {
  const p = d.pricing;
  const cells = p?.mode === "table" ? p.cells : [];
  const sizes = cells.length ? [...new Set(cells.map((c) => c.size))] : [""];
  const materials = cells.length ? [...new Set(cells.map((c) => c.material))] : [""];
  const matrix = sizes.map((size) =>
    materials.map((material) => {
      const cell = cells.find((c) => c.size === size && c.material === material);
      return cell ? { id: cell.id, price: pesos(cell.priceMinor) } : newCell();
    }),
  );
  const rates: Partial<Record<Mode, string>> = {};
  if (p && "priceMinor" in p) rates[p.mode] = pesos(p.priceMinor);
  return {
    name: d.name,
    description: d.description,
    prep: d.prep,
    custom: d.custom,
    categoryCode: d.categoryCode,
    subcategoryCode: d.subcategoryCode,
    supplierServiceId: d.supplierServiceId,
    photoFileIds: d.photoFileIds,
    samplePhotoId: undefined as string | undefined,
    formatCodes: d.formatCodes,
    groups: d.groups.map((g) => ({
      ...g,
      options: g.options.map(({ extraMinor, ...o }) => ({
        ...o,
        extra: extraMinor ? pesos(extraMinor) : "",
      })),
    })),
    time: readProductionChoice(d),
    rush: !!d.rush,
    rushTime: d.rush ? readProductionChoice(d.rush) : null,
    rushFee: pesos(d.rush?.feeMinor),
    mode: p?.mode ?? ("ask" as Mode),
    rates,
    sizes,
    materials,
    matrix,
    cellOrder: cells.map((c) => c.id),
    tiers:
      p?.mode === "each" && p.tiers.length
        ? p.tiers.map((t) => ({ qty: String(t.minQty), price: pesos(t.priceMinor) }))
        : [{ qty: "1", price: "" }],
    width: p && (p.mode === "area" || p.mode === "ask") ? String(p.printerMaxWidthFeet ?? "") : "",
    minW: p?.mode === "area" ? measure(p.minWidthMilli) : "",
    minH: p?.mode === "area" ? measure(p.minHeightMilli) : "",
    pack: p?.mode === "pack" ? String(p.packQty ?? "") : "",
    unit: p?.mode === "unit" ? p.unit : "",
    lengthUnit: p?.mode === "length" ? (p.unit ?? "metre") : ("metre" as "foot" | "metre"),
    minLength: p?.mode === "length" ? measure(p.minLengthMilli) : "",
  };
}
export type Form = ReturnType<typeof editForm>;
export type Update = (change: Partial<Form>) => void;

export function milli(value: string) {
  if (!/^\d{1,4}(\.\d{1,3})?$/.test(value)) return 0;
  const [whole, decimal = ""] = value.split(".");
  return Number(whole) * 1000 + Number(decimal.padEnd(3, "0"));
}
export function count(value: string, max = 100000, min = 1) {
  const n = Number(value);
  return /^\d+$/.test(value) && n >= min && n <= max ? n : 0;
}
function price(value: string, zero = false) {
  // The shared parser accepts grouped pesos. Never strip separators from a
  // product amount: a pasted decimal comma would multiply the rate by 100.
  if (!/^\d+(?:\.\d{0,2})?$/.test(value.trim()))
    throw new Error("Enter pesos without commas or spaces. Use a decimal point, like 5.50.");
  const parsed = parseMoney(value);
  if (!parsed.ok || parsed.minor == null || parsed.minor > 99999999 || (!zero && !parsed.minor))
    throw new Error(
      "Enter a price " + (zero ? "from ₱0" : "above ₱0") + " up to ₱999,999.99 with at most two decimals.",
    );
  return parsed.minor;
}
function unique(names: string[]) {
  const keys = names.map((name) => name.trim().toLowerCase());
  return !keys.includes("") && new Set(keys).size === keys.length;
}
function pricing(f: Form, complete: boolean): NonNullable<ProductDraft["pricing"]> {
  const mode = f.mode;
  function base(value: string) {
    const amount = price(value);
    if (wholePesos(f.subcategoryCode) && amount % 100)
      throw new Error("Use whole pesos for this product type.");
    return amount;
  }
  const needPrice = "Enter at least one price.";
  if (mode === "each") {
    let last = 0;
    const tiers = f.tiers
      .filter((t) => t.price)
      .map((t) => {
        const minQty = count(t.qty);
        if (minQty <= last) throw new Error("Use increasing whole quantities from 1 to 100,000.");
        last = minQty;
        return { minQty, priceMinor: base(t.price) };
      });
    if (complete && !tiers.length) throw new Error(needPrice);
    return { mode, tiers };
  }
  if (mode === "table") {
    const cells = f.matrix.flatMap((row, i) =>
      row.flatMap((c, j) =>
        c.price
          ? [
              {
                id: c.id,
                size: f.sizes[i].trim(),
                material: f.materials[j].trim(),
                priceMinor: base(c.price),
              },
            ]
          : [],
      ),
    );
    if (complete && !cells.length) throw new Error(needPrice);
    if (
      cells.length &&
      (!unique(f.sizes.filter((x) => x.trim())) ||
        !unique(f.materials.filter((x) => x.trim())) ||
        cells.some((c) => !c.size || !c.material))
    )
      throw new Error("Give each size and material a different name.");
    const order = (id: string) => (f.cellOrder.includes(id) ? f.cellOrder.indexOf(id) : Infinity);
    cells.sort((a, b) => order(a.id) - order(b.id));
    return { mode, cells };
  }
  if (mode === "ask" || mode === "area") {
    const printerMaxWidthFeet = count(f.width, 20) || undefined;
    if ((f.width || (complete && (mode === "area" || f.subcategoryCode === banner))) && !printerMaxWidthFeet)
      throw new Error("Enter a printer width from 1 to 20 feet.");
    if (mode === "ask") return { mode, printerMaxWidthFeet };
  }
  const value = f.rates[mode];
  const priceMinor = value ? (mode === "pack" ? base(value) : price(value)) : undefined;
  if (complete && !priceMinor) throw new Error(needPrice);
  switch (mode) {
    case "pack": {
      const packQty = count(f.pack, 10000, 2) || undefined;
      if ((complete || f.pack) && !packQty) throw new Error("Enter 2 to 10,000 pieces per pack.");
      return { mode, priceMinor, packQty };
    }
    case "unit":
      if (complete && !f.unit.trim()) throw new Error("Name your unit.");
      return { mode, priceMinor, unit: f.unit.trim() };
    case "length": {
      const minLengthMilli = milli(f.minLength) || undefined;
      if ((complete || f.minLength) && !minLengthMilli)
        throw new Error("Enter the shortest length with up to three decimals.");
      return { mode, priceMinor, unit: f.lengthUnit, minLengthMilli };
    }
    case "area": {
      const printerMaxWidthFeet = count(f.width, 20) || undefined;
      const minWidthMilli = milli(f.minW) || undefined,
        minHeightMilli = milli(f.minH) || undefined;
      if (
        ((complete || f.minW) && !minWidthMilli) ||
        ((complete || f.minH) && !minHeightMilli) ||
        (minWidthMilli ?? 0) > (printerMaxWidthFeet ?? 20) * 1000
      )
        throw new Error("Enter positive dimensions with up to three decimals within your printer width.");
      return { mode, priceMinor, printerMaxWidthFeet, minWidthMilli, minHeightMilli };
    }
    case "job":
      return { mode, priceMinor };
  }
}

/** Price rows GRIDGO cannot store: a cell or step needs its price and its names or quantity. */
function priceGaps(f: Form): string[] {
  const gaps: string[] = [];
  if (f.mode === "each") {
    // The untouched "From 1" row of a new product is not unfinished work.
    if (f.tiers.length === 1 && f.tiers[0].qty.trim() === "1" && !f.tiers[0].price) return gaps;
    f.tiers.forEach((t, i) => {
      if (t.price && !t.qty.trim()) gaps.push(`Step ${i + 1} (₱${t.price}) has no quantity.`);
      else if (!t.price && t.qty.trim()) gaps.push(`Step ${i + 1} (from ${t.qty.trim()}) has no price.`);
    });
  }
  if (f.mode === "table") {
    f.sizes.forEach((size, i) => {
      const cells = f.matrix[i].filter((c) => c.price);
      if (size.trim() && !cells.length) gaps.push(`Size ${size.trim()} has no price.`);
      if (!size.trim() && cells.length)
        gaps.push(`Size ${i + 1} has no name (${cells.map((c) => "₱" + c.price).join(", ")}).`);
    });
    f.materials.forEach((material, j) => {
      const cells = f.matrix.map((row) => row[j]).filter((c) => c.price);
      if (material.trim() && !cells.length) gaps.push(`Material ${material.trim()} has no price.`);
      if (!material.trim() && cells.length)
        gaps.push(`Material ${j + 1} has no name (${cells.map((c) => "₱" + c.price).join(", ")}).`);
    });
  }
  return gaps;
}

/**
 * What a private draft cannot hold yet, in the owner's words, and the form
 * without it. Ask before saving that form: GRIDGO would drop or refuse these.
 * Wrong values, such as 5,50, are not listed. They stop the save instead.
 */
export function unfinishedWork(f: Form, day?: number): { gaps: string[]; rest: Form } {
  const gaps = priceGaps(f);
  const rest: Form = {
    ...f,
    tiers: f.tiers.filter((t) => t.price && t.qty.trim()),
    matrix: f.matrix.map((row, i) =>
      row.map((c, j) => (f.sizes[i].trim() && f.materials[j].trim() ? c : { ...c, price: "" })),
    ),
  };
  const timeIssue = f.time && choiceProblem(f.time, day);
  if (timeIssue) {
    gaps.push(`Ready time: ${timeIssue}`);
    rest.time = null;
  }
  if (f.rush) {
    const needs = [
      ...(rest.time ? [] : ["a usual ready time"]),
      ...(f.rushTime && !choiceProblem(f.rushTime, day) ? [] : ["a rush time"]),
      ...(f.rushFee ? [] : ["a fee"]),
    ];
    if (f.mode === "ask") gaps.push(rushWithAsk);
    else if (needs.length) gaps.push(`Rush needs ${needs.join(" and ")}.`);
    if (f.mode === "ask" || needs.length) rest.rush = false;
  }
  return { gaps, rest };
}
/**
 * Prices and setup entered under another way to charge. The form keeps them for
 * switching back, but GRIDGO stores one way per product, so ask before a save
 * drops them. Untouched starting rows are not work.
 */
export function unsavedModes(f: Form): string[] {
  const priced = (rows: { price: string }[]) => rows.filter((r) => r.price.trim()).length;
  const named = (names: string[], cells: (i: number) => { price: string }[], word: string) => {
    const left = names.flatMap((name, i) => (name.trim() && !priced(cells(i)) ? [name.trim()] : []));
    return left.length ? [`${word}${left.length === 1 ? "" : "s"} ${left.join(", ")}`] : [];
  };
  const setup: Partial<Record<Mode, () => string[]>> = {
    each: () => {
      const steps = f.tiers.flatMap((t, i) =>
        !t.price.trim() && t.qty.trim() && !(i === 0 && t.qty.trim() === "1") ? [t.qty.trim()] : [],
      );
      return steps.length ? [`${steps.length === 1 ? "quantity" : "quantities"} ${steps.join(", ")}`] : [];
    },
    table: () => [
      ...named(f.sizes, (i) => f.matrix[i], "size"),
      ...named(f.materials, (j) => f.matrix.map((row) => row[j]), "material"),
    ],
    area: () => (f.minW.trim() || f.minH.trim() ? ["smallest size"] : []),
    length: () => [
      ...(f.minLength.trim() ? ["shortest length"] : []),
      ...(f.lengthUnit === "foot" ? ["feet as the unit"] : []),
    ],
    pack: () => (f.pack.trim() ? ["pieces in each pack"] : []),
    unit: () => (f.unit.trim() ? ["unit name"] : []),
  };
  const lost = (Object.keys(modes) as Mode[]).flatMap((mode) => {
    if (mode === f.mode) return [];
    const n =
      mode === "each"
        ? priced(f.tiers)
        : mode === "table"
          ? priced(f.matrix.flat())
          : priced([{ price: f.rates[mode] ?? "" }]);
    const parts = [...(n ? [`${n} ${n === 1 ? "price" : "prices"}`] : []), ...(setup[mode]?.() ?? [])];
    return parts.length ? [`${modes[mode]}: ${parts.join("; ")} will be removed.`] : [];
  });
  // Per square foot and Ask me for a price share the printer width.
  if (f.width.trim() && f.mode !== "area" && f.mode !== "ask") lost.push("Printer width will be removed.");
  return lost;
}
export const rushWithAsk = "Rush times and fees are not kept when clients ask for a price.";

// The API stores rates, not their origin. Compare integer amounts and their
// units, never object key order. A type change can retain the previous rates.
export function matchingExample(draft: PriceDraft | undefined, catalogue: ProductOption[]) {
  const rates = draft?.pricing;
  if (!rates || rates.mode === "ask") return;
  return catalogue.find(({ starter }) => {
    const sample = starter?.pricing;
    if (!sample || sample.mode !== rates.mode) return false;
    if (sample.mode === "each" && rates.mode === "each")
      return (
        rates.tiers.length > 0 &&
        rates.tiers.length === sample.tiers.length &&
        rates.tiers.every(
          (t, i) => t.minQty === sample.tiers[i].minQty && t.priceMinor === sample.tiers[i].priceMinor,
        )
      );
    if (sample.mode === "table" && rates.mode === "table")
      return (
        rates.cells.length > 0 &&
        rates.cells.length === sample.cells.length &&
        rates.cells.every((cell) =>
          sample.cells.some(
            (s) => cell.size === s.size && cell.material === s.material && cell.priceMinor === s.priceMinor,
          ),
        )
      );
    if (sample.mode === "pack" && rates.mode === "pack" && sample.packQty !== rates.packQty) return false;
    if ("unit" in sample && "unit" in rates && sample.unit !== rates.unit) return false;
    return (
      "priceMinor" in rates &&
      !!rates.priceMinor &&
      "priceMinor" in sample &&
      rates.priceMinor === sample.priceMinor
    );
  });
}

function groups(f: Form, complete: boolean) {
  if (complete && (!f.groups.some((g) => g.kind === "spec") || !unique(f.groups.map((g) => g.name))))
    throw new Error("Name each group differently and include a required choice.");
  return f.groups.map((g) => {
    const enabled = g.options.filter((o) => o.active);
    if (complete && (!enabled.length || !unique(enabled.map((o) => o.name))))
      throw new Error("Offer at least one choice in each group and give each choice a different name.");
    return {
      kind: g.kind,
      name: g.name.trim(),
      options: g.options.map(({ extra, ...o }) => ({
        ...o,
        name: o.name.trim(),
        extraMinor: extra ? price(extra, true) : 0,
      })),
    };
  });
}
function timeBody(time: ProductionChoice | null, day?: number) {
  const issue = choiceProblem(time, day);
  if (issue || !time) throw new Error(issue ?? "Choose a ready time.");
  return productionTimeBody(time);
}
export type Stage = "prices" | "choices" | "photos" | "time";
export function draftFrom(f: Form, c: Choices, stage: Stage | "draft" = "time"): ProductDraft {
  const complete = stage !== "draft";
  const line = eligibleLines(c, f.subcategoryCode).find(
    (l) => l.id === f.supplierServiceId && l.categoryCode === f.categoryCode,
  );
  if (complete && stage !== "choices") {
    if (!line) throw new Error("Choose a service your shop offers.");
    if (!f.custom && !c.types.some((t) => t.code === f.subcategoryCode && t.categoryCode === f.categoryCode))
      throw new Error("Choose an available product type.");
    if (!f.name.trim() || !f.description.trim()) throw new Error("Enter a product name and description.");
    if (f.subcategoryCode === banner && !["area", "ask"].includes(f.mode))
      throw new Error("Choose per square foot or ask for a price for banners.");
  }
  const result: ProductDraft = {
    name: f.name.trim(),
    description: f.description.trim(),
    prep: f.prep.trim(),
    custom: f.custom,
    categoryCode: f.categoryCode,
    subcategoryCode: f.subcategoryCode,
    supplierServiceId: f.supplierServiceId,
    photoFileIds: f.photoFileIds,
    formatCodes: f.formatCodes,
    groups: groups(f, complete),
  };
  if (stage === "choices") return result;
  result.pricing = pricing(f, complete);
  const [gap] = complete ? priceGaps(f) : [];
  if (gap) throw new Error(gap + " Finish it or remove it.");
  if (stage === "prices") return result;
  if (complete && !f.photoFileIds.length) throw new Error("Add a photo of your work.");
  if (stage === "photos") return result;
  if (complete) {
    const formats = f.formatCodes.map((code) => c.formats.find((t) => t.code === code));
    if (formats.includes(undefined)) throw new Error("Remove unavailable formats.");
    if (!formats.some((t) => t?.inputKind === "url" || t?.uploadable))
      throw new Error("Choose at least one uploadable file type or link.");
    if (
      formats.some((t) => t?.inputKind === "file" && !t.uploadable) &&
      !formats.some((t) => t?.inputKind === "url")
    )
      throw new Error("Accept a link for files that clients cannot upload.");
  }
  // GRIDGO needs the shop's actual working day to publish even a non-rush
  // product. A private draft can still retain its exact times and rush fee.
  if (complete && !line?.dayMinutes) throw new Error(shopHoursMessage);
  if (complete || f.time) result.productionTime = timeBody(f.time, line?.dayMinutes);
  if (f.rush && f.mode !== "ask") {
    if (!f.time || !f.rushTime || !f.rushFee)
      throw new Error("Set both times and a rush fee or switch rush off.");
    const rushTime = timeBody(f.rushTime, line?.dayMinutes);
    if (
      complete &&
      timeMinutes(choiceWindow(f.rushTime).max, line?.dayMinutes) >=
        timeMinutes(choiceWindow(f.time).min, line?.dayMinutes)
    )
      throw new Error("Choose a rush time faster than your earliest usual time.");
    result.rush = { productionTime: rushTime, feeMinor: price(f.rushFee) };
  }
  return result;
}

// Only send price inputs. Blank steps and unfinished matrix axes do not
// suppress the client rates for rows the owner has already filled in.
export function priceInputs(f: Form): { draft: PriceDraft; complete: boolean } {
  const partial = {
    ...f,
    tiers: f.tiers.filter((t) => t.qty && t.price),
    matrix: f.matrix.map((row, i) =>
      row.map((cell, j) => (f.sizes[i].trim() && f.materials[j].trim() ? cell : { ...cell, price: "" })),
    ),
  };
  const draft: PriceDraft = {
    subcategoryCode: f.subcategoryCode,
    pricing: pricing(partial, false),
    groups: groups(f, false),
    ...(f.rush && f.rushFee && f.mode !== "ask" ? { rush: { feeMinor: price(f.rushFee) } } : {}),
  };
  try {
    pricing(partial, true);
    return {
      draft,
      complete: draft.groups.every((g) => g.kind !== "spec" || g.options.some((o) => o.active)),
    };
  } catch {
    return { draft, complete: false };
  }
}

export function example(
  d: Pick<ProductDraft, "groups" | "pricing" | "subcategoryCode">,
  fromStarter = false,
): Selection {
  const p = d.pricing;
  // Try a 3 × 6 ft banner in the new listing preview. The billable minimum
  // belongs to the tariff and must not be changed by this example.
  const bannerSample = fromStarter && d.subcategoryCode === banner;
  return {
    quantity: p?.mode === "each" ? (p.tiers[0]?.minQty ?? 1) : 1,
    rush: false,
    optionIds: d.groups.flatMap((g) =>
      g.kind === "spec"
        ? g.options
            .filter((o) => o.active)
            .sort((a, b) => a.extraMinor - b.extraMinor)
            .slice(0, 1)
            .map((o) => o.id)
        : [],
    ),
    ...(p?.mode === "area"
      ? {
          widthMilli: bannerSample ? Math.min(3, p.printerMaxWidthFeet ?? 3) * 1000 : p.minWidthMilli,
          heightMilli: bannerSample ? 6000 : p.minHeightMilli,
        }
      : p?.mode === "length"
        ? { lengthMilli: p.minLengthMilli }
        : p?.mode === "table"
          ? { cellId: p.cells[0]?.id }
          : {}),
  };
}
