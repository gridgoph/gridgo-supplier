import type { Order } from "@/lib/api";
import type { Listing } from "@/lib/listings";
import type { PrintLayoutCode } from "@/lib/printLayout";
import { EXPRESS_PLAN_PRICES_FIX, pricedPlans, type ExpressPricing } from "@/lib/expressPlanPricing";

/**
 * Express orders (gridgo-api `docs/EXPRESS_API.md`).
 *
 * The listing switch came back with document Express: a per-page Document
 * printing listing that is on the board and approved can take Express orders
 * (`express: true`, saved on its own, never reviewed). A blueprint and CAD
 * plotting listing takes Express Plans the same way, once it has priced the
 * plans it prints (`lib/expressPlanPricing.ts`). Its production time is
 * still set with "How long does this take?" like any other. Orders placed
 * under the older scheduling Express keep their `express: true` tag for good.
 */

export const EXPRESS_LABEL = "Express";

/**
 * Wears the Express tag: the older scheduling promise, or an order placed
 * through Express's document flow (`lib/expressOrder.ts`). Orders placed
 * before Express carry neither field; that reads as not Express.
 */
export function isExpressOrder(order: Partial<Pick<Order, "express" | "orderType">> | null | undefined): boolean {
  return order?.express === true || order?.orderType === "express";
}

/** The job screen: what an Express order promised. */
export const EXPRESS_JOB_NOTE =
  "GRIDGO promised this order for the client's deadline under Express, even if that is today.";

/** The listing editor's Express opt-in (gridgo-api `docs/EXPRESS_API.md`). */
export const EXPRESS_SWITCH_LABEL = "Take Express orders";
/**
 * The switch's hint, naming the accept window GRIDGO actually gives a new
 * Express offer: `GET /settings` `shopMoney.acceptanceSeconds` (gridgo-api
 * `docs/EXPRESS_API.md`, "Waiting for the shop"), 60 seconds by default and
 * Super Admin's to change. Until that is read — or on a GRIDGO that does not
 * send it — the hint names no figure rather than a wrong one.
 */
export function expressSwitchHint(acceptSeconds: number | null): string {
  const lead = "Nearby clients send files to print now.";
  if (acceptSeconds == null) return `${lead} Each one has only a short time to accept.`;
  return `${lead} You get ${acceptWindowWords(acceptSeconds)} to accept each one.`;
}

/** "60 seconds", "90 seconds", "5 minutes", "1 hour". */
export function acceptWindowWords(seconds: number): string {
  if (seconds % 3600 === 0) return seconds === 3600 ? "1 hour" : `${seconds / 3600} hours`;
  if (seconds >= 120 && seconds % 60 === 0) return `${seconds / 60} minutes`;
  return seconds === 1 ? "1 second" : `${seconds} seconds`;
}

/** `GET /settings` → `shopMoney.acceptanceSeconds`, or null when it is not a usable count. */
export function readAcceptanceSeconds(shopMoney: unknown): number | null {
  if (shopMoney == null || typeof shopMoney !== "object") return null;
  const value = (shopMoney as { acceptanceSeconds?: unknown }).acceptanceSeconds;
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}
export const EXPRESS_LAYOUT_REQUIRED = "Express orders need at least one print layout";
export const EXPRESS_LAYOUT_FIX = "Choose print layouts for Express";
export const EXPRESS_LAYOUT_REVIEW = "Express layouts awaiting review";
export const EXPRESS_LAYOUT_REVISION = "Update your Express print layouts";
export const EXPRESS_LAYOUT_ERROR_CODE = "express_requires_print_layout";

type ExpressShape = {
  subcategoryCode?: string | null;
  pricingUnit?: string | null;
  pricedByColour?: boolean | null;
};

/** Only a per-page Document printing listing can take Express document orders. */
export function offersExpressSwitch(listing: ExpressShape): boolean {
  return listing.subcategoryCode === "document_printing" && listing.pricingUnit === "per_page";
}

/**
 * Express Plans match a blueprint and CAD plotting listing sold per sheet or
 * per page at one price (gridgo-api `expressProductListing`): never one priced
 * by colour coverage, which stays in ordinary ordering.
 */
export function offersPlanExpress(listing: ExpressShape): boolean {
  return (
    listing.subcategoryCode === "blueprint_cad_plotting" &&
    (listing.pricingUnit === "per_page" || listing.pricingUnit === "per_unit") &&
    listing.pricedByColour !== true
  );
}

/** Either Express flow: documents or plans. */
export function offersAnyExpress(listing: ExpressShape): boolean {
  return offersExpressSwitch(listing) || offersPlanExpress(listing);
}

/** A client's file goes on the paper in a layout the listing prints, documents and plans alike. */
export function expressNeedsPrintLayouts(listing: ExpressShape & {
  express?: boolean;
  printLayouts: readonly PrintLayoutCode[];
}): boolean {
  return (
    listing.express === true &&
    (listing.subcategoryCode === "document_printing" || offersPlanExpress(listing)) &&
    listing.printLayouts.length === 0
  );
}

/** A plans listing on Express with no plan price GRIDGO can quote. */
export function expressNeedsPlanPrices(listing: ExpressShape & { express?: boolean; expressPricing?: ExpressPricing }): boolean {
  return listing.express === true && offersPlanExpress(listing) && !pricedPlans(listing.expressPricing?.plans).length;
}

export function showExpressSwitch(listing: Pick<Listing, "express" | "subcategoryCode" | "pricingUnit">): boolean {
  return offersExpressSwitch(listing) || (listing.express === true && listing.subcategoryCode === "document_printing");
}

/** The editor's switch: the documents one above, or a plans listing that can take Express. */
export function showPlanExpressSwitch(listing: ExpressShape & { express?: boolean }): boolean {
  return offersPlanExpress(listing) || (listing.express === true && listing.subcategoryCode === "blueprint_cad_plotting");
}

/** What an Express listing still needs before clients can order it through Express. */
export function expressLayoutNotice(listing: Listing): string | null {
  if (expressNeedsPrintLayouts(listing)) return EXPRESS_LAYOUT_FIX;
  if (expressNeedsPlanPrices(listing)) return EXPRESS_PLAN_PRICES_FIX;
  if (listing.express !== true || listing.expressUnavailableReason !== EXPRESS_LAYOUT_ERROR_CODE) return null;
  return listing.reviewStatus === "needs_revision" ? EXPRESS_LAYOUT_REVISION : EXPRESS_LAYOUT_REVIEW;
}

export function expressSettingsHref(id: string) {
  return { pathname: "/shop/[id]", params: { id, full: "1", focus: "express" } } as const;
}
