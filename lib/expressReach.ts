import { expressLayoutNotice, offersAnyExpress, offersExpressSwitch } from "@/lib/express";
import { awaitsFirstApproval, isTakenDown, type BoardPage, type Listing } from "@/lib/listings";

/**
 * Whether the shop-wide Express switch actually reaches a client (UX review
 * S-02, top fix 1).
 *
 * GRIDGO matches an Express order only to a shop whose Express is on **and**
 * that has a product on the board taking Express (gridgo-api
 * `docs/EXPRESS_API.md`, "Who prints it?"). The two switches stay as they are;
 * this only stops "Express on" from saying more than is true.
 *
 * - `unknown`: the products could not be read, or the page read does not hold
 *   every product. Nothing extra is said rather than a guess.
 * - `taking`: at least one product takes Express.
 * - `no_product`: none does. `listing` is the product that could, for the one
 *   action ("Take Express on Document printing"), or null when the shop has none.
 */
export type ExpressReach =
  | { kind: "unknown" }
  | { kind: "taking" }
  | { kind: "no_product"; listing: Pick<Listing, "id" | "name"> | null };

/** A product clients can send Express orders to right now. */
export function takesExpress(listing: Listing): boolean {
  return (
    offersAnyExpress(listing) &&
    listing.express === true &&
    listing.onTheBoard &&
    !isTakenDown(listing) &&
    !awaitsFirstApproval(listing) &&
    expressLayoutNotice(listing) == null
  );
}

export function expressReach(page: BoardPage | null): ExpressReach {
  if (!page) return { kind: "unknown" };
  if (page.listings.some(takesExpress)) return { kind: "taking" };
  // A later page could hold the one that takes it.
  if (page.nextCursor || page.total > page.listings.length) return { kind: "unknown" };
  const open = page.listings.filter((listing) => offersAnyExpress(listing) && !isTakenDown(listing));
  const listing = open.find(offersExpressSwitch) ?? open[0] ?? null;
  return { kind: "no_product", listing: listing ? { id: listing.id, name: listing.name } : null };
}

/** The chip and pill: "Express on" only when it is true. */
export const EXPRESS_NO_PRODUCT_LABEL = "Express on · no product takes it";

/** The status sheet's notice while Express is on and no product takes it. */
export const EXPRESS_NO_PRODUCT_NOTICE = {
  title: "No product takes Express yet",
  body: "Clients can't send you Express jobs until a product takes them.",
  noListing: "Add a per-page Document printing product, then turn on Express in it.",
} as const;

/** The one action: open the product's Express section. */
export function takeExpressLabel(listing: Pick<Listing, "name">): string {
  return `Take Express on ${listing.name}`;
}
