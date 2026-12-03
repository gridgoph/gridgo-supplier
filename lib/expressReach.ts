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
 *   action, or null when the shop has none. A live product is offered before
 *   one waiting for approval, and both before a hidden one, because turning
 *   Express on in a hidden product still reaches nobody; `step` names what is
 *   left, so the action never promises more than the switch does.
 */
export type ExpressStep = "turn_on" | "awaits_approval" | "put_on_board";

export type ExpressCandidate = Pick<Listing, "id" | "name"> & { step: ExpressStep };

export type ExpressReach =
  | { kind: "unknown" }
  | { kind: "taking" }
  | { kind: "no_product"; listing: ExpressCandidate | null };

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
  const ranked = page.listings
    .filter((listing) => offersAnyExpress(listing) && !isTakenDown(listing))
    .map((listing, index) => ({ listing, index, step: expressStep(listing) }))
    .sort(
      (a, b) =>
        STEP_ORDER[a.step] - STEP_ORDER[b.step] ||
        Number(offersExpressSwitch(b.listing)) - Number(offersExpressSwitch(a.listing)) ||
        a.index - b.index,
    );
  const best = ranked[0];
  return {
    kind: "no_product",
    listing: best ? { id: best.listing.id, name: best.listing.name, step: best.step } : null,
  };
}

const STEP_ORDER: Record<ExpressStep, number> = { turn_on: 0, awaits_approval: 1, put_on_board: 2 };

/** What stands between this product and an Express job, besides its own switch. */
function expressStep(listing: Listing): ExpressStep {
  if (!listing.onTheBoard) return "put_on_board";
  if (awaitsFirstApproval(listing)) return "awaits_approval";
  return "turn_on";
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
export function takeExpressLabel(listing: Pick<ExpressCandidate, "name" | "step">): string {
  return listing.step === "put_on_board" ? `Open ${listing.name}` : `Take Express on ${listing.name}`;
}

/** The step left after the switch, said under the notice; null when the switch is all it takes. */
export function expressStepLine(listing: Pick<ExpressCandidate, "name" | "step">): string | null {
  if (listing.step === "put_on_board") return `${listing.name} is hidden. Turn on Express in it, then put it on the board.`;
  if (listing.step === "awaits_approval") {
    return `${listing.name} is waiting for GRIDGO's approval. Turn on Express in it now; clients reach it once it is approved.`;
  }
  return null;
}

/**
 * Said after the shop turns Express on while the products are still being read
 * (or could not be): the switch is all that is known, so the sentence promises
 * nothing more, and the notice under the switch speaks once the read lands.
 */
export const EXPRESS_ON_SWITCH_ONLY_SENTENCE = "Express is on.";

/** Said after the shop turns Express on, when no product takes it yet. */
export const EXPRESS_ON_NO_PRODUCT_SENTENCE = "Express is on, but no product takes it yet. Clients cannot send you Express jobs until one does.";
