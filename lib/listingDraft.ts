import {
  asksQuantity,
  measurementKind,
  printerMaxWidthFeetForPayload,
  type Listing,
} from "@/lib/listings";
import type { ListingPatch } from "@/lib/listingsApi";
import { expressNeedsPlanPrices, offersAnyExpress, offersPlanExpress } from "@/lib/express";
import {
  EXPRESS_PLAN_PRICES_REQUIRED,
  expressPricingPayload,
  planDraftFrom,
  readPlanDraft,
  samePlanDraft,
  type PlanPriceDraft,
} from "@/lib/expressPlanPricing";
import {
  COLOUR_LAYOUT_NEEDED,
  colourDraftFrom,
  readColourDraft,
  sameColourDraft,
  type ColourDraft,
} from "@/lib/colourPricing";
import { moneyInputValue, parseMoney } from "@/lib/money";
import { sampleOfferProblem } from "@/lib/sampleFirst";
import { PRINT_LAYOUT_CODES, samePrintLayouts, type PrintLayoutCode } from "@/lib/printLayout";
import {
  choiceFromWindow,
  choiceWindow,
  productionTimeBody,
  sameChoice,
  speedTimeFields,
  timeKey,
  type ProductionChoice,
  type ProductionTime,
} from "@/lib/productionDays";

/**
 * The words, price and times a shop holds until the foot is pressed.
 *
 * Shared by the live editor and the add-a-listing wizard so a half-typed name
 * is the same draft in both places. Steps, add-ons and choices are their own
 * records and save as they are added — they do not live here.
 */

/** A pack is usually round: 100, 500, 1000. Stepping by one would be cruel. */
export const PACK_STEP = 25;

export type ListingDraft = {
  name: string;
  description: string;
  /** Pesos as typed, so a half-typed "12." is not mangled. */
  price: string;
  pricingUnit: Listing["pricingUnit"];
  packageQty: number | null;
  measureUnit: Listing["measureUnit"];
  /** Smallest billable size, in whole units of `measureUnit` as the shop types them. */
  minimumWidth: number | null;
  minimumHeight: number | null;
  minimumLength: number | null;
  printerMaxWidthFeet: number | null;
  printLayouts: PrintLayoutCode[];
  express: boolean;
  /** Express plan prices as typed (`lib/expressPlanPricing.ts`); blank is not offered. */
  expressPlanPrices: PlanPriceDraft;
  minimumOrderQuantity: number | null;
  priceTiers: Listing["priceTiers"];
  speedTiers: Listing["speedTiers"];
  /**
   * The shop's answer to "How long does this take?" once it has touched it.
   * Null leaves the listing's production time as GRIDGO holds it, so an
   * unrelated save never re-sends it (and never clears GRIDGO's reminder).
   */
  productionTime: ProductionChoice | null;
  subcategoryCode: string;
  fileFormatMode: Listing["fileFormatMode"];
  formatCodes: string[];
  /** Null from a GRIDGO without colour pricing: nothing is shown or sent. */
  pricedByColour: boolean | null;
  oneColour: boolean;
  /** The tier table as typed; a blank price is a tier not offered. */
  colour: ColourDraft;
  /**
   * "Sample available" (`lib/sampleFirst.ts`). Null from a GRIDGO without
   * Sample First, or on a quote listing: nothing is shown or sent.
   */
  sampleAvailable: boolean | null;
  /** Pesos as typed for one sample; kept while the offer is off. */
  samplePrice: string;
};

export function draftFrom(listing: Listing): ListingDraft {
  return {
    name: listing.name,
    description: listing.description,
    price: moneyInputValue(listing.basePriceMinor),
    pricingUnit: listing.pricingUnit,
    packageQty: listing.packageQty,
    measureUnit: listing.measureUnit,
    minimumWidth: fromMilli(listing.minimumWidthMilli),
    minimumHeight: fromMilli(listing.minimumHeightMilli),
    minimumLength: fromMilli(listing.minimumLengthMilli),
    printerMaxWidthFeet: listing.printerMaxWidthFeet,
    printLayouts: listing.printLayouts,
    express: listing.express === true,
    expressPlanPrices: planDraftFrom(listing.expressPricing?.plans),
    minimumOrderQuantity: listing.minimumOrderQuantity,
    priceTiers: listing.priceTiers,
    speedTiers: listing.speedTiers,
    productionTime: null,
    subcategoryCode: listing.subcategoryCode,
    fileFormatMode: listing.fileFormatMode,
    formatCodes: listing.formatCodes,
    pricedByColour: listing.colourSupported ? listing.pricedByColour === true : null,
    oneColour: listing.oneColour === true,
    colour: colourDraftFrom(listing.colourPricing ?? null),
    sampleAvailable:
      listing.sampleAvailable === undefined || listing.quoteListing ? null : listing.sampleAvailable,
    samplePrice: listing.samplePriceMinor != null ? moneyInputValue(listing.samplePriceMinor) : "",
  };
}

const same = (left: unknown, right: unknown) => left === right;

/** How each field is compared: by value, never by the array or object it arrived in. */
const SAME_FIELD: { [K in keyof ListingDraft]: (left: ListingDraft[K], right: ListingDraft[K]) => boolean } = {
  name: same,
  description: same,
  price: same,
  pricingUnit: same,
  packageQty: same,
  measureUnit: same,
  minimumWidth: same,
  minimumHeight: same,
  minimumLength: same,
  printerMaxWidthFeet: same,
  printLayouts: samePrintLayouts,
  express: same,
  expressPlanPrices: samePlanDraft,
  minimumOrderQuantity: same,
  priceTiers: (left, right) => tierKey(left) === tierKey(right),
  speedTiers: (left, right) => speedKey(left) === speedKey(right),
  productionTime: sameChoice,
  subcategoryCode: same,
  fileFormatMode: same,
  formatCodes: (left, right) => left.join(",") === right.join(","),
  pricedByColour: same,
  oneColour: same,
  colour: sameColourDraft,
  sampleAvailable: same,
  samplePrice: same,
};

const DRAFT_FIELDS = Object.keys(SAME_FIELD) as (keyof ListingDraft)[];

function sameField<K extends keyof ListingDraft>(key: K, left: ListingDraft, right: ListingDraft): boolean {
  return SAME_FIELD[key](left[key], right[key]);
}

/** Whether anything a shop typed differs from what GRIDGO holds. */
export function sameDraft(left: ListingDraft, right: ListingDraft): boolean {
  return DRAFT_FIELDS.every((key) => sameField(key, left, right));
}

/**
 * Only the fields a shop has changed: what a screen holds instead of a whole
 * draft. Null when nothing differs from `base`.
 *
 * A whole draft copies every field GRIDGO held when the shop started typing,
 * so once the listing is read again at a newer version — after "Use for all
 * my listings", say — saving it would send an old price back under the new
 * version and GRIDGO would take it. Edits ride on whatever GRIDGO holds now
 * instead (`withEdits`), so a field the shop never touched is never sent stale.
 */
export type DraftEdits = Partial<ListingDraft>;

export function draftEdits(draft: ListingDraft, base: ListingDraft): DraftEdits | null {
  const edits: DraftEdits = {};
  for (const key of DRAFT_FIELDS) {
    if (!sameField(key, draft, base)) Object.assign(edits, { [key]: draft[key] });
  }
  return Object.keys(edits).length ? edits : null;
}

/** The draft on screen: the listing as GRIDGO holds it now, with the shop's edits on top. */
export function withEdits(listing: Listing, edits: DraftEdits | null): ListingDraft {
  return { ...draftFrom(listing), ...edits };
}

/**
 * The shop's edits after the listing is read again: an edit GRIDGO now holds
 * as well is no longer the shop's, so a later change to it is taken.
 */
export function rebaseEdits(edits: DraftEdits | null, fresh: Listing): DraftEdits | null {
  return edits ? draftEdits(withEdits(fresh, edits), draftFrom(fresh)) : null;
}

/**
 * The listing as it would be if the shop pressed save now.
 *
 * Completeness and the price line are read off this rather than off what GRIDGO
 * holds, so what a shop sees matches what it typed — a shop that has just
 * entered a price should not be told the listing has none.
 */
export function applyDraft(listing: Listing, draft: ListingDraft): Listing {
  const money = parseMoney(draft.price);
  return {
    ...listing,
    name: draft.name.trim(),
    description: draft.description.trim(),
    basePriceMinor: money.ok ? (money.minor ?? 0) : listing.basePriceMinor,
    pricingUnit: draft.pricingUnit,
    packageQty: packageQtyFor(draft.pricingUnit, draft.packageQty),
    // A field only exists while its unit does. Keeping a stale square-foot
    // minimum on a listing a shop just switched to per-piece would price the
    // next order off a rule nobody can see any more.
    measureUnit: measureUnitFor(draft.pricingUnit, draft.measureUnit),
    minimumWidthMilli: measurementKind(draft.pricingUnit) === "area" ? toMilli(draft.minimumWidth) : null,
    minimumHeightMilli: measurementKind(draft.pricingUnit) === "area" ? toMilli(draft.minimumHeight) : null,
    minimumLengthMilli: measurementKind(draft.pricingUnit) === "length" ? toMilli(draft.minimumLength) : null,
    printerMaxWidthFeet: printerMaxWidthFeetForPayload(
      draft.subcategoryCode,
      draft.printerMaxWidthFeet,
    ),
    printLayouts: draft.printLayouts,
    express: draft.express,
    ...(() => {
      const read = readPlanDraft(draft.expressPlanPrices);
      if (!read.ok) return {};
      const expressPricing = expressPricingPayload(listing.expressPricing, read.plans);
      return { expressPricing: expressPricing ?? undefined };
    })(),
    minimumOrderQuantity: asksQuantity(draft.pricingUnit) ? draft.minimumOrderQuantity : null,
    priceTiers: asksQuantity(draft.pricingUnit) ? draft.priceTiers : [],
    speedTiers: draft.speedTiers,
    ...(draft.productionTime
      ? {
          // GRIDGO saves an answer as the listing's own time.
          turnaroundMode: "override" as const,
          turnaround: choiceWindow(draft.productionTime).max,
          minimumTurnaround: choiceWindow(draft.productionTime).min,
          productionTime: draft.productionTime,
        }
      : {}),
    subcategoryCode: draft.subcategoryCode,
    fileFormatMode: draft.fileFormatMode,
    formatCodes: draft.formatCodes,
    ...(draft.pricedByColour == null
      ? {}
      : (() => {
          const read = readColourDraft(draft.colour);
          return {
            pricedByColour: colourOn(draft),
            oneColour: oneColourOn(draft),
            colourPricing: colourOn(draft) && read.ok ? read.pricing : listing.colourPricing,
          };
        })()),
    ...(draft.sampleAvailable == null
      ? {}
      : {
          sampleAvailable: sampleOn(draft),
          samplePriceMinor: samplePriceMinor(draft.samplePrice),
        }),
  };
}

/**
 * A new production window never clears faster prices. The existing editor
 * still edits those tiers itself; this only replaces the window.
 */
export function withProductionWindow<T extends { speedTiers: ListingDraft["speedTiers"] }>(
  draft: T,
  productionTime: ProductionChoice,
): T {
  return { ...draft, productionTime };
}

/** The PATCH the editor and the wizard both send. `active` only when asked. */
export function listingSavePatch(
  working: ListingDraft,
  moneyMinor: number,
  onTheBoard?: boolean,
  baseline?: Listing | null,
): ListingPatch {
  const patch: ListingPatch = {
    name: working.name.trim(),
    description: working.description.trim(),
    basePriceMinor: moneyMinor,
    pricingUnit: working.pricingUnit,
    packageQty: packageQtyFor(working.pricingUnit, working.packageQty),
    measureUnit: measureUnitFor(working.pricingUnit, working.measureUnit),
    minimumWidthMilli:
      measurementKind(working.pricingUnit) === "area" ? toMilli(working.minimumWidth) : null,
    minimumHeightMilli:
      measurementKind(working.pricingUnit) === "area" ? toMilli(working.minimumHeight) : null,
    minimumLengthMilli:
      measurementKind(working.pricingUnit) === "length" ? toMilli(working.minimumLength) : null,
    printerMaxWidthFeet: printerMaxWidthFeetForPayload(
      working.subcategoryCode,
      working.printerMaxWidthFeet,
    ),
    printLayouts: working.printLayouts,
    ...((!working.express || offersAnyExpress(working)) && working.express !== (baseline?.express === true)
      ? { express: working.express }
      : {}),
    ...expressPricingPatch(working, baseline),
    minimumOrderQuantity: asksQuantity(working.pricingUnit) ? working.minimumOrderQuantity : null,
    priceTiers: asksQuantity(working.pricingUnit) ? working.priceTiers : [],
    speedTiers: working.speedTiers.map(({ turnaround, ...tier }) => ({
      ...tier,
      ...speedTimeFields(turnaround, baseline?.productionDayMinutes ?? undefined),
    })),
    ...(working.productionTime ? { productionTime: productionTimeBody(working.productionTime) } : {}),
    subcategoryCode: working.subcategoryCode,
    ...colourPatch(working),
    ...samplePatch(working, baseline),
    ...(onTheBoard == null ? {} : { active: onTheBoard }),
  };
  if (baseline) {
    const nextBreaks = asksQuantity(working.pricingUnit) ? working.priceTiers : [];
    const heldBreaks = asksQuantity(baseline.pricingUnit) ? baseline.priceTiers : [];
    if (tierKey(nextBreaks) === tierKey(heldBreaks)) delete patch.priceTiers;
    if (speedKey(working.speedTiers) === speedKey(baseline.speedTiers)) delete patch.speedTiers;
  }
  return patch;
}

/**
 * `expressPricing`, only when the plan prices moved: it is replaced whole and
 * opens review, so an unrelated save must never send it.
 */
function expressPricingPatch(working: ListingDraft, baseline?: Listing | null): Pick<ListingPatch, "expressPricing"> {
  if (samePlanDraft(working.expressPlanPrices, planDraftFrom(baseline?.expressPricing?.plans))) return {};
  const read = readPlanDraft(working.expressPlanPrices);
  return read.ok ? { expressPricing: expressPricingPayload(baseline?.expressPricing, read.plans) } : {};
}

/**
 * Why the plan prices cannot be saved as typed, or null. A price GRIDGO would
 * refuse holds any save; Express on with no plan priced holds it too, because
 * clients would find the shop and no price to order at.
 */
export function planPricesHold(draft: ListingDraft): string | null {
  const shape = { ...draft, pricedByColour: colourOn(draft) };
  if (!offersPlanExpress(shape)) return null;
  const read = readPlanDraft(draft.expressPlanPrices);
  if (!read.ok) return read.problem.message;
  if (expressNeedsPlanPrices({ ...shape, expressPricing: { plans: read.plans } })) {
    return EXPRESS_PLAN_PRICES_REQUIRED;
  }
  return null;
}

export function draftWithExpress(draft: ListingDraft, express: boolean): ListingDraft {
  return {
    ...draft,
    express,
    printLayouts: express && !draft.printLayouts.length ? [...PRINT_LAYOUT_CODES] : draft.printLayouts,
  };
}

/**
 * The answer the production-time question shows: the shop's own if it has
 * touched it, else GRIDGO's. A GRIDGO that predates the question sends no
 * `productionTime` at all, and one is read off its older window (the
 * listing's own, or its category line's). Null when nothing says how long it
 * takes — or when GRIDGO sent null beside an older range, which is never
 * turned into a different answer (`heldMixedRange` says what it is).
 */
export function shownProductionTime(
  listing: Listing,
  draft: Pick<ListingDraft, "productionTime">,
  inherited: ProductionTime | null,
): ProductionChoice | null {
  if (draft.productionTime) return draft.productionTime;
  if (listing.productionTime !== undefined) return listing.productionTime;
  return listing.turnaroundMode === "override"
    ? choiceFromWindow(listing.minimumTurnaround ?? null, listing.turnaround)
    : choiceFromWindow(null, inherited);
}

/**
 * An older range that mixes hours and working days (2 hours to 2 working
 * days), which fits neither answer: GRIDGO sends `productionTime: null` and
 * the range still sets the dates clients are offered. Null for any other
 * listing.
 */
export function heldMixedRange(listing: Listing): { min: ProductionTime; max: ProductionTime } | null {
  if (listing.productionTime !== null || listing.turnaroundMode !== "override") return null;
  const min = listing.minimumTurnaround ?? null;
  const max = listing.turnaround;
  return min && max && min.unit !== max.unit ? { min, max } : null;
}

/** Priced by colour only per page: any other unit sends it off. */
export function colourOn(draft: Pick<ListingDraft, "pricedByColour" | "pricingUnit">): boolean {
  return draft.pricedByColour === true && draft.pricingUnit === "per_page";
}

/**
 * The one-colour warning belongs to a fixed-price per-page listing. A flag
 * kept on any other listing would warn clients by a rule nobody can see.
 */
export function oneColourOn(draft: Pick<ListingDraft, "pricedByColour" | "pricingUnit" | "oneColour">): boolean {
  return !colourOn(draft) && draft.pricingUnit === "per_page" && draft.oneColour;
}

/**
 * The colour fields a save sends. The table goes only while the listing is
 * priced by colour; switched off, it is left out so the shop's prices are kept
 * for when it comes back. A GRIDGO without colour pricing gets none of them.
 */
export function colourPatch(
  draft: ListingDraft,
): Pick<ListingPatch, "pricedByColour" | "oneColour" | "colourPricing"> {
  if (draft.pricedByColour == null) return {};
  if (!colourOn(draft)) return { pricedByColour: false, oneColour: oneColourOn(draft) };
  const read = readColourDraft(draft.colour);
  return { pricedByColour: true, oneColour: false, ...(read.ok ? { colourPricing: read.pricing } : {}) };
}

/**
 * Why a colour-priced draft cannot be sent yet: GRIDGO would refuse it, so it
 * is held on the phone with the first thing to fix. Null when it can go.
 */
export function colourHold(draft: ListingDraft): string | null {
  if (!colourOn(draft)) return null;
  const read = readColourDraft(draft.colour);
  if (!read.ok) return read.problem.message;
  if (!draft.printLayouts.length) return COLOUR_LAYOUT_NEEDED;
  return null;
}

/** A colour-priced listing cannot offer a sample, so its offer reads (and saves) as off. */
export function sampleOn(draft: Pick<ListingDraft, "sampleAvailable" | "pricedByColour" | "pricingUnit">): boolean {
  return draft.sampleAvailable === true && !colourOn(draft);
}

/** A sample costs at least a centavo; anything else is no price at all. */
function samplePriceMinor(text: string): number | null {
  const money = parseMoney(text);
  return money.ok && money.minor != null && money.minor >= 1 ? money.minor : null;
}

/**
 * The sample fields a save sends: only from a GRIDGO with Sample First, and,
 * against a stored listing, only when the shop changed them.
 */
export function samplePatch(
  draft: ListingDraft,
  baseline?: Listing | null,
): Pick<ListingPatch, "sampleAvailable" | "samplePriceMinor"> {
  if (draft.sampleAvailable == null) return {};
  const next = { sampleAvailable: sampleOn(draft), samplePriceMinor: samplePriceMinor(draft.samplePrice) };
  if (
    baseline &&
    next.sampleAvailable === (baseline.sampleAvailable === true) &&
    next.samplePriceMinor === (baseline.samplePriceMinor ?? null)
  ) {
    return {};
  }
  return next;
}

/** Why the sample offer cannot be sent yet, or null when it can. */
export function sampleHold(draft: ListingDraft): string | null {
  if (draft.sampleAvailable == null) return null;
  return sampleOfferProblem(draft, colourOn(draft));
}

export function formatsMoved(working: ListingDraft, baseline: Listing): boolean {
  return (
    working.fileFormatMode !== baseline.fileFormatMode ||
    working.formatCodes.join(",") !== baseline.formatCodes.join(",")
  );
}

/** Thousandths of the shop's measure unit, which is how the platform stores a size. */
export function toMilli(value: number | null): number | null {
  return value == null || value <= 0 ? null : Math.round(value * 1000);
}

export function fromMilli(value: number | null): number | null {
  return value == null ? null : value / 1000;
}

export function needsMeasure(unit: Listing["pricingUnit"]): boolean {
  const kind = measurementKind(unit);
  return kind === "area" || kind === "length";
}

/**
 * GRIDGO refuses per-area / per-length without a measure unit. The price
 * step shows feet as selected; write that same default so Proceed does not
 * send `measureUnit: null` and come back 400.
 */
export function measureUnitFor(
  unit: Listing["pricingUnit"],
  current: Listing["measureUnit"],
): Listing["measureUnit"] {
  return needsMeasure(unit) ? current ?? "ft" : null;
}

/**
 * A pack must be at least two. Pack qty lives on Speed, so Price Proceed
 * still has to send a legal count if the shop has not opened that stepper.
 */
export function packageQtyFor(
  unit: Listing["pricingUnit"],
  current: number | null,
): number | null {
  return unit === "per_package" ? current ?? 100 : null;
}

/** What choosing this unit means for the shop, and for what a client is asked. */
export function unitHint(unit: Listing["pricingUnit"]): string {
  switch (unit) {
    case "per_package": return "A price for a pack. You say how many are in one.";
    case "per_page": return "A price a page. The client says how many copies.";
    case "per_area": return "A price a square unit. The client gives a width and a height.";
    case "per_length": return "A price a unit of length. The client gives one measurement.";
    case "whole_job": return "One price for the whole thing. No quantity is asked.";
    default: return "A price each. The client says how many.";
  }
}

function tierKey(tiers: Listing["priceTiers"]): string {
  return tiers.map((tier) => `${tier.minQuantity}:${tier.unitPriceMinor}`).join(",");
}

function speedKey(tiers: Listing["speedTiers"]): string {
  return tiers
    .map((tier) => `${timeKey(tier.turnaround)}:${tier.label}:${tier.priceMinor ?? "-"}:${tier.surchargeMinor ?? "-"}`)
    .join(",");
}

/** Whether two sets of faster price options are the same options. */
export function sameSpeedTiers(left: Listing["speedTiers"], right: Listing["speedTiers"]): boolean {
  return speedKey(left) === speedKey(right);
}
