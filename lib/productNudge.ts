import { expressLayoutNotice, offersExpressSwitch } from "@/lib/express";
import {
  boardContextFor,
  boardStanding,
  type Listing,
  type ServiceLine,
} from "@/lib/listings";
import { listingReadinessFor, type Readiness } from "@/lib/readiness";

/**
 * "More orders waiting" (report 32D616D3, gridgo-supplier#312): the Home nudge
 * for a shop whose board is Express documents and nothing else.
 *
 * The report draws it with demand counts ("searched for flyers and binding 14
 * times this week", a count on each chip). GRIDGO has no shop-readable count
 * of what clients nearby looked for — its printer-demand record is Express
 * document pings only, with no product in them — so the card is drawn without
 * numbers, as the item's "When to stop" asks, rather than with invented ones.
 */
export const PRODUCT_NUDGE_COPY = {
  eyebrow: "MORE ORDERS WAITING",
  title: "Students near you look for more than documents",
  body: "Right now you only get Express documents. Add the other things you print so those students can find you.",
  action: "Add a product · 2 min",
  actionHint: "Idugang ang imong produkto",
  seeNow: "WHAT STUDENTS SEE NOW",
  documents: "Documents",
  express: "EXPRESS",
  others: "Flyers, brochures, binding…",
  notListed: "Not listed",
} as const;

/** An Express document listing: per-page document printing with Express on. */
export function isExpressDocument(listing: Listing): boolean {
  return listing.express === true && offersExpressSwitch(listing);
}

/**
 * Whether the shop's whole board is Express documents.
 *
 * Every listing counts, hidden ones too: a shop that already made a flyer
 * listing knows the way to Add a product. A board that did not arrive whole
 * (`total` past the page) is never "only" anything.
 */
export function onlyExpressDocuments(listings: Listing[], total: number | undefined): boolean {
  if (!listings.length) return false;
  if (total !== undefined && total > listings.length) return false;
  return listings.every(isExpressDocument);
}

/**
 * What a student sees of the shop's Express documents today, in the board's
 * own words: "Live" only when a listing is live, otherwise the best standing
 * there is ("Pending review", "Hidden by you", …).
 */
export function expressDocumentsStanding(
  listings: Listing[],
  services: ServiceLine[],
  shopApproved: boolean,
  readiness: Readiness | null,
): { label: string; live: boolean } | null {
  const standings = listings
    .filter((listing) => isExpressDocument(listing) && !expressLayoutNotice(listing))
    .map((listing) =>
      boardStanding(
        listing,
        boardContextFor(listing, services),
        shopApproved,
        listingReadinessFor(readiness, listing.id),
      ),
    );
  if (!standings.length) return null;
  const live = standings.find((standing) => standing.kind === "live");
  const shown = live ?? standings[0];
  return { label: shown.label, live: Boolean(live) };
}
