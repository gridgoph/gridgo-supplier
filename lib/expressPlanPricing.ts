import { parseMoney } from "@/lib/money";

/**
 * Express plan prices: what a blueprint and CAD plotting shop charges per
 * sheet for Express Plans (gridgo-api `docs/EXPRESS_API.md`, "Shop rates and
 * exact map totals" and "Plans").
 *
 * GRIDGO prices an Express plan only from the shop's own rate for that exact
 * type, size and ink, saved as `expressPricing.plans` on the listing. A type
 * or size left blank is simply not offered to clients; GRIDGO never invents a
 * price for it. Three rules from the API shape the editor:
 *
 * - Prices are whole pesos above zero (GRIDGO refuses centavos).
 * - A Whiteprint size carries both a B&W and a colour price, or neither.
 * - `expressPricing` is replaced whole on save, so the document papers
 *   GRIDGO already holds are sent back untouched beside the plans.
 *
 * The prices are reviewed with the listing's other prices: until the GRIDGO
 * Team approves a change, clients are quoted from the approved version.
 */

export type PlanType = "whiteprint" | "blue_ink" | "blue_paper";
export type PlanSize = "20x30" | "24x36" | "30x40" | "a2" | "a1" | "a0";
export type PlanInk = "bw" | "colour" | "blue";

export const PLAN_TYPES: readonly PlanType[] = ["whiteprint", "blue_ink", "blue_paper"];
export const PLAN_SIZES: readonly PlanSize[] = ["20x30", "24x36", "30x40", "a2", "a1", "a0"];
export const PLAN_INKS: Record<PlanType, readonly PlanInk[]> = {
  whiteprint: ["bw", "colour"],
  blue_ink: ["blue"],
  blue_paper: ["blue"],
};

/** The names the client app uses for the same three plans. */
export const PLAN_TYPE_LABEL: Record<PlanType, string> = {
  whiteprint: "Whiteprint",
  blue_ink: "Blue ink on white paper",
  blue_paper: "Blue ink on blue paper",
};
/** Short enough to sit three across in a segmented control on a phone. */
export const PLAN_TYPE_SHORT: Record<PlanType, string> = {
  whiteprint: "Whiteprint",
  blue_ink: "Blue ink",
  blue_paper: "Blue paper",
};
export const PLAN_SIZE_LABEL: Record<PlanSize, string> = {
  "20x30": "20×30 in",
  "24x36": "24×36 in",
  "30x40": "30×40 in",
  a2: "A2",
  a1: "A1",
  a0: "A0",
};
export const PLAN_INK_LABEL: Record<PlanInk, string> = { bw: "B&W", colour: "Colour", blue: "Blue" };

export type PlanPrices = Partial<Record<PlanType, Partial<Record<PlanSize, Partial<Record<PlanInk, number>>>>>>;
type DocumentPaper = "a4" | "short" | "long" | "a3";
const DOCUMENT_PAPERS: readonly DocumentPaper[] = ["a4", "short", "long", "a3"];
type DocumentTiers = { bw: number; light: number; full: number };

/** The listing's `expressPricing` as GRIDGO holds it. */
export type ExpressPricing = Partial<Record<DocumentPaper, DocumentTiers>> & { plans?: PlanPrices };

/** Pesos as typed, keyed `type:size:ink`. A blank or missing key is not offered. */
export type PlanPriceDraft = Readonly<Record<string, string>>;

export const EXPRESS_PLAN_PRICES_REQUIRED = "Express plan orders need at least one plan price";
export const EXPRESS_PLAN_PRICES_FIX = "Add Express plan prices";
export const EXPRESS_PLAN_PRICES_INVALID =
  "GRIDGO could not read your Express prices. Enter whole pesos, and price both B&W and colour for each Whiteprint size.";
export const EXPRESS_PLAN_PRICES_INTRO =
  "Your price per sheet. Clients only see the plan types and sizes you price.";

export function planKey(type: PlanType, size: PlanSize, ink: PlanInk): string {
  return `${type}:${size}:${ink}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

const price = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;

/** Read defensively: unknown papers, types, sizes and inks are dropped. */
export function readExpressPricing(raw: unknown): ExpressPricing | undefined {
  if (!isRecord(raw)) return undefined;
  const pricing: ExpressPricing = {};
  for (const paper of DOCUMENT_PAPERS) {
    const row = raw[paper];
    if (!isRecord(row)) continue;
    const [bw, light, full] = [price(row.bw), price(row.light), price(row.full)];
    if (bw != null && light != null && full != null) pricing[paper] = { bw, light, full };
  }
  if (isRecord(raw.plans)) {
    const plans: PlanPrices = {};
    for (const type of PLAN_TYPES) {
      const sizes = raw.plans[type];
      if (!isRecord(sizes)) continue;
      for (const size of PLAN_SIZES) {
        const row = sizes[size];
        if (!isRecord(row)) continue;
        const inks = PLAN_INKS[type].map((ink) => [ink, price(row[ink])] as const);
        if (inks.some(([, value]) => value == null)) continue;
        ((plans[type] ??= {})[size] = Object.fromEntries(inks));
      }
    }
    if (Object.keys(plans).length) pricing.plans = plans;
  }
  return pricing;
}

/** Every priced type and size, in canonical order. */
export function pricedPlans(plans: PlanPrices | undefined): { type: PlanType; size: PlanSize }[] {
  return PLAN_TYPES.flatMap((type) =>
    PLAN_SIZES.filter((size) => plans?.[type]?.[size] != null).map((size) => ({ type, size })),
  );
}

export function planDraftFrom(plans: PlanPrices | undefined): PlanPriceDraft {
  const draft: Record<string, string> = {};
  for (const { type, size } of pricedPlans(plans)) {
    for (const ink of PLAN_INKS[type]) {
      const minor = plans?.[type]?.[size]?.[ink];
      if (minor != null) draft[planKey(type, size, ink)] = String(minor / 100);
    }
  }
  return draft;
}

function filled(draft: PlanPriceDraft): [string, string][] {
  return Object.entries(draft)
    .map(([key, value]) => [key, value.trim()] as [string, string])
    .filter(([, value]) => value !== "")
    .sort(([a], [b]) => a.localeCompare(b));
}

export function samePlanDraft(left: PlanPriceDraft, right: PlanPriceDraft): boolean {
  return JSON.stringify(filled(left)) === JSON.stringify(filled(right));
}

export type PlanDraftProblem = { type: PlanType; size: PlanSize; message: string };
export type PlanDraftRead = { ok: true; plans: PlanPrices } | { ok: false; problem: PlanDraftProblem };

/** The first thing GRIDGO would refuse, named by its plan and size; else the prices. */
export function readPlanDraft(draft: PlanPriceDraft): PlanDraftRead {
  const plans: PlanPrices = {};
  for (const type of PLAN_TYPES) {
    for (const size of PLAN_SIZES) {
      const name = `${PLAN_TYPE_SHORT[type]} ${PLAN_SIZE_LABEL[size]}`;
      const row: Partial<Record<PlanInk, number>> = {};
      for (const ink of PLAN_INKS[type]) {
        const typed = draft[planKey(type, size, ink)]?.trim() ?? "";
        if (!typed) continue;
        const money = parseMoney(typed);
        const label = PLAN_INKS[type].length > 1 ? `${name} ${PLAN_INK_LABEL[ink]}` : name;
        if (!money.ok) return { ok: false, problem: { type, size, message: `${label}: ${money.error}` } };
        if (!money.minor) {
          return { ok: false, problem: { type, size, message: `${label}: enter a price, or leave it blank if you do not print it.` } };
        }
        if (money.minor % 100 !== 0) {
          return { ok: false, problem: { type, size, message: `${label}: use whole pesos, like 45.` } };
        }
        row[ink] = money.minor;
      }
      const count = Object.keys(row).length;
      if (!count) continue;
      if (count < PLAN_INKS[type].length) {
        return {
          ok: false,
          problem: { type, size, message: `${name}: price both B&W and colour, or leave both blank.` },
        };
      }
      (plans[type] ??= {})[size] = row;
    }
  }
  return { ok: true, plans };
}

/**
 * The whole `expressPricing` to send: the document papers GRIDGO holds, kept
 * as they are, with the plans replaced. Null when nothing is left.
 */
export function expressPricingPayload(held: ExpressPricing | undefined, plans: PlanPrices): ExpressPricing | null {
  const { plans: _held, ...documents } = held ?? {};
  const next: ExpressPricing = { ...documents, ...(pricedPlans(plans).length ? { plans } : {}) };
  return Object.keys(next).length ? next : null;
}

/** "Whiteprint 2 sizes · Blue paper 1 size", or null with nothing priced. */
export function planPricesSummary(plans: PlanPrices | undefined): string | null {
  const parts = PLAN_TYPES.flatMap((type) => {
    const count = PLAN_SIZES.filter((size) => plans?.[type]?.[size] != null).length;
    return count ? [`${PLAN_TYPE_SHORT[type]} ${count} ${count === 1 ? "size" : "sizes"}`] : [];
  });
  return parts.length ? parts.join(" · ") : null;
}

/**
 * Whether saving this change waits on review, said before the shop saves it,
 * the same way the print layouts say it.
 */
export function planPricesReviewNote(input: {
  changed: boolean;
  hasApprovedVersion: boolean;
  pendingReview: boolean;
}): string | null {
  if (input.changed && input.hasApprovedVersion) {
    return "Saving sends these prices to the GRIDGO Team for review. Until they are approved, clients are quoted your approved Express plan prices.";
  }
  if (!input.changed && input.pendingReview && input.hasApprovedVersion) {
    return "Your latest changes are with the GRIDGO Team. Until they are approved, clients are quoted your approved Express plan prices.";
  }
  if (input.changed) return "The GRIDGO Team reviews these prices with the rest of this listing.";
  return null;
}
