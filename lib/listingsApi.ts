import * as api from "@/lib/api";
import { offersAnyExpress } from "@/lib/express";
import type { ExpressPricing } from "@/lib/expressPlanPricing";
import type { ColourPricingPayload } from "@/lib/colourPricing";
import {
  apiErrorBlockers,
  humanizeApiError,
  isCatalogItemsStale,
  isProductionTimeRefused,
  offlineMessage,
  previewRefusal,
} from "@/lib/apiErrors";
import { fileFormatName } from "@/data/fileFormats";
import { invalidate } from "@/lib/live";
import {
  LISTING_CAPS,
  nextFreeSlot,
  normalizeListing,
  normalizeBoardPage,
  normalizePrepSteps,
  normalizeStarters,
  presentGridgoCode,
  printerMaxWidthFeetForPayload,
  type BoardPage,
  type Listing,
  type ListingStarter,
  type PrepStep,
  type SpecGroup,
  type SpeedTier,
} from "@/lib/listings";
import { productionTimeBody, type ProductionChoice, type ProductionTimeBody, type speedTimeFields } from "@/lib/productionDays";
import { normalizePreview, previewQuery, type ProductionTimePreview } from "@/lib/productionTimePreview";
import type { PrintLayoutCode } from "@/lib/printLayout";
import {
  normalizeProductTypeRequest,
  normalizeProductTypeRequests,
  normalizeProductTypes,
  type ProductType,
  type ProductTypeRequest,
} from "@/lib/productTypes";

/**
 * The board, against a GRIDGO that may not have every part of it yet.
 *
 * `docs/SUPPLIER_CATALOG_API.md` in gridgo-api is the contract. Two rules run
 * through everything here.
 *
 * **A version goes with every change.** GRIDGO answers
 * `400 expected_version_required` otherwise, and which record's version depends
 * on what is moving: the listing's for its own fields, its formats, its photos
 * and for opening a new step; the *step's* for renaming it, removing it, and
 * for every option inside it. `lib/api.ts` sends each one as both
 * `expectedVersion` and `If-Match`.
 *
 * **A route that is not there yet is a third outcome, not a failure.** These
 * routes are the newest thing on GRIDGO and a deployment can be behind the
 * contract, so a 404 says so plainly and offers to look again — a shop cannot
 * fix GRIDGO's release schedule, and a red error would tell it to try. Nothing
 * here keeps a local copy of anything: a board that exists on one phone is
 * worse than an empty one, because a shop would fill it and find out at the
 * first job that no client could see it.
 */

export type BoardOutcome<T> =
  | { status: "ok"; value: T }
  | { status: "not_open_yet" }
  | { status: "failed"; message: string };

/**
 * A listing already on screen that GRIDGO did not answer for again: what is
 * drawn is the last answer, and the shop is told so rather than shown it as
 * current. `reason` is the failure's own sentence.
 */
export function listingRefreshFailed(reason: string): string {
  return `This listing could not be refreshed, so what you see may be out of date. ${reason}`;
}

/** What a shop is told while GRIDGO has no board routes. Promises nothing. */
export const BOARD_NOT_OPEN_YET =
  "GRIDGO has not opened your board on this app yet. Nothing you do here is lost — check again shortly, and it will be the first thing this screen shows.";

/** The same fact for the one section the platform is still building. */
export const PREP_STEPS_NOT_OPEN_YET =
  "GRIDGO has not opened this section yet. Your listing is unaffected — check again shortly and add what a client should do before they send work.";

/** 404/405 mean the route is not there. Anything else is a real failure. */
function isRouteAbsent(error: unknown): boolean {
  return error instanceof api.ApiError && (error.status === 404 || error.status === 405);
}

/**
 * Run one board call and say honestly which of the three things happened.
 *
 * `subject` completes "Cannot reach GRIDGO to …", so it is a verb phrase.
 */
async function attempt<T>(
  subject: string,
  call: () => Promise<T>,
): Promise<BoardOutcome<T>> {
  try {
    return { status: "ok", value: await call() };
  } catch (error) {
    if (isRouteAbsent(error)) return { status: "not_open_yet" };
    return { status: "failed", message: humanizeApiError(error, offlineMessage(subject)) };
  }
}

/**
 * A write that must refresh the wall. Catalogues stays focused under the
 * editor (`freezeOnBlur: false`), so `useFocusEffect` alone will not reload
 * after `router.back()` — `useLiveRefresh` only hears this invalidate.
 */
async function attemptWrite<T>(
  subject: string,
  call: () => Promise<T>,
): Promise<BoardOutcome<T>> {
  const result = await attempt(subject, call);
  if (result.status === "ok") invalidate("catalog");
  return result;
}

/**
 * A listing GRIDGO answered with but this app could not read.
 *
 * Kept apart from every other outcome on purpose. It is not "your board is not
 * open" — the board is open, GRIDGO returned a listing, and this app is the
 * part that is behind. Saying so is what stops a shop pulling back and forth on
 * a screen that will never load.
 */
const UNREADABLE_LISTING =
  "GRIDGO sent this listing in a shape this version of the app cannot read. Update GRIDGO Supplier, or ask Operations to open it on the web.";

/* --------------------------------------------------------------------------
   Listings
   -------------------------------------------------------------------------- */

/**
 * One page of the board, for the question the shop is actually asking.
 *
 * The hunt, the kind of work, the standing and the sort are GRIDGO's to answer
 * — see `lib/catalogueBoard`'s `toListQuery`. Nothing here re-sorts or re-cuts
 * what comes back: a ranked page reordered on the phone is a hunt whose best
 * match is not first.
 */
export async function loadBoard(
  query: api.CatalogListQuery = {},
): Promise<BoardOutcome<BoardPage>> {
  return attempt("load your board", async () =>
    normalizeBoardPage(await api.listCatalogItems(query)),
  );
}

/**
 * The kinds of work the shop's board actually covers, for the picker.
 *
 * A page of eight cannot name every kind on a board of sixty, and a picker
 * that only offers what happens to be on this page would hide a shop's own
 * work from it. So this is one capped, unfiltered read — GRIDGO's ceiling is
 * fifty — asked once when the screen opens and never again on a keystroke.
 * Past fifty listings the screen tops it up from every page it loads.
 */
export async function loadBoardKinds(): Promise<Listing[]> {
  try {
    return normalizeBoardPage(await api.listCatalogItems({ limit: 50 })).listings;
  } catch {
    // The picker is not worth an error of its own; the wall reports the failure.
    return [];
  }
}

/** One listing, reloaded from GRIDGO. Never trusted from local state. */
export async function loadListing(itemId: string): Promise<BoardOutcome<Listing>> {
  let body: unknown;
  try {
    body = await api.getCatalogItem(itemId);
  } catch (error) {
    if (isRouteAbsent(error)) return { status: "not_open_yet" };
    return {
      status: "failed",
      message: humanizeApiError(error, offlineMessage("open this listing")),
    };
  }

  // GRIDGO answered. Whatever happens now, this is not "the board is closed" —
  // turning a parse miss into a synthetic 404 is how a working listing ends up
  // reported as a platform that has not shipped.
  const listing = normalizeListing(body);
  return listing ? { status: "ok", value: listing } : { status: "failed", message: UNREADABLE_LISTING };
}

export type NewListingInput = {
  /** The accredited category line it sits under. */
  serviceLineId: string;
  subcategoryCode: string;
  name: string;
  /** Clones a GRIDGO starter's steps and add-ons at create time. */
  starterId?: string | null;
  /**
   * Whole feet. Sent only for tarpaulin, and only when the shop set it.
   * Other families omit the key so a leftover number cannot hitch a ride.
   */
  printerMaxWidthFeet?: number | null;
};

export async function createListing(
  input: NewListingInput,
): Promise<BoardOutcome<Listing>> {
  return attemptWrite("open this listing", async () => {
    const body: Record<string, unknown> = {
      supplierServiceId: input.serviceLineId,
      subcategoryCode: input.subcategoryCode,
      name: input.name,
      // A new listing is always hidden. Nothing goes up before a shop says so.
      active: false,
    };
    if (input.starterId) body.starterId = input.starterId;
    const printerCap = printerMaxWidthFeetForPayload(
      input.subcategoryCode,
      input.printerMaxWidthFeet,
    );
    if (printerCap != null) body.printerMaxWidthFeet = printerCap;
    const listing = normalizeListing(await api.createCatalogItem(body));
    if (!listing) throw new api.ApiError(502, { error: "unreadable" });
    return listing;
  });
}

/** Fields a screen may change on a listing. Named the way the API takes them. */
export type ListingPatch = {
  name?: string;
  description?: string;
  basePriceMinor?: number;
  pricingUnit?: Listing["pricingUnit"];
  packageQty?: number | null;
  measureUnit?: Listing["measureUnit"];
  /** Thousandths of `measureUnit`, which is how the platform stores a size. */
  minimumWidthMilli?: number | null;
  minimumHeightMilli?: number | null;
  minimumLengthMilli?: number | null;
  /** Whole feet. Null on every family that is not tarpaulin. */
  printerMaxWidthFeet?: number | null;
  /** Replaced as a set, `[]` for none. Changing it opens listing review. */
  printLayouts?: PrintLayoutCode[];
  express?: boolean;
  /** Replaced whole, `null` for none. Changing it opens listing review. */
  expressPricing?: ExpressPricing | null;
  minimumOrderQuantity?: number | null;
  /** Replaced as a set: removing a break removes it. */
  priceTiers?: Listing["priceTiers"];
  /** Each speed's time written through `speedTimeFields` in `lib/productionDays.ts`. */
  speedTiers?: (Omit<SpeedTier, "turnaround"> & ReturnType<typeof speedTimeFields>)[];
  /**
   * The shop's answer to "How long does this take?". GRIDGO refuses it beside
   * the older duration fields or `express`, so a save sends only this.
   */
  productionTime?: ProductionTimeBody;
  subcategoryCode?: string;
  /** The platform's `active`; "on the board" everywhere a shop can see. */
  active?: boolean;
  /** Colour pricing (`lib/colourPricing.ts`). Never both true. */
  pricedByColour?: boolean;
  oneColour?: boolean;
  /** The whole tier table, replaced as a set. Omitted to keep it. */
  colourPricing?: ColourPricingPayload;
  /** Sample First: applies at once, without listing review. */
  sampleAvailable?: boolean;
  /** Centavos, at least 1; null clears it. Kept while the offer is off. */
  samplePriceMinor?: number | null;

  sortOrder?: number;
};

export async function saveListing(
  listing: Listing,
  patch: ListingPatch,
): Promise<BoardOutcome<Listing>> {
  const subcategoryCode = patch.subcategoryCode ?? listing.subcategoryCode;
  // A production-time answer clears the retired scheduling Express flag.
  // Restore the document opt-in using the version returned by that write.
  const restoreExpress = patch.productionTime != null &&
    (patch.express ?? listing.express) === true &&
    offersAnyExpress({
      subcategoryCode,
      pricingUnit: patch.pricingUnit ?? listing.pricingUnit,
      pricedByColour: patch.pricedByColour ?? listing.pricedByColour,
    }) &&
    (patch.printLayouts ?? listing.printLayouts).length > 0;
  const result = await attemptWrite("save this listing", async () => {
    const body: ListingPatch = { ...patch };
    if (body.productionTime) delete body.express;
    if (Object.hasOwn(patch, "printerMaxWidthFeet") || Object.hasOwn(patch, "subcategoryCode")) {
      body.printerMaxWidthFeet = printerMaxWidthFeetForPayload(
        subcategoryCode,
        Object.hasOwn(patch, "printerMaxWidthFeet")
          ? patch.printerMaxWidthFeet
          : listing.printerMaxWidthFeet,
      );
    }
    const saved = normalizeListing(
      await api.updateCatalogItem(listing.id, listing.version, body).catch((error: unknown) => {
        // One sentence for a refused production time, whichever code GRIDGO used.
        if (patch.productionTime && isProductionTimeRefused(error)) {
          throw new api.ApiError(400, { error: "invalid_production_time" });
        }
        throw error;
      }),
    );
    if (!saved) throw new api.ApiError(502, { error: "unreadable" });
    return saved;
  });
  return restoreExpress && result.status === "ok" && result.value.express !== true
    ? setExpress(result.value, true)
    : result;
}

/**
 * The Express opt-in, saved alone with the listing's version: GRIDGO refuses
 * `express` beside a production time, and it never opens review.
 */
export async function setExpress(listing: Listing, on: boolean): Promise<BoardOutcome<Listing>> {
  return attemptWrite("change Express", async () => {
    const saved = normalizeListing(await api.updateCatalogItem(listing.id, listing.version, { express: on }));
    if (!saved) throw new api.ApiError(502, { error: "unreadable" });
    return saved;
  });
}

/** The dates clients would see for this answer, before it is saved. */
export async function loadProductionTimePreview(
  listing: Listing,
  choice: ProductionChoice,
): Promise<BoardOutcome<ProductionTimePreview>> {
  let body: unknown;
  try {
    body = await api.getProductionTimePreview(listing.id, previewQuery(choice));
  } catch (error) {
    // GRIDGO's own refusals come first: a 404 naming the listing is a listing
    // that is gone, not a route this GRIDGO lacks.
    const refused = previewRefusal(error);
    if (refused) return { status: "failed", message: refused };
    if (isRouteAbsent(error)) return { status: "not_open_yet" };
    return { status: "failed", message: humanizeApiError(error, offlineMessage("show the dates clients will see")) };
  }
  const preview = normalizePreview(body);
  return preview
    ? { status: "ok", value: preview }
    : { status: "failed", message: "GRIDGO sent dates this version of the app cannot read." };
}

/** GRIDGO pages at fifty; a hundred pages is far past any shop's board. */
const MAX_BOARD_PAGES = 100;

/** The board could not be read whole, so nothing is sent: GRIDGO would change nothing anyway. */
class IncompleteBoardError extends Error {}

export const INCOMPLETE_BOARD =
  "Some of your listings could not be read, so nothing was changed. Try again.";

/**
 * Every listing the shop owns, hidden ones and drafts too, page by page. A
 * listing without a version, or a board past the last page read, is refused
 * rather than sent short.
 */
async function ownListingVersions(): Promise<Record<string, number>> {
  const versions: Record<string, number> = {};
  let cursor: string | null = null;
  for (let page = 0; page < MAX_BOARD_PAGES; page += 1) {
    const board = normalizeBoardPage(await api.listCatalogItems({ limit: 50, cursor }));
    for (const listing of board.listings) {
      if (listing.version == null) throw new IncompleteBoardError();
      versions[listing.id] = listing.version;
    }
    if (!board.nextCursor) return versions;
    cursor = board.nextCursor;
  }
  throw new IncompleteBoardError();
}

/**
 * How many listings the shop owns, for "All 12 of your listings". Null when
 * GRIDGO does not say, or cannot be reached: the question then says "Every
 * listing you have".
 */
export async function loadListingCount(): Promise<number | null> {
  try {
    const page = normalizeBoardPage(await api.listCatalogItems({ limit: 1, cursor: null }));
    return page.nextCursor && page.total <= page.listings.length ? null : page.total;
  } catch {
    return null;
  }
}

/**
 * "Use for all my listings": one production time on every listing at once.
 *
 * GRIDGO applies it only when every listing and its version is named, so the
 * whole board is read first. A listing that moved in between makes GRIDGO
 * change nothing (`catalog_items_stale`); the board is read again and sent
 * once more before the shop is told. Answers how many listings changed.
 */
export async function applyProductionTimeToAll(choice: ProductionChoice): Promise<BoardOutcome<number>> {
  let incomplete = false;
  const send = async () => {
    const expectedVersions = await ownListingVersions().catch((error: unknown) => {
      incomplete = error instanceof IncompleteBoardError;
      throw error;
    });
    const body = (await api.applyCatalogProductionTime({
      productionTime: productionTimeBody(choice),
      expectedVersions,
    })) as { total?: unknown; items?: unknown };
    return typeof body?.total === "number" ? body.total : Array.isArray(body?.items) ? body.items.length : 0;
  };
  const result = await attemptWrite("set the production time on your listings", async () => {
    try {
      return await send();
    } catch (error) {
      if (!isCatalogItemsStale(error)) throw error;
      return send();
    }
  });
  return incomplete && result.status === "failed" ? { status: "failed", message: INCOMPLETE_BOARD } : result;
}

/**
 * What happened to a listing the shop asked to remove.
 *
 * GRIDGO archives a listing a client has already ordered from, so the job's
 * history keeps the price and options it was sold at. That is a different fact
 * from "it is gone", and a shop that is told the wrong one goes looking for a
 * listing that is no longer on its board.
 */
export type RemovalOutcome = "deleted" | "archived";

export const ARCHIVED_SENTENCE =
  "Kept for a job already ordered — it is off the board and no client can see it.";

export async function removeListing(
  listing: Listing,
): Promise<BoardOutcome<RemovalOutcome>> {
  return attemptWrite("remove this listing", async () => {
    const body = await api.deleteCatalogItem(listing.id, listing.version);
    // An archived listing comes back as the item itself, still there and no
    // longer active. A deleted one comes back with nothing to return.
    const kept = normalizeListing(body);
    return kept ? "archived" : "deleted";
  });
}

/* --------------------------------------------------------------------------
   Files a listing accepts
   -------------------------------------------------------------------------- */

/**
 * Replace the listing's own accepted-format set.
 *
 * `inherit` clears the listing's rows and follows its category line; `override`
 * needs at least one code. A code the platform has not seeded yet comes back as
 * a refusal naming that code, and it is named on screen too — the link formats
 * are landing on GRIDGO in parallel with this screen, and "one of your choices
 * is not accepted" would leave a shop unticking five boxes to find out which.
 */
export async function setFileFormats(
  listing: Listing,
  mode: Listing["fileFormatMode"],
  formatCodes: string[],
): Promise<BoardOutcome<Listing>> {
  try {
    const saved = normalizeListing(
      await api.putCatalogItemFileFormats(
        listing.id,
        listing.version,
        mode,
        mode === "override" ? formatCodes : [],
      ),
    );
    if (!saved) return { status: "failed", message: UNREADABLE_LISTING };
    invalidate("catalog");
    return { status: "ok", value: saved };
  } catch (error) {
    if (isRouteAbsent(error)) return { status: "not_open_yet" };
    const refused = refusedFormatCode(error);
    if (refused) {
      return {
        status: "failed",
        message: `GRIDGO does not accept ${fileFormatName(refused)} yet. Take it off and save the rest — it will appear here when the platform opens it.`,
      };
    }
    return {
      status: "failed",
      message: humanizeApiError(error, offlineMessage("save the files you accept")),
    };
  }
}

/** The one code GRIDGO named when it refused the set, if it named one. */
function refusedFormatCode(error: unknown): string | null {
  if (!(error instanceof api.ApiError)) return null;
  const body = error.body;
  if (typeof body !== "object" || !body) return null;
  const record = body as Record<string, unknown>;
  if (record.error !== "invalid_file_format") return null;
  return typeof record.formatCode === "string" ? record.formatCode : null;
}

/* --------------------------------------------------------------------------
   Steps and add-ons
   -------------------------------------------------------------------------- */

/**
 * Open a step or an add-on, with the first thing a client can pick.
 *
 * GRIDGO will not create an empty group, and it is right not to: a step with
 * nothing under it is a question a client cannot answer. So the screen asks for
 * the name and the first choice together, and both go in one call.
 */
export async function addGroup(
  listing: Listing,
  input: {
    name: string;
    kind: "spec" | "addon";
    required: boolean;
    helpText?: string | null;
    firstOption: { label: string; priceModifierMinor: number };
  },
): Promise<BoardOutcome<null>> {
  return attemptWrite(input.kind === "addon" ? "add this add-on" : "add this step", async () => {
    await api.createCatalogOptionGroup(listing.id, listing.version, {
      name: input.name,
      kind: input.kind,
      // Only a step can be required; an extra a client may skip cannot be.
      required: input.kind === "addon" ? false : input.required,
      helpText: input.helpText ?? null,
      sortOrder: nextFreeSlot(
        listing.groups.map((group) => group.sortOrder),
        LISTING_CAPS.specGroups,
      ),
      options: [
        {
          label: input.firstOption.label,
          priceModifierMinor: input.firstOption.priceModifierMinor,
          sortOrder: 0,
        },
      ],
    });
    return null;
  });
}

export async function saveGroup(
  listing: Listing,
  group: SpecGroup,
  patch: { name?: string; required?: boolean; helpText?: string | null; sortOrder?: number },
): Promise<BoardOutcome<null>> {
  return attemptWrite("save this step", async () => {
    await api.updateCatalogOptionGroup(listing.id, group.id, group.version, patch);
    return null;
  });
}

export async function removeGroup(
  listing: Listing,
  group: SpecGroup,
): Promise<BoardOutcome<null>> {
  return attemptWrite("remove this step", async () => {
    await api.deleteCatalogOptionGroup(listing.id, group.id, group.version);
    return null;
  });
}

/**
 * Add one thing a client can pick.
 *
 * The position is sent rather than left to GRIDGO. Left out, the contract reads
 * it as zero — which the group's first choice already holds — so the second
 * choice a shop ever adds comes back refused for a position it never chose.
 */
export async function addOption(
  group: SpecGroup,
  input: { label: string; priceModifierMinor: number; priceMultiplierBps?: number | null },
): Promise<BoardOutcome<null>> {
  return attemptWrite("add this choice", async () => {
    await api.createCatalogOption(group.id, group.version, {
      label: input.label,
      priceModifierMinor: input.priceModifierMinor,
      // Sent only when the shop chose a multiple. An extra multiplies or it
      // adds, and GRIDGO refuses both at once rather than picking one.
      ...(input.priceMultiplierBps ? { priceMultiplierBps: input.priceMultiplierBps } : {}),
      sortOrder: nextFreeSlot(
        group.options.map((option) => option.sortOrder),
        LISTING_CAPS.optionsPerGroup,
      ),
    });
    return null;
  });
}

export async function saveOption(
  group: SpecGroup,
  optionId: string,
  patch: { label?: string; priceModifierMinor?: number; active?: boolean; sortOrder?: number },
): Promise<BoardOutcome<null>> {
  return attemptWrite("save this choice", async () => {
    await api.updateCatalogOption(group.id, optionId, group.version, patch);
    return null;
  });
}

export async function removeOption(
  group: SpecGroup,
  optionId: string,
): Promise<BoardOutcome<null>> {
  return attemptWrite("remove this choice", async () => {
    await api.deleteCatalogOption(group.id, optionId, group.version);
    return null;
  });
}

/* --------------------------------------------------------------------------
   Sample photos
   -------------------------------------------------------------------------- */

/**
 * Move one sample one place earlier or later. The result is the complete id
 * list, or null at either end. The first has no earlier place and the last
 * has no later place.
 */
export function photoOrderMoved(
  fileIds: readonly string[],
  fileId: string,
  direction: -1 | 1,
): string[] | null {
  const index = fileIds.indexOf(fileId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= fileIds.length) return null;
  const next = [...fileIds];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

/**
 * Set the order of a listing's samples. The first one is the board thumbnail.
 *
 * The ids are the samples that stay, in board order. A shorter list is how a
 * photo comes off a listing — GRIDGO drops the missing ones.
 */
export async function setPhotoOrder(
  listing: Listing,
  fileIds: string[],
): Promise<BoardOutcome<null>> {
  return attemptWrite("reorder your sample photos", async () => {
    await api.reorderCatalogItemPhotos(listing.id, listing.version, fileIds);
    return null;
  });
}

/** Take one sample off a listing. The rest keep their relative order. */
export async function removePhoto(
  listing: Listing,
  fileId: string,
): Promise<BoardOutcome<null>> {
  return setPhotoOrder(
    listing,
    listing.photos.filter((photo) => photo.fileId !== fileId).map((photo) => photo.fileId),
  );
}

/**
 * Put one stored upload on the listing.
 *
 * Attaching at a position a sample already holds replaces it. Only a file id
 * GRIDGO has confirmed it stored may be sent.
 */
export async function attachPhoto(
  fileId: string,
  itemId: string,
  sortOrder: number,
): Promise<BoardOutcome<null>> {
  return attemptWrite("file this photo with GRIDGO", async () => {
    await api.attachCatalogItemPhoto(fileId, itemId, sortOrder);
    return null;
  });
}

/* --------------------------------------------------------------------------
   Before they order
   -------------------------------------------------------------------------- */

export async function loadPrepSteps(itemId: string): Promise<BoardOutcome<PrepStep[]>> {
  return attempt("load what a client should do first", async () =>
    normalizePrepSteps(await api.listPrepSteps(itemId)),
  );
}

/**
 * Add one instruction, at the end of what is already there.
 *
 * The position is worked out from the steps on screen rather than left to
 * GRIDGO, for the same reason a choice's is: after a shop removes the first of
 * three, the count is a position something already holds.
 */
export async function addPrepStep(
  listing: Listing,
  steps: readonly PrepStep[],
  input: { title: string; body: string },
): Promise<BoardOutcome<null>> {
  return attemptWrite("add this step", async () => {
    await api.createPrepStep(listing.id, listing.version, {
      ...input,
      sortOrder: nextFreeSlot(
        steps.map((step) => step.sortOrder),
        LISTING_CAPS.prepSteps,
      ),
    });
    return null;
  });
}

/**
 * Move one step up or down the list.
 *
 * The whole set goes to GRIDGO in the order a client should read it. Nothing
 * moves by rewriting one position: two steps swapping would both want the
 * position they are passing through, and GRIDGO would refuse the second.
 */
export async function reorderPrepSteps(
  listing: Listing,
  steps: readonly PrepStep[],
): Promise<BoardOutcome<null>> {
  return attemptWrite("reorder these steps", async () => {
    await api.reorderPrepSteps(
      listing.id,
      listing.version,
      steps.map((step) => step.id),
    );
    return null;
  });
}

export async function removePrepStep(
  listing: Listing,
  stepId: string,
): Promise<BoardOutcome<null>> {
  return attemptWrite("remove this step", async () => {
    await api.deletePrepStep(listing.id, stepId, listing.version);
    return null;
  });
}

/* --------------------------------------------------------------------------
   Starters
   -------------------------------------------------------------------------- */

/**
 * GRIDGO's own starting points for one kind of work.
 *
 * An empty list is a real answer: that kind of work has no starter, and the
 * shop starts blank. A missing route is `not_open_yet`. A failed load is a
 * sentence the pick screen can retry — swallowing it used to hide starters
 * behind a blank-only list.
 */
export async function loadStarters(
  subcategoryCode: string,
): Promise<BoardOutcome<ListingStarter[]>> {
  return attempt("load GRIDGO starters", async () =>
    normalizeStarters(await api.listListingStarters(subcategoryCode)),
  );
}

/* --------------------------------------------------------------------------
   Review and product types
   -------------------------------------------------------------------------- */

/**
 * Send a listing to Operations for review.
 *
 * Read fresh first: the save that comes just before this one moves the
 * version, and a submission built on the old one would be refused as stale.
 * A refusal for an unfinished listing names the first thing it lacks, in the
 * same words the editor uses.
 */
export async function submitForReview(listing: Listing): Promise<BoardOutcome<Listing>> {
  const fresh = await loadListing(listing.id);
  if (fresh.status !== "ok") return fresh;
  try {
    const submitted = normalizeListing(
      await api.submitCatalogItem(fresh.value.id, fresh.value.version),
    );
    invalidate("catalog");
    return submitted ? { status: "ok", value: submitted } : { status: "failed", message: UNREADABLE_LISTING };
  } catch (error) {
    if (isRouteAbsent(error)) return { status: "not_open_yet" };
    const blockers = apiErrorBlockers(error);
    if (blockers.length) {
      return { status: "failed", message: presentGridgoCode(blockers[0], fresh.value) };
    }
    return {
      status: "failed",
      message: humanizeApiError(error, offlineMessage("send this listing for review")),
    };
  }
}

/** Every product type GRIDGO lists. A missing route means the picker falls back to the chart. */
export async function loadProductTypes(): Promise<BoardOutcome<ProductType[]>> {
  return attempt("load product types", async () =>
    normalizeProductTypes(await api.listProductTypes()),
  );
}

export async function loadProductTypeRequests(): Promise<BoardOutcome<ProductTypeRequest[]>> {
  return attempt("load your requests", async () =>
    normalizeProductTypeRequests(await api.listProductTypeRequests()),
  );
}

export async function requestProductType(input: {
  categoryCode: string;
  name: string;
  description: string;
}): Promise<BoardOutcome<ProductTypeRequest>> {
  return attempt("send your request", async () => {
    const request = normalizeProductTypeRequest(
      await api.createProductTypeRequest({
        categoryCode: input.categoryCode,
        name: input.name.trim(),
        description: input.description.trim(),
      }),
    );
    if (!request) throw new api.ApiError(502, { error: "unreadable" });
    return request;
  });
}
