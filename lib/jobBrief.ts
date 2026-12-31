import type { Order } from "@/lib/api";
import { formatPhp } from "@/lib/api";
import { formatDueFull } from "@/lib/dates";
import { custodyForOrder } from "@/lib/handoff";
import { isExpressDocumentOrder } from "@/lib/expressOrder";
import { primaryAction } from "@/lib/jobState";
import { jobFinish } from "@/lib/jobFinish";
import { approvalRowSummary, approvalSummaryOf } from "@/lib/approvalProof";
import { linkOnlySummary, orderDesignLinks } from "@/lib/designLink";
import { earningsSplit, milestoneViews, nextShopProof, payoutPlanCopy } from "@/lib/milestones";
import { orderArtwork } from "@/lib/orderArtwork";
import { readOrderActions } from "@/lib/shopTeam";
import { hasSpecialInstructions } from "@/lib/orderChanges";
import { pickupChatOf } from "@/lib/pickupChat";
import { progressPhotoSummary, showsProgressPhotos } from "@/lib/productionPhoto";
import { refundStanding } from "@/lib/refund";
import { unreleasedMinor } from "@/lib/payout";
import { hasProductSelection, itemOrderedQuantity, orderProductionItems, orderSelectedPieces, previewSelectionHighlights, readableSpec, readProductSelection } from "@/lib/productionSpecs";
import { printLayoutFacts, PRINT_LAYOUT_LABEL } from "@/lib/printLayout";
import { exactColourCount } from "@/lib/colorTargets";
import { VOUCHER_CASH_ON_HOLD, voucherCashBlocked } from "@/lib/voucherCashBlocked";

/**
 * The job brief: everything a shop weighs before it accepts or declines, folded
 * into a docket of named sections.
 *
 * Each section carries a one-line summary — the selected facts, not a label —
 * so a shop reads the whole offer from the closed docket and opens only the
 * part it wants to inspect. That is the rule this module exists to hold: a
 * closed row must still answer its own question. "Artwork" says nothing; "2
 * print files" does.
 *
 * Money stays the shop's own price and never the client's total; the padded
 * date the client was promised is withheld from this app on purpose, so the
 * delivery row states `readyBy`, the date the shop is actually held to.
 */

export type JobBriefSectionId =
  | "make"
  | "artwork"
  | "mockup"
  | "approval"
  | "delivery"
  | "earnings"
  | "progress"
  | "handoff"
  | "history";

export type JobBriefSection = {
  id: JobBriefSectionId;
  /** What the section is, in the shop's words. */
  title: string;
  /** The selected facts, in one line. Never a restatement of the title. */
  summary: string;
  /** True when there is nothing behind the row — it still reads, but does not open. */
  empty?: boolean;
};

export const DEFAULT_BRIEF_SECTIONS: JobBriefSectionId[] = [
  "make",
  "artwork",
  "mockup",
  "delivery",
  "earnings",
];

type BriefOrder = Pick<
  Order,
  | "state"
  | "approvalProof"
  | "pickupChat"
  | "riderId"
  | "payoutMilestones"
  | "payoutPlanVersion"
  | "payoutHold"
  | "refundHold"
  | "refundDisposition"
  | "supplierSettlementPayouts"
  | "id"
  | "title"
  | "quantity"
  | "size"
  | "material"
  | "finish"
  | "productionItems"
  | "specialInstructions"
  | "specialInstructionLines"
  | "artworkFileIds"
  | "mockupFileIds"
  | "readyBy"
  | "address"
  | "deliveryDistanceMeters"
  | "supplierPriceMinor"
  | "timeline"
  | "actions"
  | "pickupChecklist"
  | "pickupCountItems"
  | "productionProgress"
  | "jobDetails"
>;

/** What GRIDGO says for a job detail it could not fill from the order. */
export const NOT_SPECIFIED = "Not specified";

export type FilledJobDetails = {
  material: string;
  zone: string;
  /**
   * GRIDGO's fill, which falls back to the client's deadline when the order
   * has no `readyBy`. Never drawn: a shop's date is `readyBy` and nothing else.
   */
  promisedDate: string | null;
  /** Which of the three were not on the order. */
  missing: Set<string>;
};

/**
 * Material, zone and the shop's date as GRIDGO filled them from the order's
 * own snapshots (gridgo-api `docs/SUPPLIER_JOB_READINESS_API.md`, report
 * 6C695C15). Null from an older GRIDGO, whose screens keep reading the order
 * the way they did.
 */
export function jobDetailsOf(order: Pick<Order, "jobDetails">): FilledJobDetails | null {
  const raw = order.jobDetails;
  if (!raw || typeof raw !== "object") return null;
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : NOT_SPECIFIED);
  const missing = new Set(Array.isArray(raw.missing) ? raw.missing.filter((key) => typeof key === "string") : []);
  const promised = text(raw.promisedDate);
  return {
    material: text(raw.material),
    zone: text(raw.zone),
    promisedDate: missing.has("promisedDate") || promised === NOT_SPECIFIED ? null : promised,
    missing,
  };
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "500 × Flyers · A5 · 130gsm gloss", or the count when the job has several items. */
export function makeSummary(order: BriefOrder): string {
  // A closed row still says the client wrote something nobody picked from a list.
  const noted = hasSpecialInstructions(order) ? " · special instructions" : "";
  const items = orderProductionItems(order);
  // Named colours are agreed spec the shop must match; a closed row says they are there.
  const named = exactColourCount(items);
  const colours = named ? ` · ${plural(named, "exact colour", "exact colours")}` : "";
  if (items.length > 1 && hasProductSelection(order)) {
    // Packs count as the pieces inside them; lines that do not add up to pieces give no count.
    const pieces = orderSelectedPieces(order);
    return `${plural(items.length, "item", "items")}${pieces != null ? ` · ${plural(pieces, "piece", "pieces")}` : ""}${colours}${noted}`;
  }
  if (items.length > 1) {
    const quantities = items.map((item) => itemOrderedQuantity(item));
    if (quantities.every((count): count is number => count != null)) {
      const pieces = quantities.reduce((sum, count) => sum + count, 0);
      return `${plural(items.length, "item", "items")} · ${plural(pieces, "piece", "pieces")}${colours}${noted}`;
    }
    return `${plural(items.length, "item", "items")}${colours}${noted}`;
  }
  const [item] = items;
  const selection = readProductSelection(item);
  if (selection) {
    const name = selection.name || item.itemName;
    const qtyLead = selection.quantity != null
      ? (selection.mode === "pack" ? `${selection.quantity} ${selection.quantity === 1 ? "pack" : "packs"}` : String(selection.quantity))
      : null;
    const parts = [
      qtyLead ? `${qtyLead} × ${name}` : name,
      ...previewSelectionHighlights(item),
      layoutSummary(item),
    ].filter(Boolean);
    return parts.join(" · ") + colours + noted;
  }
  const spec = item.structuredSpec ?? {};
  const parts = [
    `${item.quantity} × ${item.itemName}`,
    typeof spec.size === "string" && spec.size ? readableSpec(spec.size) : null,
    typeof spec.material === "string" && spec.material ? readableSpec(spec.material) : null,
    layoutSummary(item),
  ].filter(Boolean);
  return parts.join(" · ") + colours + noted;
}

/** "Actual size, centred (edges cut off)": the layout is agreed spec, and a cut is the one fact to see closed. */
function layoutSummary(item: Parameters<typeof printLayoutFacts>[0]): string | null {
  const facts = printLayoutFacts(item);
  if (!facts) return null;
  const label = PRINT_LAYOUT_LABEL[facts.layout];
  return facts.notes.some((note) => note.tone === "cut_off") ? `${label} (edges cut off)` : label;
}

/** Print files and design links both count: a link is artwork, never "no print file". */
export function artworkSummary(order: BriefOrder): { summary: string; empty: boolean } {
  const count = orderArtwork(order).filter((file) => file.kind === "artwork").length;
  const links = orderDesignLinks(order);
  if (!count && !links.length) return { summary: "No print file attached yet", empty: true };
  if (!count) return { summary: linkOnlySummary(links), empty: false };
  const files = plural(count, "print file", "print files");
  return { summary: links.length ? `${files} · ${plural(links.length, "design link", "design links")}` : files, empty: false };
}

export function mockupSummary(order: BriefOrder): { summary: string; empty: boolean } {
  const count = orderArtwork(order).filter((file) => file.kind === "mockup").length;
  if (!count) return { summary: "None attached — go by the artwork", empty: true };
  return { summary: plural(count, "reference picture", "reference pictures"), empty: false };
}

/** When and how the client signed off; a row a job without any record never draws. */
export function approvalSummary(order: BriefOrder): { summary: string; empty: boolean } {
  const summary = approvalSummaryOf(order);
  return summary ? approvalRowSummary(summary) : { summary: "Not recorded", empty: true };
}

/**
 * The date the shop is held to, then the zone. Only `readyBy`: GRIDGO fills
 * `promisedDate` (and `jobDetails.promisedDate`) from the client's `deadline`
 * when `readyBy` is missing, so neither may stand in for it. Once the job is
 * delivered, collected or cancelled, it says when instead (`lib/jobFinish.ts`).
 */
export function deliverySummary(
  order: BriefOrder &
    Partial<Pick<Order, "timeline" | "issueWindowOpenedAt" | "fulfillmentMode" | "tracker" | "expressOrder" | "refundDisposition">>,
): string {
  const details = jobDetailsOf(order);
  const zone = details && details.zone !== NOT_SPECIFIED ? ` · ${details.zone}` : "";
  const finish = jobFinish(order);
  if (finish) return `${finish.label}${zone}`;
  if (order.readyBy) return `Ready by ${formatDueFull(order.readyBy)}${zone}`;
  return `Date not set yet${zone}`;
}

export function distanceLabel(meters: number | null | undefined): string | null {
  if (meters == null || !Number.isFinite(meters) || meters < 0) return null;
  if (meters < 1000) return `${Math.round(meters)} m from your shop`;
  return `${(meters / 1000).toFixed(1)} km from your shop`;
}

/**
 * Before the job is accepted, the price and how it pays out. Once GRIDGO has
 * split it into milestones, where the money has got to — released, waiting on
 * the shop's own evidence, or still to come — because that is the question a
 * shop opens this row to answer.
 */
export function earningsSummary(order: BriefOrder): string {
  const split = earningsSplit(order as Order);
  // Cannot be paid in cash: GRIDGO closes it, so no payout is "to come" after a delivery that will not happen.
  if (voucherCashBlocked(order as Order)) {
    const amount = split.totalMinor > 0 ? split.totalMinor : order.supplierPriceMinor;
    return amount != null ? `${formatPhp(amount)} · ${VOUCHER_CASH_ON_HOLD.toLowerCase()}` : VOUCHER_CASH_ON_HOLD;
  }
  // Settled: the total is what the shop keeps now, and "paid in full" would
  // be read against the original price.
  if (split.supersededMinor > 0) {
    if (split.totalMinor === 0) return "Settled · no payout due";
    if (split.releasedMinor >= split.totalMinor) return `${formatPhp(split.totalMinor)} · settled and released`;
    return `${formatPhp(split.releasedMinor)} of ${formatPhp(split.totalMinor)} · settled`;
  }
  if (split.totalMinor > 0) {
    if (split.held) {
      return refundStanding(order) === "paused"
        ? `${formatPhp(split.totalMinor)} · paused for refund`
        : `${formatPhp(split.totalMinor)} · on hold`;
    }
    if (split.needsProofMinor > 0) return `${formatPhp(split.needsProofMinor)} waiting on your proof`;
    if (split.releasedMinor >= split.totalMinor) return `${formatPhp(split.totalMinor)} · paid in full`;
    if (split.releasedMinor > 0) {
      return `${formatPhp(split.releasedMinor)} released of ${formatPhp(split.totalMinor)}`;
    }
    return `${formatPhp(unreleasedMinor(split))} still to come`;
  }
  if (order.supplierPriceMinor == null) return "Price not recorded yet";
  return `${formatPhp(order.supplierPriceMinor)} · paid in ${payoutPlanCopy(order).parts} parts`;
}

/** Where the package is between the counter and the client, for the pickup row. */
export function handoffSummary(order: BriefOrder): string {
  const label = custodyForOrder(order).label;
  // Folded, the row still says the rider wrote: it is the one thing on it the shop has not read.
  const unread = pickupChatOf(order)?.unread ?? 0;
  if (!unread) return label;
  return `${label}, ${unread === 1 ? "1 new message" : `${unread} new messages`}`;
}

/** True once the package is ready to leave, until the client has it. */
export function hasHandoff(order: BriefOrder & Partial<Pick<Order, "orderType" | "fulfillmentMode">>): boolean {
  // An Express pickup never meets a rider: the client collects it with a counter code.
  if (isExpressDocumentOrder(order) && order.fulfillmentMode !== "delivery") return false;
  return ["ready", "rider_assigned", "pickup_blocked", "with_rider"].includes(custodyForOrder(order).state);
}

export function historySummary(order: BriefOrder): { summary: string; empty: boolean } {
  const count = order.timeline?.length ?? 0;
  const actions = readOrderActions(order.actions).length;
  if (!count && !actions) return { summary: "Nothing recorded yet", empty: true };
  if (!actions) return { summary: plural(count, "update", "updates"), empty: false };
  if (!count) return { summary: plural(actions, "action", "actions"), empty: false };
  return { summary: `${plural(count, "update", "updates")}, ${plural(actions, "action", "actions")}`, empty: false };
}

/** The docket, in the order a shop reads it: what, with what, how it should look, where and when, for how much. */
export function jobBriefSections(
  order: BriefOrder,
  include: JobBriefSectionId[] = DEFAULT_BRIEF_SECTIONS,
): JobBriefSection[] {
  const all: Record<JobBriefSectionId, JobBriefSection> = {
    make: { id: "make", title: "What to make", summary: makeSummary(order) },
    artwork: { id: "artwork", title: "Artwork", ...artworkSummary(order) },
    mockup: { id: "mockup", title: "How it should look", ...mockupSummary(order) },
    approval: { id: "approval", title: "What the client approved", ...approvalSummary(order) },
    delivery: { id: "delivery", title: "Where and when", summary: deliverySummary(order) },
    earnings: { id: "earnings", title: "Your earnings", summary: earningsSummary(order) },
    progress: { id: "progress", title: "Production photos", ...progressPhotoSummary(order) },
    handoff: { id: "handoff", title: "Pickup", summary: handoffSummary(order) },
    history: { id: "history", title: "What happened so far", ...historySummary(order) },
  };
  return include.map((id) => all[id]);
}

/**
 * The rows the job workspace draws for this job. The pickup row exists only
 * while there is a package to hand over; everything else is always there,
 * because a shop mid-production still goes back to the artwork.
 */
export function workspaceBriefSections(order: BriefOrder): JobBriefSectionId[] {
  return [
    "make",
    "artwork",
    "mockup",
    // What counts as a correct print, once GRIDGO holds a record of it.
    ...(approvalSummaryOf(order) ? (["approval"] as const) : []),
    "delivery",
    "earnings",
    // What the client sees of the work; only once GRIDGO keeps a count of it.
    ...(showsProgressPhotos(order) ? (["progress"] as const) : []),
    ...(hasHandoff(order) ? (["handoff"] as const) : []),
    "history",
  ];
}

/**
 * The row that starts open: the one the job's next step is about.
 *
 * Deciding or about to start printing, the shop reads the specification.
 * Owing evidence, or past the counter, it is watching the money. With a rider
 * on the way, it is the pickup — unless the rider's check stopped it, when the
 * shop is fixing the work against the specification. Nothing else opens itself.
 */
export function defaultBriefSection(order: BriefOrder): JobBriefSectionId {
  // A refund stops the work; what the shop keeps is the question left.
  if (refundStanding(order) !== "none") return "earnings";
  // A stopped pickup has its own panel; fixing it starts from the specification.
  if (custodyForOrder(order).state === "pickup_blocked") return "make";
  if (hasHandoff(order)) return "handoff";
  if (nextShopProof(order as Order)) return "earnings";
  const step = primaryAction(order)?.kind;
  if (
    step === "accept" ||
    step === "start_production" ||
    step === "ready_for_pickup" ||
    step === "add_production_photo" ||
    step === "add_packing_photo" ||
    step === "add_receipt_scan" ||
    step === "send_finished_photos"
  ) {
    return "make";
  }
  return milestoneViews(order as Order).length ? "earnings" : "make";
}
