import { readTeamInbox, type TeamFilter, type TeamPage, type TeamMessage } from "@/lib/teamChats";
import type { PriceDraft, PricePreview, Product, ProductDraft, ProductOptions, ProductPreview, Selection } from "@/lib/previewProducts";
import { appHeaders } from "@/lib/appIdentity";
import type { NewDeal, NewOrder, NewOrderSummary, NewReply } from "@/lib/newOrders";
import { readPaperPrices, type PaperPatch, type PaperPrices } from "@/lib/paperPrices";
import { printTypes, readShopCode, type ShopCode, type ShopPrint } from "@/lib/shopCode";
import { shopHeaders } from "@/lib/shopContext";
import type { Deal, PrintRequest, RequestSummary, ShopReply } from "@/lib/printRequests";
import { withDeadline } from "@/lib/withDeadline";
import { ApiError, apiErrorCode, isUnmappedIdentity } from "@/lib/apiErrors";
import { assertLiveGeneration, liveGeneration } from "@/lib/live";
import Constants from "expo-constants";
import { Platform } from "react-native";

import type { ExpressArtworkRead } from "@/lib/expressOrder";
import type { PublishedFileFormat } from "@/data/fileFormats";
import { readPublishedFormats } from "@/lib/fileFormatResolve";
import { parseCall, parseCalls, type OrderCall } from "@/lib/orderCall";
import { pickupChatOf, type PickupChatMessage, type PickupChatSummary } from "@/lib/pickupChat";
import { parseApprovalProofs, type ApprovalProofRecord } from "@/lib/approvalProof";
import {
  parseClientChatMessage,
  parseClientChatThread,
  type ClientChatMessage,
  type ClientChatThread,
  type ReportReason,
} from "@/lib/clientChat";
import { shopExtrasOf, type ShopExtraInput, type ShopExtras } from "@/lib/expressExtras";
import { parsePriceDiscussion, type PriceDiscussion, type PriceReason } from "@/lib/priceDiscussion";
import { parseAskPriceForm, parseAskPriceSaved, type AskPriceForm, type AskPriceSaved } from "@/lib/askPrice";
import { parseShopInbox, type ShopInbox, type ShopInboxFilter } from "@/lib/shopInbox";
import { parseRiderApproach, type RiderApproach } from "@/lib/riderApproach";
import {
  DEVICE_CAPABILITIES,
  pushTokenProvider,
  type DevicePlatform,
  type PushTokenProvider,
} from "@/lib/push";
import { installChannel } from "@/lib/buildDistribution";
import { readShopVerification, type ShopVerification, type ShopVerificationRead } from "@/lib/shopVerification";
import {
  readShopMoney,
  readShopMoneySchedule,
  type MoneyPeriod,
  type ShopMoneyRead,
  type ShopMoneySchedule,
} from "@/lib/shopMoney";
import { readShopMoneyRules, type ShopMoneyRules } from "@/lib/weeklySettlement";
import { readShopLeaderboard, type LeaderboardPeriod, type ShopLeaderboard } from "@/lib/leaderboard";
import type {
  ActionActor,
  CreatedInvite,
  InviteKind,
  InvitePreview,
  ShopMemberStatus,
  ShopRole,
  ShopSummary,
  TeamInvite,
  TeamMember,
} from "@/lib/shopTeam";
import { readInvitePreview, readShopRole } from "@/lib/shopTeam";
import { noteServerDate } from "@/lib/serverClock";
import {
  readPinPerson,
  readShopTeam,
  readTeamSettings,
  type ShopTeam,
  type TeamPerson,
  type TeamSettings,
} from "@/lib/teamRoster";

export { ApiError } from "@/lib/apiErrors";

/**
 * GRIDGO API client.
 *
 * Points at `gridgo-api` and attaches the current Clerk session token.
 */

export type Role = "client" | "supplier" | "rider" | "ops_admin" | "super_admin";

/**
 * Where a shop stands with Operations. A shop is not matchable until
 * `approved`, and the API enforces that — this app only has to say so.
 */
export type VerificationStatus =
  | "unverified"
  | "pending"
  | "approved"
  | "suspended"
  | "rejected";

/** One category a shop declares, and how well it says it does it (1 = best). */
export type CategoryRank = {
  categoryCode: string;
  rank: number;
};

export type ShopLocation = { lat: number; lng: number; label: string };

export type User = {
  designPreview?: import("@/lib/appIdentity").DesignPreview;
  id: string;
  email: string;
  name: string;
  role: Role;
  accountStatus?: "active" | "suspended" | "removed";
  accountStatusReason?: string | null;
  accountStatusAt?: string | null;
  phone?: string;
  orgName?: string;
  supplierName?: string;
  shop?: ShopLocation | null;
  /** What the shop declared it does, best first. */
  categoryRanks?: CategoryRank[];
  verificationStatus?: VerificationStatus;
  /** Operations' own words on the decision. Safe to show. */
  verificationNote?: string | null;
  verifiedAt?: string | null;
  /**
   * The person's place on the shop's team (gridgo-api `docs/SHOP_TEAM_API.md`).
   * Absent for a shop's original account, which is its Owner. Read through
   * `isShopStaff` / `isShopOwner` in `store/session.ts`.
   */
  shopRole?: ShopRole;
  shopStatus?: ShopMemberStatus;
  /** The business's id when the signed-in person is not the shop's own account. */
  shopId?: string;
  /**
   * The phone-free teammate the shop's phone is acting as, after they picked
   * themselves with their PIN. `shopRole` is then theirs, never the login's.
   */
  worker?: { pinStaffId: string; name: string };
  /**
   * A pending Owner's verification summary (gridgo-api
   * `docs/SUPPLIER_VERIFICATION_API.md`). Present only when GRIDGO lets a shop
   * take jobs before it is verified; read through `lib/shopVerification.ts`.
   */
  verification?: ShopVerification | null;
  /**
   * The verification read failed and nothing was known yet. Not "not
   * offered": the floor stays open (see `isMatchable`) and the next read
   * settles it.
   */
  verificationUnreachable?: boolean;
};

/**
 * The client's installments. Canonical keys are `initial` and `final_online`;
 * older reads use the aliases `downpayment` and `balance`. Read through
 * `lib/payment.ts`.
 */
export type InstallmentCode = "initial" | "final_online" | "downpayment" | "balance";

/**
 * One half of the digital payment split.
 *
 * The client's own `reference` is withheld from this app by the server's role
 * projection, so it is absent from this type on purpose — a supplier never
 * sees how the client paid, only whether GRIDGO has the money.
 */
export type Installment = {
  amountMinor: number;
  method: string | null;
  /** `not_required` is the zero balance of an order paid in full up front. */
  status: "not_submitted" | "pending_confirmation" | "confirmed" | "legacy_confirmed" | "not_required";
  submittedAt: string | null;
  confirmedAt: string | null;
  confirmationSource: string | null;
};

/**
 * One stage of the shop's payout. Open on purpose: plan 2 pays
 * `production_started`, `delivered`, `issue_window`; plan 1 (older orders)
 * `printing`, `packaging_qc`, `delivered`, `retention`; a future plan adds
 * codes without a screen change. Read it through `lib/milestones.ts`.
 */
export type MilestoneCode = string;

/** 1: the legacy four stages. 2: the escrow split from 25 Sep 2026. */
export type PayoutPlanVersion = 1 | 2;

/** What a stage waits on before Operations can release it. */
export type PayoutReleaseRequirement = "shop_proof" | "delivery_proof" | "issue_window_closed";

export type PayoutMilestone = {
  code: MilestoneCode;
  /** The shop-facing name. Absent from an API older than the escrow plan. */
  label?: string;
  /** Absent from an API older than the escrow plan. */
  releaseRequires?: PayoutReleaseRequirement | null;
  sharePercent: number;
  /**
   * The shop's own earnings for this part, **net** of any late-production
   * deduction. Withheld from client and rider.
   */
  amountMinor: number;
  /**
   * What a late-production deduction took off this part (gridgo-api
   * `docs/PRODUCTION_PENALTIES_API.md`). `amountMinor` plus this is the part's
   * original share. Absent or zero: nothing was taken. Read through
   * `lib/milestones.ts`.
   */
  productionDeductionMinor?: number;
  /**
   * `superseded`: a client refund was settled before this part was paid, and
   * the agreed settlement payout replaced it. It was never paid and never
   * will be — read it through `lib/milestones.ts`, which never calls it paid.
   */
  status: "pending_pof" | "pof_attached" | "released" | "superseded";
  /** Proof of Fulfilment files backing this part. */
  pofFileIds: string[];
  releasedAt: string | null;
  /** When a refund settlement replaced this unpaid part. */
  supersededAt?: string | null;
  supersededBySettlementId?: string | null;
  /** The wallet receipt Operations kept when this part was sent. Only after release. */
  receiptFileId?: string | null;
  /** The wallet's reference number for that transfer. Only after release. */
  reference?: string | null;
};

/**
 * What Operations agreed to pay the shop for work already done when a client
 * refund was settled (gridgo-api `docs/REFUNDS_API.md#supplier-settlement-payout`).
 * It stands beside the original stages, which the settlement marks
 * `superseded`. `superseded` here means a later settlement replaced this
 * unpaid item. Transfer fields stay null until Operations records the payment.
 * Read it through `lib/milestones.ts`.
 */
export type SupplierSettlementPayout = {
  id: string;
  settlementId: string;
  orderId: string;
  amountMinor: number;
  status: "pending" | "released" | "superseded";
  /** The wallet's reference for the transfer. */
  reference: string | null;
  /** The wallet transfer evidence Operations kept. */
  receiptFileId: string | null;
  releasedAt: string | null;
  createdAt: string;
  code?: string;
  /** GRIDGO's name for the item: "Agreed refund settlement payout". */
  label?: string;
};

/**
 * How a refund settlement closed the job. `cancelled`: before the client had
 * it. `fulfilled_with_refund`: after handover, with part of the money returned.
 */
export type RefundDisposition = "cancelled" | "fulfilled_with_refund";

export type ProductSelectionChoice = {
  id?: string;
  group?: string | null;
  name?: string | null;
};

/**
 * Confirmed immutable preview-product selection from GET order reads
 * (gridgo-api `docs/PREVIEW_PRODUCTS_API.md`). Read through `lib/productionSpecs.ts`.
 */
export type ProductSelection = {
  productId?: string;
  version?: number;
  name?: string | null;
  description?: string | null;
  mode?: string | null;
  quantity?: number | null;
  choices?: ProductSelectionChoice[] | null;
  rush?: boolean | null;
  cellId?: string | null;
  size?: string | null;
  material?: string | null;
  packQty?: number | null;
  widthMilli?: number | null;
  heightMilli?: number | null;
  lengthMilli?: number | null;
  unit?: string | null;
};

/** Confirmed Ask terms on accepted preview-product orders. */
export type ProductAgreedTerms = {
  use?: string | null;
  placement?: string | null;
  recommendedOptions?: string | null;
};

export type ProductionItem = {
  /** Confirmed immutable preview-product selection, omitted for non-preview orders. */
  productSelection?: ProductSelection | null;
  /** Confirmed Ask terms for accepted preview-product quote orders. */
  agreedTerms?: ProductAgreedTerms | null;
  /**
   * On a group Express order, the person this line is packed for
   * (gridgo-api `docs/GROUP_EXPRESS_API.md`). Read through `itemMemberName`.
   */
  groupMember?: unknown;
  documentPages?: { total: number; range: string | null; printed: number } | null;
  id: string;
  itemName: string;
  quantity: number;
  pricingUnit: string | null;
  packageQty: number | null;
  measurement: { pages?: number; widthMilli?: number; heightMilli?: number; lengthMilli?: number; unit?: string | null } | null;
  structuredSpec: Record<string, unknown>;
  options: { groupName: string; label: string }[];
  artworkFileId: string | null;
  mockupFileId: string | null;
  /**
   * Design links the client sent for this line (Canva, Drive, Dropbox,
   * WeTransfer or another host), beside or instead of an uploaded file.
   * Absent on an API older than the links; read through `lib/designLink.ts`.
   */
  artworkLinks?: ArtworkLink[];
  /**
   * Every file and design link the client sent for this line, in the client's
   * order, each with an optional label ("Front", "Logo PDF"). Up to ten. The
   * first file is `artworkFileId`, the main file. Absent on an API older than
   * attachments; read through `lib/artworkAttachments.ts`.
   */
  artworkAttachments?: ArtworkAttachment[];
  /**
   * The client's special instructions for this item, contact details already
   * masked by GRIDGO; empty when there are none. Read through `lib/orderChanges.ts`.
   */
  specialInstructions?: string;
  /** The latest change the client agreed to for this item. */
  agreedChange?: { id: string; proposedSpec: string; appliedAt: string } | null;
  /**
   * The print layout the client chose (a layout code), part of the agreed
   * spec; null or absent for products without layouts and older orders.
   * Read through `lib/printLayout.ts`, never as a raw code on screen.
   */
  printLayout?: string | null;
  /** GRIDGO's fit check, snapshotted at checkout. Read through `lib/printLayout.ts`. */
  printLayoutCheck?: unknown;
  /**
   * The client's exact colours (Pantone, CMYK or hex, each with a label),
   * agreed at checkout; `[]` or absent on lines without any and older orders.
   * Read through `lib/colorTargets.ts`.
   */
  colorTargets?: unknown[];
  /** The colours GRIDGO read from each uploaded file on the line. Read through `lib/colorTargets.ts`. */
  artworkColors?: unknown[];
  /**
   * Copies of each page or sets of the whole document; both mean selected
   * pages × quantity sheets. Null on lines that never chose.
   */
  quantityMode?: string | null;
  totalSheets?: number | null;
  /**
   * Each page's strong colour, tier and the shop's own sheet rate, frozen at
   * checkout as price evidence. Read through `lib/colourPricing.ts`.
   */
  colourPricing?: unknown;
  /** The latest colour correction the client agreed to on this line. */
  agreedColourCorrection?: unknown;
  /**
   * The hardbound cover and spine the client agreed at checkout (gridgo-api
   * `docs/HARDBOUND_COVER_API.md`). Null or absent when the product does not
   * ask and on older orders. Read through `lib/coverSpine.ts`.
   */
  coverSpine?: unknown;
};

/** One design link on an order line, snapshotted at checkout. HTTPS by contract. */
export type ArtworkLink = { formatCode: string; url: string; label?: string };

/**
 * One entry of `artworkAttachments` (gridgo-api `docs/ORDER_MATCH_API.md`,
 * "Multiple artwork attachments"). A file entry may carry a five-minute signed
 * `downloadUrl`; it is absent when storage could not sign one.
 */
export type ArtworkAttachment =
  | { kind: "file"; fileId: string; label?: string; downloadUrl?: string; downloadUrlExpiresAt?: string }
  | ({ kind: "link"; label?: string } & ArtworkLink);

/**
 * What the rider counts at the counter for one line, in pieces. GRIDGO derives
 * it from the order's snapshot (a pack of 100 ordered twice is 200). `lineItemId`
 * is null on an order older than line items. Read through `lib/pickupCheck.ts`.
 */
export type PickupCountItem = {
  lineItemId: string | null;
  itemName: string;
  expectedQuantity: number;
};

/**
 * The rider's latest check at the counter (gridgo-api
 * `docs/OPERATIONAL_MODEL_V2_API.md#counter-count`). `counts` is absent on a
 * check recorded before counts existed — that is "not recorded", never zero.
 * Read through `lib/pickupCheck.ts`.
 */
export type PickupChecklist = {
  status: "passed" | "failed_escalated" | "escalation_resolved" | string;
  checks?: { code: string; passed: boolean }[];
  counts?: { lineItemId: string | null; expectedQuantity: number; countedQuantity: number }[];
  failureNote?: string | null;
  evidenceFileIds?: string[];
  completedAt?: string | null;
  completedBy?: string | null;
  /**
   * Set on the newer handover (`handoverFlow: "rider_packs"`): the passing
   * check of the unpacked products, before packing (status `inspected`), and
   * kept on the record once the rider signs custody over.
   */
  inspectionId?: string | null;
  inspectedAt?: string | null;
  escalationId?: string | null;
  handoffSignature?: { signerName: string; signedAt: string } | null;
};

/** One thing GRIDGO still needs before a step, with its own plain sentence. */
export type MissingRequirement = { code: string; message: string };

export type TransitionReadiness = {
  allowed: boolean;
  missing: MissingRequirement[];
  /**
   * The shop's receipt or invoice scan (`lib/receiptScan.ts`). Optional unless
   * GRIDGO's Finance switch sets `required`; then a missing scan is in `missing`
   * as `receipt_scan_required` and holds "Ready for dispatch".
   */
  receiptScan?: { required: boolean; attached: boolean } | null;
};

export type JobDetails = {
  material: string;
  zone: string;
  promisedDate: string;
  /** Which of the three GRIDGO could not fill: "material", "zone", "promisedDate". */
  missing: string[];
};

export type Order = {
  reviewData?: boolean;
  id: string;
  clientId: string;
  supplierId: string | null;
  riderId: string | null;
  /** Current assignment's at_shop timestamp. Older servers omit it. */
  riderArrivedAtShopAt?: string | null;
  state: string;
  productId: string;
  title: string;
  quantity: number;
  size: string;
  material: string;
  finish?: string;
  deadline: string | null;
  address: string;
  zone: string;
  /** Shop pin the rider collects from. Set once a supplier is assigned. */
  pickup?: { lat: number; lng: number; label: string } | null;
  /**
   * The shop's own asking price. Present only for the assigned supplier —
   * GRIDGO's commission on top of it never reaches this app at all.
   */
  supplierPriceMinor?: number;
  /**
   * The date this shop is held to — its own, not the client's.
   *
   * GRIDGO pads the shop's finish date before promising the client, and the
   * gap absorbs a bad afternoon. The padded date is deliberately withheld from
   * this app: a shop shown it works to it, and the allowance is gone before
   * the job starts.
   */
  readyBy?: string | null;
  /** When the shop marked the job ready. Late production is measured to this. */
  readyAt?: string | null;
  /**
   * Checkout promised this order under Express (`lib/express.ts`). Fixed at
   * checkout; absent on orders placed before Express, which reads as false.
   */
  express?: boolean;
  /**
   * `"express"` on an order placed through Express's document flow (gridgo-api
   * `docs/EXPRESS_API.md`); absent on every other order. Read, with
   * `expressOrder`, only through `lib/expressOrder.ts`.
   */
  orderType?: string;
  expressOrder?: unknown;
  /**
   * GRIDGO's live tracker (gridgo-api `docs/ORDER_TRACKING_API.md`): steps,
   * who on the team took them, and the printing count. Read only through
   * `lib/tracker.ts`.
   */
  tracker?: unknown;
  /**
   * A group Express order (gridgo-api `docs/GROUP_EXPRESS_API.md`):
   * `{ id, memberCount, hostName }`. Read only through `lib/expressOrder.ts`.
   */
  groupOrder?: unknown;
  /** `pickup` (the client collects at this shop) or `delivery`. */
  fulfillmentMode?: string | null;
  /**
   * Sample First (gridgo-api `docs/SAMPLE_FIRST_API.md`): `sample` on a paid
   * one-piece sample, `batch_from_sample` on the batch ordered after it.
   * Read, with the links and the decision below, only through `lib/sampleFirst.ts`.
   */
  orderTags?: string[];
  /** On a batch: the sample job it was ordered from. */
  sampleOrderId?: string | null;
  /** On a sample: the batch job, once the client orders it. */
  batchOrderId?: string | null;
  /** The client's approval or rejection of the sample — the batch's standard. */
  sampleDecision?: unknown;
  /** Client-visible print subtotal. Includes commission the shop cannot see. */
  subtotalMinor?: number;
  totalMinor: number;
  deliveryFeeMinor: number;
  deliveryDistanceMeters?: number;
  downpaymentMinor?: number;
  balanceMinor?: number;
  paymentMethod: string | null;
  paymentStatus: string;
  /** Client payment hold, independent of the shop's payout stages. See lib/payment.ts. */
  heldPayment?: unknown;
  payments?: Partial<Record<InstallmentCode, Installment>>;
  /**
   * How the client paid, recorded once per job (gridgo-api
   * `docs/SHOP_MONEY_API.md`). Read through `clientPaymentLine` in
   * `lib/shopMoney.ts`; absent from an older GRIDGO.
   */
  clientPayment?: unknown;
  /**
   * A cash delivery (gridgo-api `docs/CASH_ON_DELIVERY_API.md`): `{ method,
   * status, version }`, present only on such an order. Read through
   * `shopPaidInCash` in `lib/payment.ts`.
   */
  cash?: unknown;
  /** The launch-week bonus on this job, the Owner's only. Read with `readLaunchBonus`. */
  shopLaunchBonus?: unknown;
  /** Share of the client total paid up front: 100 (paid in full) or 75. */
  downpaymentPercent?: number;
  /** The plan this order's stages were committed under; null before commitment. */
  payoutPlanVersion?: PayoutPlanVersion | null;
  /** Stages in release order. Render them in this order, never a fixed list. */
  payoutMilestones?: PayoutMilestone[];
  /** True while a claim holds every unreleased part of this payout. */
  payoutHold?: boolean;
  /**
   * True while a client refund request is open on this job. GRIDGO stops the
   * work and the unpaid stages until Operations settles it. The request itself
   * is the client's and never reaches this app. Read through `lib/refund.ts`.
   */
  refundHold?: boolean;
  /** Set once Operations has settled a refund on this job; null before. */
  refundDisposition?: RefundDisposition | null;
  /** The shop's settlement payouts, beside `payoutMilestones`. */
  supplierSettlementPayouts?: SupplierSettlementPayout[];
  /**
   * True once the job is more than a day past its ready-by time: Operations
   * may review handing it to another shop. It reassigns nothing by itself.
   * Read through `lib/productionLapse.ts`.
   */
  productionReassignmentEligible?: boolean;
  issueWindowOpenedAt?: string | null;
  issueWindowExpiresAt?: string | null;
  promisedDate: string | null;
  artworkName: string | null;
  mockupFileIds?: string[];
  productionItems?: ProductionItem[];
  createdAt: string;
  updatedAt: string;
  /** Client artwork approved by QA. Read-only for this app. */
  artworkFileIds?: string[];
  /** Every Proof of Fulfilment on this job, from this shop and the rider. */
  fulfilmentProofFileIds?: string[];
  /** Progress photos attached as `production_photo`. They move no money. */
  productionPhotoFileIds?: string[];
  /**
   * The photos that let this job be packed, as GRIDGO counts them. Absent
   * from an API older than the rule; read through `lib/productionPhoto.ts`.
   */
  productionProgress?: ProductionProgress | null;
  /** Separate packed-work evidence required before dispatch. */
  packingProgress?: ProductionProgress | null;
  /**
   * What GRIDGO still needs before each packaging step, as of this read
   * (gridgo-api `docs/SUPPLIER_JOB_READINESS_API.md`). A snapshot, not a
   * reservation: the step itself is checked again. Absent on an older API.
   * Read only through `lib/packagingReadiness.ts`.
   */
  transitionReadiness?: Partial<Record<"supplier_self_qc" | "ready_for_dispatch", TransitionReadiness>> | null;
  /**
   * Material, zone and the date the shop is held to, filled from the order's
   * own snapshots; each missing one is exactly "Not specified" and named in
   * `missing`. Absent on an older API. Read through `lib/jobBrief.ts`.
   */
  jobDetails?: JobDetails | null;
  deliveryPhotoFileIds?: string[];
  /** The rider's latest counter check. Absent until a rider has checked it. */
  pickupChecklist?: PickupChecklist | null;
  /**
   * Which handover this job runs on (gridgo-api `docs/SHOP_HANDOVER_API.md`):
   * `rider_packs` — finished photos, GRIDGO's review, the rider checks the
   * unpacked products and the shop packs in front of them — or the older
   * `legacy` one. Absent on an older API, which is legacy. Read, together
   * with `shopHandover` and `forcedSteps`, only through `lib/shopHandover.ts`.
   */
  handoverFlow?: "rider_packs" | "legacy" | null;
  /** The handover's evidence record: submissions, reviews, inspections, packed photos. */
  shopHandover?: unknown;
  /** Steps GRIDGO forced past a missing check, with its reason. */
  forcedSteps?: unknown;
  /** True once GRIDGO has forced any step on this job. */
  forcedByGridgo?: boolean;
  /** What the rider counts per line; null when GRIDGO cannot establish it. */
  pickupCountItems?: PickupCountItem[] | null;
  /**
   * The shop's hour to answer a new job — sixty minutes of its opening time,
   * not of the clock (gridgo-api `docs/SHOP_RECOVERY_API.md`). Read only
   * through `lib/acceptWindow.ts`. Absent on an older API.
   */
  shopAcceptance?: ShopAcceptance | null;
  /**
   * Whether the client's date is Tight or same-day (gridgo-api
   * `docs/SCHEDULING_API.md`). Read only through `lib/scheduling.ts`.
   * Absent on an older API.
   */
  scheduling?: OrderScheduling | null;
  /**
   * Set once this shop let the job go — the hour ran out, it declined, or it
   * cancelled. The shop sees only where the client's choice stands. Read
   * through `lib/shopRecovery.ts`.
   */
  shopRecovery?: ShopRecovery | null;
  /**
   * The one new-deadline request this job may ever carry (gridgo-api
   * `docs/ORDER_RESCHEDULE_API.md`). Absent until the shop asks. Read through
   * `lib/reschedule.ts`.
   */
  rescheduleRequest?: RescheduleRequest | null;
  /**
   * Special instructions and change requests (gridgo-api
   * `docs/ORDER_CHANGES_API.md`). The notes this shop must tick before
   * accepting, the tick once recorded, and every change request on the job.
   * Read only through `lib/orderChanges.ts`.
   */
  specialInstructions?: string;
  specialInstructionLines?: { lineItemId: string; text: string }[];
  specialInstructionsAcknowledgement?: { supplierId?: string; at: string } | null;
  changeRequests?: unknown;
  /**
   * The shop's conversation with the rider collecting this job, while GRIDGO
   * keeps one. Read only through `pickupChatOf` in `lib/pickupChat.ts`.
   */
  pickupChat?: unknown;
  /** GRIDGO's order number ("EX-1042"), where it sends one. */
  orderNumber?: string;
  /**
   * The conversation with the client through GRIDGO, once the shop accepts.
   * Read only through `clientChatOf` in `lib/clientChat.ts`.
   */
  clientShopChat?: unknown;
  /**
   * What the client approved: the requirement and a summary of each record.
   * Read only through `lib/approvalProof.ts`.
   */
  approvalProof?: unknown;
  timeline: {
    at: string;
    state: string;
    by?: string | null;
    note: string;
    /** Present on evidence entries. */
    fileId?: string;
    /** Who did it, as GRIDGO recorded at the time. Absent on older entries. */
    actor?: ActionActor | null;
  }[];
  /** Every recorded action on the order, with its actor. Read via `lib/shopTeam.ts`. */
  actions?: unknown;
};

/**
 * `deadlineAt` is the absolute moment the hour runs out, already walked
 * through the shop's closed time; `workingMinutes` is how much opening time
 * that is. `status` is `pending` until the shop answers.
 */
export type ShopAcceptance = {
  assignedAt: string;
  deadlineAt: string;
  workingMinutes: number;
  /**
   * Accept-first Express (gridgo-api `docs/EXPRESS_API.md`): the window in
   * plain seconds, 60, with no working minutes. Absent everywhere else.
   */
  windowSeconds?: number;
  /** `discussing` while an Express price discussion holds the clock (`lib/priceDiscussion.ts`). */
  status: "pending" | "accepted" | "discussing" | ShopFailureKind;
  acceptedAt?: string | null;
};

/** The supplier's slice of an order's scheduling; `label` is "Tight deadline" or null. */
export type OrderScheduling = {
  status?: "tight" | "secured" | "rush" | "not_possible" | null;
  sameDay?: boolean;
  tightDeadline?: boolean;
  label?: string | null;
};

export type ShopFailureKind = "timed_out" | "declined" | "cancelled";

export type ShopRecoveryStatus =
  | "awaiting_client"
  | "ops_review"
  | "refund_requested"
  | "refunded"
  | "accepted";

export type ShopRecovery = { id: string; status: ShopRecoveryStatus };

export type RescheduleStatus = "pending" | "accepted" | "declined" | "expired" | "operations_required";

export type RescheduleResolution =
  | "rematch_offered"
  | "no_match"
  | "operations_required"
  | "rematched"
  | "refund_requested"
  | "resolved";

/** The shop's view: its own dates, never the client's padded promise. */
export type RescheduleRequest = {
  id: string;
  orderId: string;
  reason: string;
  status: RescheduleStatus;
  requestedAt: string;
  /** The client's 24 hours to answer end here. */
  expiresAt: string;
  answeredAt: string | null;
  resolution: RescheduleResolution | null;
  /** True while the client's decline has stopped the work and the payout. */
  workHeld: boolean;
  originalReadyBy: string;
  proposedReadyBy: string;
};

/**
 * GRIDGO's own count of the photos that show this job in production
 * (gridgo-api `docs/OPERATIONAL_MODEL_V2_API.md#production-progress-photos`).
 * A start-of-production proof that is a picture counts; a PDF never does.
 */
export type ProductionProgress = {
  status: "waiting_for_photo" | "photos_available";
  photos: ProductionProgressPhoto[];
};

export type ProductionProgressPhoto = {
  fileId: string;
  contentType?: string | null;
  at?: string | null;
  /** Five-minute signed link. Missing when signing failed; read one by file id. */
  downloadUrl?: string | null;
  downloadUrlExpiresAt?: string | null;
};

/** A client's report against a delivered job. It is what holds a payout. */
export type Issue = {
  id: string;
  orderId: string;
  description: string;
  kind: string;
  status: string;
  consequence: string;
  createdAt: string;
  resolvedAt: string | null;
  resolution: string | null;
};

/** Platform-wide operational settings. The issue window is the one this app reads. */
export type Settings = {
  issueWindowHours: number;
  deliveryFeeBands: { maxDistanceMeters: number | null; feeMinor: number }[];
  /** Late-production deduction rates. Absent from an API older than penalties. */
  productionPenalty?: {
    deductionsEnabled: boolean;
    minorBps: number;
    moderateBps: number;
    severeBps: number;
  };
  /** GRIDGO's own review and delivery hours. Read through `operatingWeekOf` in `lib/shopHours.ts`. */
  operatingHours?: unknown;
  /**
   * What counts as strong colour on a printed page, and the A3 monochrome
   * limit (`lib/colourPricing.ts`). Absent from an API older than colour pricing.
   */
  colourDetection?: { a3MonochromeMaxBps?: number };
  /** Days a sampled batch keeps the shop's old prices after the sample arrives. */
  sampleBatchHoldDays?: number;
  /** Daily payout schedule and launch bonus. Read with `readShopMoneySchedule`. */
  shopMoney?: unknown;
  /** The payment gateway's name under "Pay by QR Ph". Absent from an older API. */
  paymentGatewayDisplayName?: unknown;
  /** The new Add products switch. Read only through `addProductsSwitchedOn` in `lib/addProducts.ts`. */
  addProducts?: unknown;
  knock?: { enabled?: boolean };
  oneOrderFlow?: { enabled?: boolean };
  newOrderFlow?: { enabled?: boolean };
};

/** Stored file metadata. `fileId` is the only durable identity a client keeps. */
export type StoredFile = {
  fileId: string;
  /** `verification_document` is provisional — see the note above `logout`. */
  purpose:
    | "artwork"
    | "mockup"
    | "fulfilment_proof"
    /** A progress photo of the job on the floor. Records progress, moves no money. */
    | "production_photo"
    /** The finished, unpacked products, for GRIDGO's review on the newer handover. */
    | "finished_product_photo"
    | "packing_photo"
    | "delivery_photo"
    | "service_image"
    | "verification_document"
    /** A sample photo on one of the shop's own listings. Provisional. */
    | "catalog_item_photo"
    /** The shop's own receiving QR, bound through `updatePayoutAccount`. */
    | "supplier_payout_qr"
    /** The shop's own receipt or invoice for an order, scanned before a rider is called. */
    | "supplier_invoice"
    | "support_chat_image"
    /** An optional face for a teammate, bound by the team route itself. */
    | "shop_team_photo"
    /** A price list (photo, PDF or voice note) for "Let GRIDGO set it up". Private to the shop and the GRIDGO team. */
    | "product_setup"
    /** The shop's logo or cover, attached to a shop media slot. */
    | "supplier_shop_image"
    /** Moderated storefront media. Bound only through the shop photos route. */
    | "shop_photo"
    /** The shop's receipt for paying GRIDGO its weekly settlement. Private to the owner and GRIDGO. */
    | "shop_payment_receipt";
  originalFilename: string;
  declaredContentType: string;
  detectedContentType: string;
  size: number;
  ownerId: string;
  state: "pending_upload" | "ready" | "delete_pending" | "deleted";
  createdAt: string;
  readyAt: string | null;
  references: { type: string; id: string; field: string }[];
};

/** A short-lived capability, never file identity. Do not persist or rewrite. */
export type DownloadUrl = {
  fileId: string;
  url: string;
  expiresAt: string;
  expiresInSeconds: number;
};

export type Notification = {
  id: string;
  userId: string;
  /** Platform event name. Never shown; used to place an alert on a job. */
  type?: string;
  /** Set when the alert is about a job. */
  orderId?: string;
  /** Set when a Super Admin took one listing down. */
  catalogItemId?: string;
  /** The support thread a `support_message` is about. Never in push data. */
  threadId?: string | null;
  /** An `express_knock` about one knock names it; a grouped one carries `knockCount` instead. Never in push data. */
  knockId?: string;
  knockCount?: number;
  oneOrderFlow?: boolean;
  orderFlowRequestId?: string;
  title: string;
  body: string;
  /** Current job title, when the alert is about a job the caller can see. */
  orderTitle?: string;
  /** Current job state. The inactivity card prefers the live job over this. */
  orderState?: string;
  /** Broadcast picture. Public HTTPS link or `/public/announcement-images/<fileId>`. */
  imageUrl?: string | null;
  /** A release notice's install channel and store (`lib/releasePush.ts`). */
  releaseChannel?: string | null;
  storeTarget?: string | null;
  /** Demand alert format version (`3` = Clients waiting, api#583 S5). */
  demandVersion?: number;
  read: boolean;
  at: string;
};

/**
 * A phone registered to receive push.
 *
 * The raw token is never returned by any route: `tokenTail` is its last eight
 * characters, which is enough to recognise a registration in a support
 * conversation and not enough to send to it.
 */
export type Device = {
  id: string;
  userId: string;
  platform: DevicePlatform;
  tokenTail: string;
  createdAt: string;
  updatedAt: string;
};

/** One entry of the platform-wide vocabulary served by `GET /taxonomy`. */
export type TaxonomyCategory = {
  id: string;
  code: string;
  name: string;
  productFamilyIds: string[];
  active: boolean;
};

export type TaxonomyTerm = {
  id: string;
  code: string;
  name: string;
  categoryCodes: string[];
  active: boolean;
};

export type Taxonomy = {
  categories: TaxonomyCategory[];
  materials: TaxonomyTerm[];
  finishes: TaxonomyTerm[];
};

/** A capability line the shop is accredited for — the capacity the app edits. */
export type SupplierService = {
  id: string;
  supplierId: string;
  categoryCode: string;
  materialCodes: string[];
  finishCodes: string[];
  productFamilyIds: string[];
  sizeMin: string | null;
  sizeMax: string | null;
  qtyMin: number | null;
  qtyMax: number | null;
  pricingBasis: string;
  referenceRateMinor: number;
  /** Usual production time: days for day-based work, else exact minutes. Read through `lib/productionDays.ts`. */
  turnaroundDays?: number | null;
  turnaroundMinutes?: number | null;
  /** Compatibility hours (`minutes / 60`) for older apps. */
  turnaroundHours?: number | null;
  /** The shop's working day in minutes; a same-day time stays under it. */
  productionDayMinutes?: number | null;
  capacityDaily: number | null;
  capacityWeekly: number | null;
  zones: string[];
  equipmentNotes: string;
  imageFileIds?: string[];
  state: string;
  verifiedAt: string | null;
  suspendedAt: string | null;
  suspendReason: string | null;
  withdrawnAt: string | null;
  createdAt: string;
  updatedAt: string;
};

/**
 * Fields this app is allowed to change on a service line.
 *
 * Widening `materialCodes` on a verified line sends it back to Operations for
 * verification — that is the platform's rule, not this app's, and the screen
 * must say so before the shop saves.
 */
export type SupplierServicePatch = {
  capacityDaily?: number;
  capacityWeekly?: number;
  /** Only the chosen unit is sent: whole working days, or same-day minutes (`timeFields`). */
  turnaroundDays?: number | null;
  turnaroundMinutes?: number | null;
  materialCodes?: string[];
  finishCodes?: string[];
};

let tokenMemory: string | null = null;
export type TokenProvider = (options?: { skipCache?: boolean }) => Promise<string | null>;
let tokenProvider: TokenProvider | null = null;
let tokenRefresh: { generation: number; promise: Promise<string | null> } | null = null;

/** Inputs for pure API-base resolution (exported for unit tests). */
export type ResolveApiBaseInput = {
  /** Explicit override (`EXPO_PUBLIC_API_URL`). Wins when non-empty. */
  envUrl?: string | null;
  /** API port (`EXPO_PUBLIC_API_PORT`), default 8787. */
  envPort?: string | null;
  /**
   * Dev-server host strings from expo-constants (`host:port`, URLs, etc.).
   * First parseable hostname wins.
   */
  hostCandidates?: (string | null | undefined)[];
  /** `Platform.OS` value used for the Android emulator loopback remap. */
  platformOS?: string;
  /**
   * `false` only for an Android emulator. Loopback then becomes `10.0.2.2`.
   * A physical phone (or unknown) keeps IPv4 loopback so USB reverse of
   * `:8787` works on any Wi-Fi without baking a LAN address into the app.
   */
  isDevice?: boolean;
  /**
   * Expo-web page hostname. `supplier.localhost` must call the API on that
   * same host — `127.0.0.1` is a different site and Chromium blocks the fetch.
   */
  pageHostname?: string | null;
};

/**
 * Pull hostname from an Expo host field (`192.168.1.55:8081`,
 * `exp://192.168.1.55:8081`, full URLs). Drops the packager port.
 */
export function hostnameFromHostUri(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
      ? trimmed
      : `http://${trimmed}`;
    const hostname = new URL(withScheme).hostname;
    return hostname || null;
  } catch {
    // host:port or bare host without a parseable URL shape
    const hostPart = trimmed.split("/")[0]?.split(":")[0]?.trim();
    return hostPart || null;
  }
}

/** Collect populated host fields across Expo Go, dev builds, and legacy manifests. */
function collectExpoHostCandidates(): (string | null | undefined)[] {
  const manifest = Constants.manifest as { debuggerHost?: string; hostUri?: string } | null;
  const manifest2 = Constants.manifest2 as {
    extra?: { expoClient?: { hostUri?: string; debuggerHost?: string } };
  } | null;

  return [
    Constants.expoConfig?.hostUri,
    Constants.platform?.hostUri,
    Constants.expoGoConfig &&
      typeof Constants.expoGoConfig === "object" &&
      "debuggerHost" in Constants.expoGoConfig
      ? String((Constants.expoGoConfig as { debuggerHost?: string }).debuggerHost ?? "")
      : null,
    manifest2?.extra?.expoClient?.hostUri,
    manifest2?.extra?.expoClient?.debuggerHost,
    manifest?.debuggerHost,
    manifest?.hostUri,
    Constants.linkingUri,
    Constants.experienceUrl,
  ];
}

/**
 * Resolve the demo API base URL.
 *
 * Precedence:
 * 1. Non-empty `envUrl` (trailing slash stripped)
 * 2. On web, the page hostname + port (Clerk isolation hosts)
 * 3. Hostname from Expo dev-server host candidates → `http://<host>:<port>`
 * 4. If that host is loopback and platform is Android:
 *    emulator (`isDevice === false`) → `http://10.0.2.2:<port>`
 *    physical phone / unknown → `http://127.0.0.1:<port>` (USB reverse is IPv4)
 * 5. `http://127.0.0.1:<port>`
 */
export function resolveApiBase(input: ResolveApiBaseInput = {}): string {
  const envUrl = input.envUrl?.trim().replace(/\/$/, "");
  if (envUrl) return envUrl;

  const port = input.envPort?.trim() || "8787";
  const pageHost = input.pageHostname?.trim();
  if (input.platformOS === "web" && pageHost) {
    const host =
      pageHost.startsWith("[") || !pageHost.includes(":") ? pageHost : `[${pageHost}]`;
    return `http://${host}:${port}`;
  }
  const candidates = input.hostCandidates ?? [];
  let host: string | null = null;
  for (const candidate of candidates) {
    host = hostnameFromHostUri(candidate);
    if (host) break;
  }

  if (host) {
    const loopback = host === "localhost" || host === "127.0.0.1";
    if (loopback && input.platformOS === "android") {
      if (input.isDevice === false) {
        return `http://10.0.2.2:${port}`;
      }
      // `localhost` can resolve to IPv6 ::1; adb reverse only tunnels IPv4.
      return `http://127.0.0.1:${port}`;
    }
    return `http://${host}:${port}`;
  }

  return `http://127.0.0.1:${port}`;
}

export function getApiBase(): string {
  const pageHostname =
    Platform.OS === "web" && typeof window !== "undefined"
      ? window.location.hostname?.trim() || null
      : null;
  return resolveApiBase({
    envUrl: process.env.EXPO_PUBLIC_API_URL,
    envPort: process.env.EXPO_PUBLIC_API_PORT,
    hostCandidates: collectExpoHostCandidates(),
    platformOS: Platform.OS,
    isDevice: Constants.isDevice,
    pageHostname,
  });
}

/** In-app picture URL. Hosted broadcast paths resolve against this app's API. */
export function notificationImageUrl(imageUrl?: string | null): string | null {
  const value = typeof imageUrl === "string" ? imageUrl.trim() : "";
  if (!value) return null;
  if (value.startsWith("/")) return `${getApiBase().replace(/\/$/, "")}${value}`;
  return value;
}

export function setToken(token: string | null): void {
  tokenMemory = token;
}

export function getToken(): string | null {
  return tokenMemory;
}

/**
 * Let Clerk own token issuance without changing the API surface screens call.
 * Passing a provider also drops any legacy bearer, so a missing Clerk token can
 * never fall back to a different identity left in memory.
 */
export function setTokenProvider(provider: TokenProvider | null): void {
  tokenProvider = provider;
  if (provider) tokenMemory = null;
}

/**
 * Fresh for every request; Clerk session JWTs rotate while the app is open.
 *
 * Clerk's `getToken` function identity changes while the session stays the
 * same. Dropping a JWT just because that function was replaced is what sent
 * listing PATCH with no Bearer (401) and then signed the shop out. Sign-out
 * clears the provider; a live-owner change is `assertLiveGeneration`.
 */
export async function getAuthToken(options?: { skipCache?: boolean }): Promise<string | null> {
  if (!tokenProvider) return tokenMemory;
  const provider = tokenProvider;
  const generation = liveGeneration();
  let token: string | null = null;
  try {
    token = (await provider(options))?.trim() || null;
  } catch {
    token = null;
  }
  if (!tokenProvider || generation !== liveGeneration()) return null;
  tokenMemory = token;
  return token;
}

/** Concurrent rejected requests share one cache-bypassing Clerk refresh. */
function refreshAuthToken(generation: number): Promise<string | null> {
  if (tokenRefresh?.generation === generation) return tokenRefresh.promise;
  const promise = getAuthToken({ skipCache: true }).finally(() => {
    if (tokenRefresh?.promise === promise) tokenRefresh = null;
  });
  tokenRefresh = { generation, promise };
  return promise;
}

/** Fired when an authenticated request gets HTTP 401 (token gone or invalid). */
export type UnauthorizedHandler = () => void;

/**
 * Fired when GRIDGO refuses a request because the person's shop membership
 * changed: the Owner removed them (`shop_access_removed`) or has not approved
 * them yet (`shop_approval_pending`). The session store owns what follows.
 */
export type ShopAccessHandler = (code: "shop_access_removed" | "shop_approval_pending") => void;

let shopAccessHandler: ShopAccessHandler | null = null;

export function setShopAccessHandler(handler: ShopAccessHandler | null): void {
  shopAccessHandler = handler;
}

function shopAccessCode(status: number, data: unknown): "shop_access_removed" | "shop_approval_pending" | null {
  if (status !== 403 || !data || typeof data !== "object") return null;
  const code = (data as { error?: unknown }).error;
  return code === "shop_access_removed" || code === "shop_approval_pending" ? code : null;
}

/**
 * The shop's phone, shared (gridgo-api `docs/SHOP_TEAM_API.md`, "Phone-free
 * Staff and shared devices"). After a phone-free teammate picks themselves
 * with their PIN, GRIDGO hands back an opaque token for 30 minutes. It lives
 * here, in memory only, and rides on every request — never on disk, never in
 * a log. `store/shopWorker.ts` owns when it is set and dropped.
 */
let workerToken: string | null = null;

export function setWorkerToken(token: string | null): void {
  workerToken = token;
}

export function hasWorkerToken(): boolean {
  return workerToken != null;
}

/** Extra headers for transports that do not go through `request` (uploads). */
export function workerHeaders(): Record<string, string> {
  return workerToken ? { "X-GRIDGO-Worker-Token": workerToken } : {};
}

/**
 * A refusal from any transport, read at the same boundary as `request`'s
 * (gridgo-api `docs/SHOP_TEAM_API.md`: every worker error locks the picker).
 * `sentToken` is the worker token the call carried: a refusal for a turn that
 * has already ended is that turn's news, never the next person's, so it
 * neither clears the current token nor locks the phone over them.
 */
export function noteWorkerRefusal(failure: ApiError, sentToken: string | null): WorkerLostCode | null {
  const lost = workerLostCode(failure);
  if (!lost) return null;
  if (sentToken !== workerToken) return null;
  workerToken = null;
  workerLostHandler?.(lost);
  return lost;
}

/** The token a transport is about to send, to hand back to `noteWorkerRefusal`. */
export function currentWorkerToken(): string | null {
  return workerToken;
}

/** The shop's phone is locked to the picker: expired, locked, reset, removed. */
export type WorkerLostCode = "shop_worker_locked" | "shop_worker_invalid" | "shop_device_session_required";

const WORKER_LOST: readonly string[] = ["shop_worker_locked", "shop_worker_invalid", "shop_device_session_required"];

export function workerLostCode(error: unknown): WorkerLostCode | null {
  if (!(error instanceof ApiError) || error.status !== 403) return null;
  const code = apiErrorCode(error);
  return WORKER_LOST.includes(code) ? (code as WorkerLostCode) : null;
}

let workerLostHandler: ((code: WorkerLostCode) => void) | null = null;

/**
 * Fired when GRIDGO answers a request with a worker error. Never retried with
 * the old token: the shop's phone goes back to "Who's working?".
 */
export function setWorkerLostHandler(handler: ((code: WorkerLostCode) => void) | null): void {
  workerLostHandler = handler;
}

let unauthorizedHandler: UnauthorizedHandler | null = null;

/**
 * Register the session-clearing callback. The store wires this once so a 401
 * drops `user` and the root `Stack.Protected` guard handles navigation.
 */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}


type RequestOptions = RequestInit & {
  /**
   * Skip the session-clearing 401 handler. Needed when a Clerk JWT is live
   * but GRIDGO has not projected a supplier yet — enroll asks `/auth/me`
   * first, and treating that 401 as "sign the shop out" would drop the
   * session we are about to enroll.
   */
  ignoreUnauthorized?: boolean;
  artworkRedirect?: boolean;
  printType?: string;
  /** A shop being opened. Refusals here do not end access to the current one. */
  targetShopId?: string;
};

/** GRIDGO must fail an apply rather than spin until the shop force-closes. */
export const API_REQUEST_MS = 20_000;

async function request<T>(path: string, init: RequestOptions = {}): Promise<T> {
  const generation = liveGeneration();
  const { ignoreUnauthorized, artworkRedirect, printType, targetShopId, signal, ...fetchInit } = init;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...appHeaders(),
    ...(fetchInit.headers as Record<string, string> | undefined),
  };
  if (fetchInit.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, API_REQUEST_MS);
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const aborted = new Promise<never>((_, reject) => {
    const fail = () => {
      const error = new Error("Aborted");
      error.name = "AbortError";
      reject(error);
    };
    if (controller.signal.aborted) fail();
    else controller.signal.addEventListener("abort", fail, { once: true });
  });
  let res: Response;
  let data: unknown = null;
  let token: string | null = null;
  // A call may name the turn it belongs to (the lock that ends it); every
  // other call carries the turn that is current when it is sent.
  const namedWorker = headers["X-GRIDGO-Worker-Token"] ?? null;
  let sentWorker: string | null = null;
  const clerkOwned = tokenProvider != null;
  try {
    token = await Promise.race([getAuthToken(), aborted]);
    assertLiveGeneration(generation);
    for (let attempt = 0; ; attempt += 1) {
      if (token) {
        headers.Authorization = `Bearer ${token}`;
        headers["X-GRIDGO-Role"] = "supplier";
        Object.assign(headers, shopHeaders(targetShopId));
      }
      sentWorker = token ? (namedWorker ?? workerToken) : null;
      if (sentWorker) headers["X-GRIDGO-Worker-Token"] = sentWorker;
      else delete headers["X-GRIDGO-Worker-Token"];
      const sentAt = Date.now();
      // Expo's native fetch exposes manual redirects. Keep the worker token on the
      // API origin and hand only the short-lived storage URL to the viewer.
      const transport = (artworkRedirect || printType) && Platform.OS !== "web"
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- guard private requests against redirects.
        ? (require("expo/fetch") as typeof import("expo/fetch")).fetch
        : fetch;
      res = await Promise.race([transport(`${getApiBase()}${path}`, {
        ...fetchInit,
        headers: { ...headers },
        signal: controller.signal,
      }), aborted]);
      noteServerDate(res.headers?.get?.("date"), sentAt, Date.now());
      if (artworkRedirect && (res.status === 307 || res.type === "opaqueredirect")) {
        assertLiveGeneration(generation);
        return res.headers.get("location") as T;
      }
      if (artworkRedirect && res.ok) throw new Error("Expected an artwork redirect");
      if (printType && res.ok) {
        if (res.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== printType) {
          throw new Error("The print file was not available.");
        }
        const bytes = await Promise.race([res.arrayBuffer(), aborted]);
        assertLiveGeneration(generation);
        if (!bytes.byteLength) throw new Error("The print file was empty.");
        return bytes as T;
      }
      const text = await Promise.race([res.text(), aborted]);
      assertLiveGeneration(generation);
      data = null;
      if (text) {
        try { data = JSON.parse(text); } catch { data = text; }
      }
      if (res.status !== 401 || attempt > 0 || !clerkOwned ||
          isUnmappedIdentity(new ApiError(res.status, data))) break;
      token = await Promise.race([refreshAuthToken(generation), aborted]);
      assertLiveGeneration(generation);
      if (!token) break;
    }
  } catch (error) {
    const timedOut =
      (error instanceof Error && error.name === "AbortError") ||
      (typeof error === "object" && error !== null && "name" in error && error.name === "AbortError");
    if (timedOut) {
      throw new Error("GRIDGO did not answer in time. Check this phone’s connection, then try again.");
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
  assertLiveGeneration(generation);
  if (!res.ok) {
    // Unmapped means a valid identity may apply. Other Clerk 401s have now
    // exhausted one silent refresh; the session boundary opens sign-in.
    if (res.status === 401 && !ignoreUnauthorized && (token || clerkOwned) &&
        !isUnmappedIdentity(new ApiError(res.status, data))) {
      setToken(null);
      unauthorizedHandler?.();
    }
    const shopCode = token && !targetShopId ? shopAccessCode(res.status, data) : null;
    if (shopCode) shopAccessHandler?.(shopCode);
    const failure = new ApiError(res.status, data);
    if (token) noteWorkerRefusal(failure, sentWorker);
    throw failure;
  }
  return data as T;
}

export async function login(email: string, password: string): Promise<{ token: string; user: User }> {
  const result = await request<{ token: string; user: User }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  setToken(result.token);
  return result;
}

/**
 * Public shop application — `POST /auth/clerk/enroll/supplier`.
 *
 * Body is exact: extra fields (`role`, `password`, `email`, `categoryRanks`)
 * are rejected. Clerk owns the identity; this only files the shop profile and,
 * from a build that speaks the legal library, the agreement the shop ticked
 * (`legalConsentVersion` + `legalConsent`, gridgo-api `docs/LEGAL_API.md`).
 */
export type SupplierEnrollment = {
  profile: {
    shopName: string;
    contactName: string;
    phone: string;
    location: ShopLocation;
  };
  serviceCategories: string[];
  /**
   * Omitted only against an API with no legal library, where the fields would
   * mean nothing. Both travel together: the version is how GRIDGO knows the
   * agreement is meant to be there.
   */
  legalConsentVersion?: typeof LEGAL_CONSENT_VERSION;
  legalConsent?: EnrollmentConsentBody;
};

/**
 * Guided sign-up's enrollment (gridgo-api `docs/SUPPLIER_SIGNUP_API.md`). The
 * shop, pin and print choices are already saved in the draft, so the body
 * names the draft's version instead of repeating them.
 */
export type GuidedSupplierEnrollment = {
  signupVersion: number;
  jobsHandledBy: "just_me" | "me_and_staff";
  legalConsentVersion?: typeof LEGAL_CONSENT_VERSION;
  legalConsent?: EnrollmentConsentBody;
};

/**
 * Open a pending shop account from a live Clerk session.
 *
 * Caller must already have a Clerk JWT on the token provider. The enroll
 * response is a membership projection, not the supplier `User` this app
 * hydrates — `/auth/me` is the adopt step.
 */
export async function enrollSupplier(
  input: SupplierEnrollment | GuidedSupplierEnrollment,
  idempotencyKey: string,
): Promise<User> {
  await request("/auth/clerk/enroll/supplier", {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(input),
  });
  return me({ ignoreUnauthorized: true });
}

/* --------------------------------------------------------------------------
   Guided sign-up (gridgo-api `docs/SUPPLIER_SIGNUP_API.md`)

   A private draft saved one step at a time before the shop exists, then the
   shop's own routes after enrollment. Every shape is read defensively in
   `lib/guidedSignup.ts`; this block only moves bytes.
   -------------------------------------------------------------------------- */

/** `GET /auth/clerk/supplier-signup` — the draft plus GRIDGO's wording and rates. */
export async function getGuidedSignup(): Promise<unknown> {
  return request<unknown>("/auth/clerk/supplier-signup", { ignoreUnauthorized: true });
}

/** Save one step. A stale version is `409 supplier_signup_stale`. */
export async function saveGuidedSignupStep(
  expectedVersion: number,
  step: "eligibility" | "shop" | "location" | "pickup" | "prints" | "hours",
  value: Record<string, unknown>,
): Promise<unknown> {
  return request<unknown>("/auth/clerk/supplier-signup", {
    method: "PATCH",
    ignoreUnauthorized: true,
    body: JSON.stringify({ expectedVersion, step, value }),
  });
}

/** After enrollment: saved steps, `nextStep` and the payout hold, for Owner or Manager. */
export async function getMySupplierSignup(): Promise<unknown> {
  return request<unknown>("/me/supplier-signup");
}

/**
 * `POST /me/supplier-signup/finish` (gridgo-api `docs/SHOP_ONBOARDING_API.md`):
 * the Owner's last step. `live` is false while GRIDGO's release switches are
 * off; the setup is saved either way. Read through `finishShopSignup` in `lib/guidedSignup.ts`.
 */
export async function finishSupplierSignup(expectedVersion: number): Promise<unknown> {
  return request<unknown>("/me/supplier-signup/finish", {
    method: "POST",
    body: JSON.stringify({ expectedVersion }),
  });
}

/**
 * The unbranded sample picture GRIDGO hands every generated document listing,
 * fetched with the session so it can be uploaded once per listing.
 */
export async function guidedSignupSampleUrl(): Promise<{ url: string; token: string | null }> {
  return { url: `${getApiBase()}/auth/clerk/supplier-signup/document-sample`, token: await getAuthToken() };
}

/* --------------------------------------------------------------------------
   Provisional routes

   Two things a shop does for itself are being added to the platform in
   parallel with this app: moving its own pin, and sending Operations the
   papers that accredit it. Neither is in `docs/OPERATIONAL_MODEL_V2_API.md`
   yet, so the shapes below are the documented ones extended the obvious way —
   `shop { lat, lng, label }` exactly as enroll already accepts it,
   and the storage contract's own upload-then-attach pair.

   `lib/verification.ts` is the only caller and it treats a missing route as a
   fact to state rather than an error to swallow. When the platform lands
   these, this block is what changes.
   -------------------------------------------------------------------------- */

/** Mark one owned notification read; lib/alertsApi owns deployment fallback. */
export async function markNotificationRead(id: string): Promise<void> {
  await request(`/notifications/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ read: true }) });
}

/**
 * Mark one notification read and return it as its owner sees it.
 *
 * A tapped support push resolves its conversation this way: the push carries
 * no thread ID, and the returned row's `threadId` is only ever the owner's.
 * A deleted or foreign notification is `404`.
 */
export async function readNotification(id: string): Promise<Notification> {
  const result = await request<{ notification: Notification }>(`/notifications/${encodeURIComponent(id)}`, {
    method: "PATCH", body: JSON.stringify({ read: true }),
  });
  return result.notification;
}

/** Mark a named set read; lib/alertsApi.markAllRead owns the visible-id invariant. */
export async function markNotificationsRead(ids: string[]): Promise<void> {
  await Promise.all(ids.map((id) => request(`/notifications/${encodeURIComponent(id)}`, {
    method: "PATCH", body: JSON.stringify({ read: true }),
  })));
}

/** Provisional. Delete one of the caller's own notifications. */
export async function deleteNotification(id: string): Promise<void> {
  await request(`/notifications/${id}`, { method: "DELETE" });
}

/**
 * Move the signed-in shop's own pin through the live profile record.
 *
 * `PATCH /auth/me/shop` was never opened. The pin lives on
 * `/me/supplier-profile` next to the shop name, so a write here is the same
 * versioned patch as a name change — read the version, send the point.
 */
export async function updateShopLocation(shop: ShopLocation): Promise<SupplierProfile> {
  const profile = await getSupplierProfile();
  return updateSupplierProfile(profile.version, { shop });
}

/** gridgo-api's `VERIFICATION_DOCUMENT_TYPES`: the only slots a paper can fill. */
export type VerificationDocumentType =
  | "business_permit"
  | "valid_id"
  | "id_selfie"
  | "sample_work"
  /** Home printers (gridgo-api `docs/HOME_PRINTERS_API.md`). */
  | "barangay_clearance"
  | "tin";

/**
 * Bind an uploaded file to the caller's own accreditation (gridgo-api
 * `docs/STORAGE_API.md`, verification-document attachment rules).
 *
 * Uploading uses the ordinary `POST /files` route with a
 * `verification_document` purpose; this is the second half of that pair. The
 * body is `documentType` and nothing else — any other field is
 * `400 unexpected_target_field`. A permit or ID replaces the one already in
 * its slot on its own, so `replaceFileId` is not sent.
 */
export async function attachVerificationDocument(
  fileId: string,
  documentType: VerificationDocumentType,
  signal?: AbortSignal,
): Promise<StoredFile> {
  const result = await request<{ file: StoredFile }>(`/files/${fileId}/attach`, {
    method: "POST",
    body: JSON.stringify({ documentType }),
    signal,
  });
  return result.file;
}

/**
 * Sign out, and stop this phone receiving the account's push in the same call.
 *
 * The device token goes with the sign-out rather than through
 * `POST /devices/unregister` for a sequencing reason the contract is explicit
 * about: after logout the bearer token is invalid, so a phone that signs out
 * first can no longer authenticate an unregister and would keep waking for the
 * previous shop's job offers. Sending no token stays valid and behaves exactly
 * as it did before push existed.
 *
 * `deviceUnregistered` is `false` — with a `200` and a completed sign-out —
 * when no token was sent, the session had already expired, or the token now
 * belongs to somebody else. None of those is a failure worth showing anyone.
 */
export async function logout(deviceToken?: string | null): Promise<void> {
  try {
    await request("/auth/logout", {
      method: "POST",
      body: JSON.stringify(deviceToken ? { deviceToken } : {}),
    });
  } finally {
    setToken(null);
  }
}

/**
 * The `POST /devices` body, signed in or not. `installChannel` says how this
 * build was installed, so a release notice reaches it only once its own store
 * has the version; `capabilities` names the build-gated push flows this build
 * can handle (`DEVICE_CAPABILITIES`), so GRIDGO only offers them to updated
 * installs. Registration runs on every launch, so an upgrade is picked up on
 * the next one without signing out.
 */
function deviceBody(token: string, platform: DevicePlatform, tokenProvider: PushTokenProvider) {
  const channel = installChannel(platform);
  return {
    token,
    platform,
    appRole: "supplier",
    tokenProvider,
    capabilities: [...DEVICE_CAPABILITIES],
    ...(channel ? { installChannel: channel } : {}),
  };
}

/**
 * Register this installation's FCM token against the signed-in shop.
 *
 * Idempotent and cheap by design, so it is called on every launch and on every
 * token refresh: re-registering the same token under the same account updates
 * the one record, and registering a token held by another account **moves** it,
 * which is what a counter handset shared between a shop and its owner
 * produces. `201` means the token was new, `200` that it was updated or moved
 * — both are success, so only the body is read.
 */
export async function registerDevice(
  token: string,
  platform: DevicePlatform,
  tokenProvider: PushTokenProvider = pushTokenProvider(platform),
): Promise<{ device: Device; created: boolean; reassigned: boolean }> {
  return request<{ device: Device; created: boolean; reassigned: boolean }>("/devices", {
    method: "POST",
    body: JSON.stringify(deviceBody(token, platform, tokenProvider)),
  });
}

/**
 * Provisional. Register this phone **before anyone has signed in**.
 *
 * A shop that installs GRIDGO and does not sign in for a week is still a phone
 * GRIDGO needs to reach — "there is a new version, update your app" is exactly
 * the announcement that must land on a handset with no session. `POST /devices`
 * requires a bearer today; the platform is opening it to an unauthenticated
 * caller in parallel with this app, registering the token **unclaimed**. Signing
 * in then claims it through the ordinary {@link registerDevice}, because the
 * contract already moves a token from one owner to another on registration.
 *
 * Two deliberate differences from every other call in this module:
 *
 * - It never sends a bearer, even when one exists. A claimed registration is
 *   {@link registerDevice}'s job, and mixing the two would make which one ran
 *   depend on timing.
 * - It does not go through `request()`, so its `401` cannot clear the session.
 *   A deployment without this route answers `401`, and routing that through the
 *   unauthorized handler would sign a shop out because a *provisional* route is
 *   not live yet. `lib/push.ts`'s caller reads the status and treats `401`,
 *   `403`, `404` and `405` as "not open yet" rather than a failure.
 *
 * Throws {@link ApiError} exactly as `request()` would, so callers read one
 * shape.
 */
export async function registerDeviceUnclaimed(
  token: string,
  platform: DevicePlatform,
  tokenProvider: PushTokenProvider = pushTokenProvider(platform),
): Promise<void> {
  const controller = new AbortController();
  await withDeadline((async () => {
    const res = await fetch(`${getApiBase()}/devices`, {
      signal: controller.signal,
      method: "POST",
      headers: { ...appHeaders(), Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(deviceBody(token, platform, tokenProvider)),
    });
    if (!res.ok) {
      const text = await res.text();
      let data: unknown = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      }
      throw new ApiError(res.status, data);
    }
  })(), API_REQUEST_MS, () => controller.abort());
}

/**
 * Drop one registration.
 *
 * Prefer passing the token to {@link logout}. This exists for the case where
 * the session is still valid and only push is being turned off. A token
 * registered to a different account returns `404`, exactly as an unregistered
 * one does, so that asking cannot answer "is this token someone else's?".
 */
export async function unregisterDevice(token: string): Promise<void> {
  await request("/devices/unregister", {
    method: "POST",
    body: JSON.stringify({ token }),
  });
}

export async function getPaperPrices(shopId: string): Promise<PaperPrices> {
  return readPaperPrices(await request("/me/paper-prices"), shopId);
}

export async function savePaperPrices(shopId: string, patch: PaperPatch): Promise<PaperPrices> {
  return readPaperPrices(await request("/me/paper-prices", {
    method: "PATCH", body: JSON.stringify(patch),
  }), shopId);
}

export function getShopSetup() {
  return request<unknown>("/me/shop-setup");
}

export function snoozeShopSetup() {
  return request<unknown>("/me/shop-setup/snooze", { method: "POST", body: "{}" });
}

export function getShopPhotos() {
  return request<unknown>("/me/shop-photos");
}

export function updateShopPhotos(body: import("@/lib/shopPhotos").PhotoPatch) {
  return request<unknown>("/me/shop-photos", { method: "PATCH", body: JSON.stringify(body) });
}

/** The normal shop header pins all three operations to the selected shop. */
export async function getShopCode(shopId: string): Promise<ShopCode> {
  return readShopCode(await request("/me/shop-code"), shopId);
}

export async function requestShopSign(shopId: string): Promise<ShopCode> {
  return readShopCode(await request("/me/shop-code/sign", { method: "POST", body: "{}" }), shopId);
}

export function downloadShopPrint(file: ShopPrint): Promise<ArrayBuffer> {
  return request(`/me/shop-code/${file}`, {
    printType: printTypes[file],
    headers: { Accept: printTypes[file] },
    redirect: "manual",
  });
}

export async function me(options: { ignoreUnauthorized?: boolean; shopId?: string } = {}): Promise<User> {
  const result = await request<{
    user: User;
    shop?: unknown;
    memberships?: { role?: string }[];
    approvalCases?: { kind?: string; status?: string }[];
  }>("/auth/me", {
    targetShopId: options.shopId,
    ignoreUnauthorized: options.ignoreUnauthorized,
  });
  const shop = readShopSummary(result.shop);
  const worker = readWorker(result.shop);
  // A teammate's bootstrap (gridgo-api docs/SHOP_TEAM_API.md): `user` is the
  // person and `shop` the business. It carries no approval case — GRIDGO only
  // lets an active teammate in to a shop it serves, so active reads approved.
  // On a shared shop phone the Owner's own login reads the same way: the
  // person working is the one who picked themselves, with their role.
  // The business keeps its original ID after an ownership transfer. A current
  // staff or manager membership takes precedence over matching IDs.
  if (shop && (result.user?.id !== shop.id || worker || shop.role !== "owner")) {
    return {
      ...result.user,
      ...(worker ? { name: worker.name, worker } : {}),
      email: result.user.email ?? "",
      role: "supplier",
      supplierName: shop.name,
      shopId: shop.id,
      shopRole: shop.role,
      shopStatus: shop.status,
      verificationStatus: shop.status === "active" ? "approved" : "pending",
    };
  }
  const memberships = Array.isArray(result.memberships) ? result.memberships : [];
  if (!memberships.some((membership) => membership.role === "supplier")) {
    return result.user;
  }
  const supplierCase = (result.approvalCases || []).find((entry) => entry.kind === "supplier");
  const status = supplierCase?.status;
  const verificationStatus =
    status === "approved" || status === "pending" || status === "rejected" || status === "suspended"
      ? status
      : result.user.verificationStatus;
  // A pending shop takes jobs before it is verified once GRIDGO offers it.
  // The summary says so; its absence (an older API) keeps the old wait.
  const verification =
    verificationStatus === "pending" || verificationStatus === "unverified"
      ? await verificationForSession(result.user.id, options)
      : null;
  return {
    ...result.user,
    role: "supplier",
    ...(verificationStatus ? { verificationStatus } : {}),
    ...verification,
  };
}

/** The last verification summary each account was read with, for a failed read. */
const lastVerification = new Map<string, ShopVerification | null>();

/** Remember a summary read elsewhere (`hooks/useShopVerification.ts`). */
export function rememberVerification(userId: string, verification: ShopVerification | null): void {
  lastVerification.set(userId, verification);
}

/**
 * The verification note beside a pending shop's bootstrap. A route GRIDGO
 * does not have (403/404/405) is a definite "not offered". A slow or failed
 * read is not: it must never take a shop's existing jobs away, so it keeps
 * the last known answer for this account, and with none yet it says
 * `verificationUnreachable` and the floor stays open until a read lands
 * (GRIDGO still authorizes every job route itself).
 */
async function verificationForSession(
  userId: string,
  options: { ignoreUnauthorized?: boolean; shopId?: string },
): Promise<Pick<User, "verification" | "verificationUnreachable">> {
  try {
    const read = await withDeadline(
      getSupplierVerification(options),
      VERIFICATION_READ_DEADLINE_MS,
    );
    const verification = read?.verification ?? null;
    lastVerification.set(userId, verification);
    return { verification };
  } catch {
    if (lastVerification.has(userId)) return { verification: lastVerification.get(userId) ?? null };
    return { verification: null, verificationUnreachable: true };
  }
}

const VERIFICATION_READ_DEADLINE_MS = 8000;

/**
 * The Owner's verification read (gridgo-api `docs/SUPPLIER_VERIFICATION_API.md`):
 * summary, papers on file and the payouts waiting on it. Staff are refused.
 * Null when GRIDGO has no such route yet (404/405) or refuses it (403), so
 * nothing new is drawn.
 */
export async function getSupplierVerification(
  options: { ignoreUnauthorized?: boolean; shopId?: string } = {},
): Promise<ShopVerificationRead | null> {
  try {
    const body = await request<unknown>("/me/supplier-verification", {
      targetShopId: options.shopId,
      ignoreUnauthorized: options.ignoreUnauthorized,
    });
    return readShopVerification(body);
  } catch (error) {
    if (error instanceof ApiError && [403, 404, 405].includes(error.status)) return null;
    throw error;
  }
}

/* --------------------------------------------------------------------------
   Shop team (gridgo-api docs/SHOP_TEAM_API.md)
   -------------------------------------------------------------------------- */

function readShopSummary(value: unknown): ShopSummary | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<ShopSummary>;
  if (typeof row.id !== "string") return null;
  const role: ShopRole = readShopRole(row.role);
  const status: ShopMemberStatus =
    row.status === "active" || row.status === "removed" ? row.status : "pending";
  return { id: row.id, name: typeof row.name === "string" && row.name ? row.name : "Print shop", role, status };
}

function readWorker(value: unknown): { pinStaffId: string; name: string } | null {
  if (!value || typeof value !== "object") return null;
  const worker = (value as { worker?: unknown }).worker;
  if (!worker || typeof worker !== "object") return null;
  const row = worker as { pinStaffId?: unknown; name?: unknown };
  if (typeof row.pinStaffId !== "string" || !row.pinStaffId) return null;
  return { pinStaffId: row.pinStaffId, name: typeof row.name === "string" && row.name ? row.name : "Staff" };
}

/**
 * The team, its invites, phone-free staff and the week's positive view. An
 * older GRIDGO answers Owners only, with logins and invites — `hasPinStaff`
 * says which this is (`lib/teamRoster.ts`).
 */
export async function getShopTeam(): Promise<ShopTeam> {
  return readShopTeam(await request<unknown>("/me/shop-team"));
}

/** Owner only: whether the shop works alone and whether Staff see the ranking. */
export async function updateTeamSettings(change: Partial<TeamSettings>): Promise<TeamSettings | null> {
  const result = await request<{ settings?: unknown }>("/me/shop-team/settings", {
    method: "PATCH",
    body: JSON.stringify(change),
  });
  return readTeamSettings(result.settings);
}

/** The signed-in person's (or the picked PIN person's) own alerts and photo. */
export async function updateTeamSelf(change: { jobAlerts?: boolean; photoFileId?: string | null }): Promise<void> {
  await request("/me/shop-team/me", { method: "PATCH", body: JSON.stringify(change) });
}

/** Add someone with no phone or login: a name and a four-digit PIN for the shop's phone. */
export async function createPinStaff(input: {
  name: string;
  pin: string;
  role?: "staff" | "manager";
  photoFileId?: string;
}): Promise<TeamPerson | null> {
  const result = await request<{ member?: unknown }>("/me/shop-team/pin-staff", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return readPinPerson(result.member);
}

export async function updatePinStaff(
  id: string,
  change: { name?: string; role?: "staff" | "manager"; jobAlerts?: boolean; photoFileId?: string | null },
): Promise<void> {
  await request(`/me/shop-team/pin-staff/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(change),
  });
}

/** A new PIN. Whoever was working under the old one is sent back to the picker. */
export async function resetPinStaff(id: string, pin: string): Promise<void> {
  await request(`/me/shop-team/pin-staff/${encodeURIComponent(id)}/reset`, {
    method: "POST",
    body: JSON.stringify({ pin }),
  });
}

/** Removing a PIN person stops their PIN at once. */
export async function removePinStaff(id: string): Promise<void> {
  await request(`/me/shop-team/pin-staff/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** "Who's working?": the phone-free people who can pick themselves here. */
export async function getWorkingPicker(): Promise<{
  people: TeamPerson[];
  worker: { pinStaffId: string; name: string } | null;
}> {
  const result = await request<{ members?: unknown; worker?: unknown }>("/me/shop-team/working");
  const rows = Array.isArray(result.members) ? result.members : [];
  return {
    // Logins work on their own phones; the picker selects phone-free records only.
    people: rows
      .filter((row) => row && typeof row === "object" && (row as { kind?: unknown }).kind === "pin")
      .map(readPinPerson)
      .filter((person): person is TeamPerson => person != null && person.status === "active"),
    worker: readWorker({ worker: result.worker }),
  };
}

/** Pick a person with their PIN. The token is theirs for 30 minutes, on this phone only. */
export async function selectWorker(
  pinStaffId: string,
  pin: string,
): Promise<{ worker: { pinStaffId: string; name: string; role: ShopRole }; token: string; expiresAt: string | null }> {
  const result = await request<{ worker?: { pinStaffId?: unknown; id?: unknown; name?: unknown; role?: unknown }; token?: unknown; expiresAt?: unknown }>(
    "/me/shop-team/working/select",
    { method: "POST", body: JSON.stringify({ pinStaffId, pin }) },
  );
  const row = result.worker ?? {};
  const id = typeof row.pinStaffId === "string" ? row.pinStaffId : typeof row.id === "string" ? row.id : pinStaffId;
  if (typeof result.token !== "string" || !result.token) throw new Error("GRIDGO did not open this turn. Try again.");
  return {
    worker: { pinStaffId: id, name: typeof row.name === "string" ? row.name : "Staff", role: readShopRole(row.role) },
    token: result.token,
    expiresAt: typeof result.expiresAt === "string" ? result.expiresAt : null,
  };
}

/** Hand the phone back to the picker. Nobody is acting as anyone after this. */
/** Lock the shop phone, naming the turn being ended (its token may already be dropped locally). */
export async function lockWorker(turnToken: string | null = null): Promise<void> {
  await request("/me/shop-team/working/lock", {
    method: "POST",
    body: "{}",
    ...(turnToken ? { headers: { "X-GRIDGO-Worker-Token": turnToken } } : {}),
  });
}

/** A single-use, 24-hour invite. The token comes back once, only here. */
export async function createShopInvite(
  kind: InviteKind | "owner",
  identity?: string,
): Promise<CreatedInvite> {
  const result = await request<{ invite: TeamInvite; token: string }>("/me/shop-team/invites", {
    method: "POST",
    body: JSON.stringify(identity ? { kind, identity } : { kind }),
  });
  return { invite: result.invite, token: result.token };
}

/**
 * A role QR (report 628471C9): a code that joins the person who scans it
 * with exactly this role, active at once. It lives `refreshSeconds` (60 by
 * default); issuing one cancels the shop's open code for the same role.
 * GRIDGO refuses a Manager code to anyone but the Owner.
 */
export async function createRoleQr(role: "manager" | "staff"): Promise<CreatedInvite> {
  const result = await request<{ invite: TeamInvite; token: string; refreshSeconds?: number }>(
    "/me/shop-team/invites",
    { method: "POST", body: JSON.stringify({ kind: "qr", role }) },
  );
  const refreshSeconds = result.invite.refreshSeconds ?? result.refreshSeconds ?? null;
  return { invite: { ...result.invite, refreshSeconds }, token: result.token };
}

/**
 * What a scanned role QR would grant, without using it: the role and the
 * shop's name. Null for a legacy invite, which has no fixed role.
 */
export async function previewShopInvite(token: string): Promise<InvitePreview | null> {
  const result = await request<unknown>("/auth/shop-invites", {
    method: "POST",
    body: JSON.stringify({ token }),
    ignoreUnauthorized: true,
  });
  return readInvitePreview(result);
}

/**
 * New code: GRIDGO revokes this open invite and issues its replacement in one
 * step (same kind and recipient, a fresh 24 hours). The old link and QR stop
 * working the moment this succeeds; nothing changes if it fails.
 */
export async function replaceShopInvite(inviteId: string): Promise<CreatedInvite> {
  const result = await request<{ invite: TeamInvite; token: string }>(
    `/me/shop-team/invites/${encodeURIComponent(inviteId)}/replace`,
    { method: "POST", body: "{}" },
  );
  return { invite: result.invite, token: result.token };
}

export async function revokeShopInvite(inviteId: string): Promise<void> {
  await request(`/me/shop-team/invites/${encodeURIComponent(inviteId)}`, { method: "DELETE" });
}

/** Approve a pending person, or change an active member's role, alerts or photo. */
export async function updateShopMember(
  userId: string,
  change: { status: "active" } | { role: ShopRole } | { jobAlerts: boolean } | { photoFileId: string | null },
): Promise<TeamMember> {
  const result = await request<{ member: TeamMember }>(
    `/me/shop-team/members/${encodeURIComponent(userId)}`,
    { method: "PATCH", body: JSON.stringify(change) },
  );
  return result.member;
}

/** Decline a pending person or remove a member. Their next request is refused. */
export async function removeShopMember(userId: string): Promise<void> {
  await request(`/me/shop-team/members/${encodeURIComponent(userId)}`, { method: "DELETE" });
}

/**
 * Email/phone invites waiting for the signed-in person's verified Clerk
 * identity. Works before GRIDGO knows the person, so a 401 here is not a
 * dead session.
 */
export async function discoverShopInvites(): Promise<TeamInvite[]> {
  const result = await request<{ invites?: TeamInvite[] }>("/auth/shop-invites", {
    method: "POST",
    body: "{}",
    ignoreUnauthorized: true,
  });
  return Array.isArray(result.invites) ? result.invites : [];
}

export async function activeShops(): Promise<ShopSummary[]> {
  const result = await request<{ shops?: unknown[] }>("/me/shop-memberships");
  return (result.shops ?? []).map(readShopSummary).filter(
    (shop): shop is ShopSummary => shop?.status === "active",
  );
}

export async function selectShop(shopId: string): Promise<void> {
  const result = await request<{ lastUsedShopId?: string }>("/me/shop-memberships/selected", {
    targetShopId: shopId,
    method: "PATCH",
    body: JSON.stringify({ shopId }),
  });
  if (result.lastUsedShopId !== shopId) throw new Error("The shop selection was not saved.");
}

/** A role QR gives active access. Older invitations may need approval. */
export async function claimShopInvite(
  claim: { token: string } | { inviteId: string },
  name?: string,
): Promise<ShopSummary | null> {
  // `name` only names a person GRIDGO does not know yet; an existing one keeps theirs.
  const result = await request<{ shop?: unknown }>("/auth/shop-invites/claim", {
    method: "POST",
    body: JSON.stringify(name?.trim() ? { ...claim, name: name.trim() } : claim),
    ignoreUnauthorized: true,
  });
  return readShopSummary(result.shop);
}

export async function listOrders(): Promise<Order[]> {
  const result = await request<{ orders: Order[] }>("/orders");
  return result.orders;
}

export async function listJobs(): Promise<Order[]> {
  const result = await request<{ jobs: Order[] }>("/jobs");
  return result.jobs;
}

export async function getOrder(orderId: string): Promise<Order> {
  const result = await request<{ order: Order }>(`/orders/${orderId}`);
  return result.order;
}

/**
 * Pass on a newly assigned job. The reason is required and goes on the shop's
 * record (gridgo-api `docs/SHOP_RECOVERY_API.md`); `reasonCode` is the option
 * the shop picked, kept on its Performance record
 * (`docs/SUPPLIER_PERFORMANCE_API.md`).
 */
export async function declineJob(orderId: string, reason: string, reasonCode?: string): Promise<void> {
  await request(`/orders/${orderId}/decline`, {
    method: "POST",
    body: JSON.stringify(reasonCode ? { reason, reasonCode } : { reason }),
  });
}

export async function respondToFileReplacement(orderId: string, id: string, decision: "accept" | "decline") {
  return request<Pick<Order, "expressOrder">>(`/orders/${encodeURIComponent(orderId)}/express/file-replacement/respond`, {
    method: "POST", body: JSON.stringify({ id, decision }),
  });
}

export async function scopedArtworkUrl(read: ExpressArtworkRead, kind: "preview" | "download"): Promise<string> {
  const path = kind === "preview" ? read.previewPath : read.downloadPath;
  const location = await request<string | null>(path, { artworkRedirect: true, redirect: "manual" });
  if (typeof location === "string" && /^https?:\/\//i.test(location)) return location;
  // Browsers hide Location on a manual redirect. After the scoped authorization
  // succeeds, ask GRIDGO for its short-lived JSON link without forwarding headers.
  if (Platform.OS === "web" && location === null) {
    const link = await request<DownloadUrl>(`/files/${encodeURIComponent(read.fileId)}/${kind}-url`);
    return link.url;
  }
  throw new Error("Artwork link unavailable");
}

/**
 * Express (gridgo-api `docs/EXPRESS_API.md`): answer inside the five minutes.
 * `specialInstructionsRead` is sent only when the order has notes.
 */
export async function acceptExpress(orderId: string, specialInstructionsRead: boolean): Promise<void> {
  await request(`/orders/${orderId}/express/accept`, {
    method: "POST",
    body: JSON.stringify(specialInstructionsRead ? { specialInstructionsRead: true } : {}),
  });
}

/**
 * Knock (gridgo-api `docs/EXPRESS_API.md#knock-a-closed-shop`, pieces S3/S4):
 * a client asked this closed shop to take one Express job. GRIDGO sends only
 * the job's facts, the shop's own list price and a rounded distance — never
 * the client's name, phone, place or file. Behind the `knock` release switch:
 * off (or an older GRIDGO), every route answers `404`. `lib/knock.ts` reads it.
 */
export type ShopKnockItem = {
  paper?: string;
  colour?: string;
  planType?: string;
  quantity?: number;
};

export type ShopKnock = {
  id: string;
  status: string;
  job?: { productType?: string; fulfillmentMode?: string; items?: ShopKnockItem[] } | null;
  needed?: string;
  listPriceMinor?: number | null;
  distanceMeters?: number | null;
  createdAt?: string;
  expiresAt?: string;
  answeredAt?: string | null;
  orderId?: string;
  statusMessage?: string;
};

export async function listKnocks(): Promise<{ count: number; knocks: ShopKnock[] }> {
  const result = await request<{ count?: number; knocks?: ShopKnock[] }>("/me/knocks");
  const knocks = Array.isArray(result.knocks) ? result.knocks : [];
  return { count: typeof result.count === "number" ? result.count : knocks.length, knocks };
}

export async function getKnock(id: string): Promise<ShopKnock> {
  const result = await request<{ knock: ShopKnock }>(`/me/knocks/${encodeURIComponent(id)}`);
  return result.knock;
}

/** "Not today": ends the knock. Charges nothing and is never a missed job. */
export async function declineKnock(id: string): Promise<ShopKnock> {
  const result = await request<{ knock: ShopKnock }>(`/me/knocks/${encodeURIComponent(id)}/decline`, {
    method: "POST",
    body: "{}",
  });
  return result.knock;
}

/** "Yes, I'll take it": GRIDGO opens the normal Express minute for this shop only. */
export async function acceptKnock(id: string): Promise<{ knock: ShopKnock; orderId: string }> {
  return request<{ knock: ShopKnock; orderId: string }>(`/me/knocks/${encodeURIComponent(id)}/accept`, {
    method: "POST",
    body: "{}",
  });
}

/**
 * Discuss price on a new accept-first Express offer (gridgo-api
 * `docs/EXPRESS_API.md`, "Price discussion"; `lib/priceDiscussion.ts`). GRIDGO
 * pauses the minute, opens five minutes for both sides and writes the opening
 * line in the Express chat.
 */
export async function startPriceDiscussion(orderId: string): Promise<void> {
  await request(`/orders/${encodeURIComponent(orderId)}/express/price-discussion`, { method: "POST", body: "{}" });
}

/**
 * The one agreed-price card. `printingMinor` is the new printing price (what
 * the shop gets) and must be higher than the listed one — or, with GRIDGO's
 * lowering switch on, below the price in force: a lower price that applies at
 * once (`lib/priceLowering.ts`).
 */
export async function sendPriceOffer(
  orderId: string,
  // `reason` is required for the higher-price card; optional on a lower price (`lib/priceLowering.ts`).
  offer: { printingMinor: number; reason?: PriceReason; note?: string; specialInstructionsRead?: boolean },
): Promise<void> {
  await request(`/orders/${encodeURIComponent(orderId)}/express/price-offer`, {
    method: "POST",
    body: JSON.stringify(offer),
  });
}

/**
 * The discussion on its own. The shop that started it can still read the
 * result here after the job has moved to another shop.
 */
export async function getPriceDiscussion(orderId: string): Promise<PriceDiscussion | null> {
  const result = await request<{ priceDiscussion?: unknown }>(
    `/orders/${encodeURIComponent(orderId)}/express/price-discussion`,
  );
  return parsePriceDiscussion(result.priceDiscussion);
}

/**
 * Ask price (gridgo-api `docs/EXPRESS_API.md`, "Ask price"; `lib/askPrice.ts`):
 * the form a shop with no live rate fills in within the minute. Owner only.
 */
export async function getAskPriceForm(orderId: string): Promise<AskPriceForm | null> {
  const result = await request<unknown>(`/orders/${encodeURIComponent(orderId)}/express/ask-price`);
  return parseAskPriceForm(result);
}

/** Save the shop's own rates. GRIDGO accepts exactly the fields it sent, in whole pesos. */
export async function saveAskPrices(
  orderId: string,
  body: { pricesMinor: Record<string, Record<string, number>>; specialInstructionsRead?: boolean },
): Promise<AskPriceSaved> {
  const result = await request<unknown>(`/orders/${encodeURIComponent(orderId)}/express/ask-price`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return parseAskPriceSaved(result);
}

/** "Not now": the client chooses another shop at once. */
export async function askPriceNotNow(orderId: string): Promise<void> {
  await request(`/orders/${encodeURIComponent(orderId)}/express/ask-price/not-now`, { method: "POST", body: "{}" });
}

/** The Owner's Express settings; only `askPrice.noPricesYet` is read here (`lib/askPrice.ts`). */
export async function getExpressSettings(): Promise<unknown> {
  return request<unknown>("/me/express-settings");
}

/**
 * Pass an Express order on. GRIDGO moves a document order to the next nearest
 * Express shop when one is free; A3, Plans and a request with no shop left go
 * back to the client instead (`repickRequired`). The answer says which.
 */
export async function declineExpress(
  orderId: string,
  reason: string,
): Promise<{ expressOrder?: { currentSupplierId?: string | null; repickRequired?: boolean } | null }> {
  const result = await request<{ expressOrder?: { currentSupplierId?: string | null; repickRequired?: boolean } | null } | null>(
    `/orders/${orderId}/express/decline`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
  );
  return result ?? {};
}

/**
 * A home printer hands an accepted Express job on (gridgo-api
 * `docs/HOME_PRINTERS_API.md` §9). GRIDGO moves it to the next printer at the
 * same price; within the free window it is not counted against the printer.
 */
export async function giveBackExpress(orderId: string, reason: string): Promise<void> {
  await request(`/orders/${orderId}/express/give-back`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

/** The owner's home printing: level, online switch and private pin. Read through `lib/homePrinter.ts`. */
export async function getHomePrinter(): Promise<unknown> {
  return request<unknown>("/me/home-printer");
}

/** One versioned change to home printing (`expectedVersion` included by the caller). */
export async function patchHomePrinter(body: Record<string, unknown>): Promise<unknown> {
  return request<unknown>("/me/home-printer", { method: "PATCH", body: JSON.stringify(body) });
}

/**
 * Whether this GRIDGO offers home printers: its settings carry `homePrinter`.
 * Quiet like the payout schedule read, because sign-up asks before the shop exists.
 */
export async function getHomePrinterOffered(): Promise<boolean> {
  const result = await request<{ settings?: Record<string, unknown> }>("/settings", { ignoreUnauthorized: true });
  const policy = result.settings?.homePrinter;
  return Boolean(policy && typeof policy === "object");
}

/**
 * Close a ready Express pickup with the client's six-digit counter code. A
 * wrong code is `409`; five wrong ones lock the counter with `429` and
 * `retryAfter`, read through `counterCodeOutcome` in `lib/expressOrder.ts`.
 */
export async function enterCounterCode(orderId: string, code: string): Promise<void> {
  await request(`/orders/${orderId}/express/pickup`, {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

/**
 * Hand over an on-my-way pickup with the client's 6-digit PIN (gridgo-api
 * `docs/EXPRESS_API.md`, "On my way and pickup PIN"). Same route as the
 * counter code; `cashReceived` says the cash to collect was taken, and is sent
 * only when GRIDGO named an amount. A wrong PIN hands nothing over; every
 * refusal is read through `pinOutcome` in `lib/expressOrder.ts`.
 */
export async function handOverWithPin(orderId: string, code: string, cashReceived: boolean): Promise<void> {
  await request(`/orders/${orderId}/express/pickup`, {
    method: "POST",
    body: JSON.stringify(cashReceived ? { code, cashReceived: true } : { code }),
  });
}

/**
 * "60 of 100" while a job is on the press (gridgo-api
 * `docs/ORDER_TRACKING_API.md`, "Printing progress"). The client sees it on
 * their tracker; it never pushes.
 */
export async function reportProductionProgress(
  orderId: string,
  progress: { done: number; total: number; unit?: "pages" | "copies" | "pieces" },
): Promise<void> {
  await request(`/orders/${orderId}/production-progress`, {
    method: "POST",
    body: JSON.stringify(progress),
  });
}

/**
 * Give back a job the shop already accepted, at any stage before the rider
 * collects it. The reason is required and goes on the shop's record, with the
 * picked option as `reasonCode`.
 */
export async function cancelJob(orderId: string, reason: string, reasonCode?: string): Promise<void> {
  await request(`/orders/${orderId}/shop-cancel`, {
    method: "POST",
    body: JSON.stringify(reasonCode ? { reason, reasonCode } : { reason }),
  });
}

/**
 * Every job this shop let go — no answer in time, declined, or cancelled —
 * with the stage it was at. Read only through `normalizeShopFailures` in
 * `lib/shopRecovery.ts`.
 */
export async function getMyShopFailures(): Promise<unknown> {
  return request<unknown>("/me/shop-failures");
}

/**
 * Ask the client for a later ready-by time. Once per job, during production.
 * `proposedReadyBy` carries its timezone. Read the answer through
 * `normalizeRescheduleRequest` in `lib/reschedule.ts`.
 */
export async function requestNewDeadline(
  orderId: string,
  body: { reason: string; proposedReadyBy: string },
): Promise<unknown> {
  return request<unknown>(`/orders/${orderId}/reschedule-request`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/**
 * Every deadline request this shop has made, newest first, whatever the
 * answer. Read only through `normalizeRescheduleRequests` in `lib/reschedule.ts`.
 */
export async function getMyRescheduleRequests(): Promise<unknown> {
  return request<unknown>("/me/reschedule-requests");
}

/**
 * Ask the client to approve a change to the job (gridgo-api
 * `docs/ORDER_CHANGES_API.md`). The same key and body replay the first
 * answer; read it through `normalizeChangeRequest` in `lib/orderChanges.ts`.
 */
export async function requestOrderChange(
  orderId: string,
  body: {
    lineItemId?: string;
    reason: string;
    proposedSpec?: string;
    extraPrincipalMinor?: number;
    /** A shop's corrected colour pages; GRIDGO derives the extra from them. */
    colourCorrection?: { pages: { fileId: string; page: number; strongColourBps: number; sheetPriceMinor: number }[] };
  },
  idempotencyKey: string,
): Promise<unknown> {
  return request<unknown>(`/orders/${orderId}/change-requests`, {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(body),
  });
}

const printRequestsPath = "/supplier/order-flow/requests";

export async function listPrintRequests() {
  const result = await request<{ requests: RequestSummary[] }>(printRequestsPath);
  return result.requests;
}

export function getPrintRequest(id: string) {
  return request<PrintRequest>(`${printRequestsPath}/${encodeURIComponent(id)}`);
}

export async function replyToPrintRequest(id: string, expectedVersion: number, reply: ShopReply, key: string) {
  const result = await request<{ deal: Deal }>(`${printRequestsPath}/${encodeURIComponent(id)}/reply`, {
    method: "POST",
    headers: { "Idempotency-Key": key },
    body: JSON.stringify({ expectedVersion, ...reply }),
  });
  return result.deal;
}

const newOrdersPath = "/supplier/one-order-flow/requests";

export async function listNewOrders() {
  const result = await request<{ requests: NewOrderSummary[] }>(newOrdersPath);
  return result.requests;
}

export function getNewOrder(id: string) {
  return request<NewOrder>(`${newOrdersPath}/${encodeURIComponent(id)}`);
}

export function previewNewOrderOffer(
  id: string, input: { expectedVersion: number; unitMinor: number; readyAt: string }, signal: AbortSignal,
) {
  return request<{ shopPayMinor: number }>(`${newOrdersPath}/${encodeURIComponent(id)}/offer-preview`, {
    method: "POST", body: JSON.stringify(input), signal,
  });
}

export async function replyToNewOrder(id: string, expectedVersion: number, reply: NewReply, key: string) {
  const result = await request<{ deal: NewDeal }>(`${newOrdersPath}/${encodeURIComponent(id)}/reply`, {
    method: "POST",
    headers: { "Idempotency-Key": key },
    body: JSON.stringify({ expectedVersion, ...reply }),
  });
  return result.deal;
}

/** Platform-wide settings. Read for the issue-window length, never assumed. */
export async function getSettings(): Promise<Settings> {
  const result = await request<{ settings: Settings }>("/settings");
  return result.settings;
}

/**
 * The payout schedule and launch-bonus terms (`GET /settings` `shopMoney`), or
 * null when GRIDGO does not offer them or cannot be read. Quiet on purpose:
 * sign-up reads it on a Clerk session GRIDGO has not enrolled yet, and a 401
 * there must not sign the shop out — it only leaves "How you earn" unsaid.
 */
export async function getShopMoneySchedule(): Promise<ShopMoneySchedule | null> {
  try {
    const result = await request<{ settings?: Settings }>("/settings", { ignoreUnauthorized: true });
    return readShopMoneySchedule(result.settings?.shopMoney);
  } catch {
    return null;
  }
}

/**
 * The weekly settlement rules and the payment gateway's name (`GET /settings`,
 * gridgo-api `docs/SHOP_WEEKLY_SETTLEMENT_API.md`). Null rules on an API
 * without weekly settlement, so Money stays the daily statement. Quiet, like
 * `getShopMoneySchedule`.
 */
export async function getShopMoneySettings(): Promise<{
  schedule: ShopMoneySchedule | null;
  rules: ShopMoneyRules | null;
  gatewayName: string | null;
  /** A failed read must not turn a cached weekly statement into a daily one. */
  failed?: boolean;
}> {
  try {
    const result = await request<{ settings?: Settings }>("/settings", { ignoreUnauthorized: true });
    const name = result.settings?.paymentGatewayDisplayName;
    return {
      schedule: readShopMoneySchedule(result.settings?.shopMoney),
      rules: readShopMoneyRules(result.settings?.shopMoney),
      gatewayName: typeof name === "string" && name.trim() ? name.trim() : null,
    };
  } catch {
    return { schedule: null, rules: null, gatewayName: null, failed: true };
  }
}

/**
 * Send the receipt for a weekly settlement request. The picture is uploaded
 * first as `shop_payment_receipt`; `reference` is the transfer's own reference
 * from the shop's banking app. Sending it does not reopen a paused shop —
 * GRIDGO's check does.
 */
export async function submitShopPaymentReceipt(
  requestId: string,
  body: { amountMinor: number; reference: string; receiptFileId: string },
): Promise<unknown> {
  return request<unknown>(`/me/shop-money/payments/${encodeURIComponent(requestId)}/receipt`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/**
 * The Owner's balances with GRIDGO (gridgo-api `docs/SHOP_MONEY_API.md`).
 * Null when GRIDGO has no such route yet (404/405) or refuses it (403, Staff),
 * so Money draws what it did before.
 */
export async function getShopMoney(period: MoneyPeriod): Promise<ShopMoneyRead | null> {
  try {
    const body = await request<unknown>(`/me/shop-money?period=${period}`);
    return readShopMoney(body);
  } catch (error) {
    if (error instanceof ApiError && [403, 404, 405].includes(error.status)) return null;
    throw error;
  }
}

/**
 * The Owner's local leaderboard (`lib/leaderboard.ts`, gridgo-api
 * `docs/SHOP_LEADERBOARDS_API.md`). Null when GRIDGO refuses (Staff, a
 * Manager) or does not have the route yet.
 */
export async function getShopLeaderboard(period: LeaderboardPeriod): Promise<ShopLeaderboard | null> {
  try {
    const body = await request<unknown>(`/me/shop-leaderboard?period=${period}`);
    return readShopLeaderboard(body);
  } catch (error) {
    if (error instanceof ApiError && [403, 404, 405].includes(error.status)) return null;
    throw error;
  }
}

/** GRIDGO's live hours as `GET /settings` states them. Read through `lib/dispatchHours.ts`. */
export async function getOperatingStatus(): Promise<unknown> {
  const result = await request<{ operatingStatus?: unknown }>("/settings");
  return result.operatingStatus ?? null;
}

export async function transitionOrder(
  orderId: string,
  state: string,
  extra: Record<string, unknown> = {},
): Promise<Order> {
  const result = await request<{ order: Order }>(`/orders/${orderId}/transition`, {
    method: "POST",
    body: JSON.stringify({ state, ...extra }),
  });
  return result.order;
}

export async function getTaxonomy(): Promise<Taxonomy> {
  const result = await request<{ taxonomy: Taxonomy }>("/taxonomy");
  return result.taxonomy;
}

/**
 * Types a listing may tick, as GRIDGO names them today.
 *
 * A missing route is an empty list so the frozen chart can stand in. The plus
 * field never invents a code from this response.
 */
export async function getAcceptedFileFormats(): Promise<PublishedFileFormat[]> {
  try {
    return readPublishedFormats(await request<unknown>("/accepted-file-formats"));
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 405)) return [];
    throw error;
  }
}

/** The signed-in shop's own service lines (the API scopes this by bearer). */
export async function listSupplierServices(): Promise<SupplierService[]> {
  const result = await request<{ services: SupplierService[] }>("/supplier-services");
  return result.services;
}

export async function updateSupplierService(
  serviceId: string,
  patch: SupplierServicePatch,
): Promise<SupplierService> {
  const result = await request<{ service: SupplierService }>(
    `/supplier-services/${serviceId}`,
    { method: "PATCH", body: JSON.stringify(patch) },
  );
  return result.service;
}

/** Declare a capability line. It lands as a draft until the shop submits it. */
export async function createSupplierService(
  categoryCode: string,
): Promise<SupplierService> {
  const result = await request<{ service: SupplierService }>("/supplier-services", {
    method: "POST",
    body: JSON.stringify({ categoryCode }),
  });
  return result.service;
}

/** Hand a line to Operations for verification. */
export async function submitSupplierService(serviceId: string): Promise<SupplierService> {
  const result = await request<{ service: SupplierService }>(
    `/supplier-services/${serviceId}/submit`,
    { method: "POST", body: "{}" },
  );
  return result.service;
}

/** Stop offering a line. In-flight jobs are unaffected. */
export async function withdrawSupplierService(
  serviceId: string,
): Promise<SupplierService> {
  const result = await request<{ service: SupplierService }>(
    `/supplier-services/${serviceId}/withdraw`,
    { method: "POST", body: "{}" },
  );
  return result.service;
}

export type NotificationInbox = {
  notifications: Notification[];
  /** Optional inbox resume hint; the current live hook reconciles instead of seeding from it. */
  snapshot: string | null;
};

export async function listNotificationInbox(): Promise<NotificationInbox> {
  const result = await request<{
    notifications?: Notification[];
    snapshot?: string | null;
  }>("/notifications?role=supplier");
  return {
    notifications: Array.isArray(result.notifications) ? result.notifications : [],
    snapshot: result.snapshot ?? null,
  };
}

export async function listNotifications(): Promise<Notification[]> {
  return (await listNotificationInbox()).notifications;
}

/**
 * Object storage the API may or may not have. `storage` is absent on API
 * builds without file support — the app must treat that as "unavailable"
 * rather than assuming an upload route exists.
 */
export type Health = {
  ok: boolean;
  storage?: { status: "checking" | "available" | "unavailable" | "initializing" };
};

export async function health(): Promise<Health> {
  return request("/health");
}

/**
 * Bind an uploaded file to one payout milestone as its Proof of Fulfilment.
 *
 * This is what makes a milestone releasable; the upload alone changes nothing,
 * and the job's own state does not move. A file can back one record only, so
 * each milestone needs its own upload.
 */
export async function attachFulfilmentProof(
  fileId: string,
  orderId: string,
  milestoneCode: MilestoneCode,
): Promise<{ file: StoredFile; order: Order }> {
  return request(`/files/${fileId}/attach`, {
    method: "POST",
    body: JSON.stringify({ orderId, milestoneCode }),
  });
}

/**
 * Put a stored `production_photo` on the job. Only while the job is in
 * production or being packed; it releases no part of the payout.
 */
export async function attachProductionPhoto(
  fileId: string,
  orderId: string,
): Promise<{ file: StoredFile; order?: Order }> {
  return request(`/files/${fileId}/attach`, {
    method: "POST",
    body: JSON.stringify({ orderId }),
  });
}

/**
 * Put a stored `finished_product_photo` on the job. Newer handover only, and
 * only in production; it moves no state until `submitFinishedProducts`.
 */
export async function attachFinishedProductPhoto(
  fileId: string,
  orderId: string,
): Promise<{ file: StoredFile; order?: Order }> {
  return request(`/files/${fileId}/attach`, { method: "POST", body: JSON.stringify({ orderId }) });
}

/**
 * Send the finished-product photos on the job for GRIDGO's review
 * (`docs/SHOP_HANDOVER_API.md`). Every attached photo not already reviewed
 * goes; the job moves to `supplier_self_qc` until GRIDGO answers.
 */
export async function submitFinishedProducts(orderId: string): Promise<Order> {
  const result = await request<{ order: Order }>(`/orders/${orderId}/production-finished`, {
    method: "POST",
    body: JSON.stringify({}),
  });
  return result.order;
}

/**
 * Put a stored `supplier_invoice` scan on the job (gridgo-api
 * `docs/SHOP_RECEIPT_SCAN_API.md`). Moves no state and no money; Operations
 * sees it at once. A second scan does not remove the first: Operations reads
 * the newest.
 */
export async function attachReceiptScan(fileId: string, orderId: string): Promise<{ file: StoredFile; order?: Order }> {
  return request(`/files/${fileId}/attach`, { method: "POST", body: JSON.stringify({ orderId }) });
}

/** Attach packed-work evidence without changing state or payout. */
export async function attachPackingPhoto(fileId: string, orderId: string): Promise<{ file: StoredFile; order?: Order }> {
  return request(`/files/${fileId}/attach`, { method: "POST", body: JSON.stringify({ orderId }) });
}

export async function getFile(fileId: string): Promise<StoredFile> {
  const result = await request<{ file: StoredFile }>(`/files/${fileId}`);
  return result.file;
}

/** Short-lived signed URL. Request a fresh one rather than caching it. */
export async function getDownloadUrl(fileId: string): Promise<DownloadUrl> {
  return request(`/files/${fileId}/download-url`);
}


/* --------------------------------------------------------------------------
   The shop's own board — listings

   The contract is `docs/SUPPLIER_CATALOG_API.md` in gridgo-api. Read it before
   touching anything here; nothing below invents a path.

   Two shapes run through every call:

   - These return the response body as `unknown`. `lib/listings.ts` is the only
     place that reads a listing's shape, exactly as `lib/taxonomy.ts` is the
     only place that reads the chart's — so a field the platform renames costs
     one normaliser, not fifteen screens.
   - **Every mutation of an existing record carries its version**, as both
     `expectedVersion` in the body and `If-Match` in the header, or GRIDGO
     answers `400 expected_version_required`. Which record's version depends on
     what is being changed: the *item* for the listing, its formats, its photos
     and for creating a group; the *group* for renaming it, deleting it, and for
     every option inside it. Getting that wrong is a `409`, not a silent write.
   -------------------------------------------------------------------------- */

/** Body plus `If-Match`. GRIDGO accepts either; sending both is unambiguous. */
function versioned(
  version: number | null | undefined,
  body: Record<string, unknown> = {},
): RequestOptions {
  const init: RequestOptions = { body: JSON.stringify({ ...body, expectedVersion: version }) };
  if (version != null) init.headers = { "If-Match": String(version) };
  return init;
}

/**
 * Version a DELETE without a JSON body or `If-Match`.
 *
 * GRIDGO reads `expectedVersion` from the query, the header, or the body.
 * A body-less DELETE used to 400; putting the version only in `If-Match`
 * then failed on web because that header was not CORS-allowed, and the shop
 * was told to check its connection. The query string is what both sides
 * already agree on and what a browser will actually send.
 */
function versionedPath(path: string, version: number | null | undefined): string {
  if (version == null) return path;
  const join = path.includes("?") ? "&" : "?";
  return `${path}${join}expectedVersion=${encodeURIComponent(String(version))}`;
}

/**
 * What the shop asks its own board for.
 *
 * Every one of these is a GRIDGO predicate, not a local `.filter` — the hunt,
 * the kind of work, on-the-board vs hidden and the sort all run in PostgreSQL
 * so a shop with two hundred samples does not download two hundred samples to
 * look at eight. `docs/SUPPLIER_CATALOG_API.md` in gridgo-api is the contract.
 */
export type CatalogListQuery = {
  /** The hunt. Trimmed and capped at 80 by GRIDGO; blank is the whole board. */
  q?: string | null;
  sort?: string | null;
  subcategoryCode?: string | null;
  /** True for on the board, false for hidden, null/undefined for both. */
  active?: boolean | null;
  /** Page size. GRIDGO defaults to 20 and refuses more than 50. */
  limit?: number | null;
  /** An opaque `nextCursor` from the page before this one. */
  cursor?: string | null;
};

/**
 * Every listing this shop owns, draft and on-the-board alike, one page at a
 * time. Answers `{ items, total, nextCursor? }`.
 */
export async function listCatalogItems(query: CatalogListQuery = {}): Promise<unknown> {
  const params = new URLSearchParams();
  const q = (query.q ?? "").trim();
  if (q) params.set("q", q);
  if (query.sort) params.set("sort", query.sort);
  if (query.subcategoryCode) params.set("subcategoryCode", query.subcategoryCode);
  if (query.active != null) params.set("active", query.active ? "true" : "false");
  if (query.limit != null) params.set("limit", String(query.limit));
  if (query.cursor) params.set("cursor", query.cursor);
  const search = params.toString();
  return request<unknown>(`/me/catalog-items${search ? `?${search}` : ""}`);
}

/**
 * The shop's own late-production records, newest first (gridgo-api
 * `docs/PRODUCTION_PENALTIES_API.md`). Read only through
 * `normalizeLapses` in `lib/productionLapse.ts`.
 */
export async function getMyProductionLapses(): Promise<unknown> {
  return request<unknown>("/me/production-lapses");
}

/**
 * The shop's warnings, late-finish notices, on-time rate and Top Pick
 * standing over the last 30 days (gridgo-api
 * `docs/SUPPLIER_PERFORMANCE_API.md`). Read only through
 * `normalizePerformance` in `lib/performance.ts`.
 */
export async function getMyPerformance(): Promise<unknown> {
  return request<unknown>("/me/performance");
}

/**
 * Whether clients can be matched with this shop, and what is missing.
 * Read only through `normalizeReadiness` in `lib/readiness.ts`.
 */
export async function getSupplierReadiness(): Promise<unknown> {
  return request<unknown>("/me/supplier-readiness");
}

export async function getCatalogItem(itemId: string): Promise<unknown> {
  return request<unknown>(`/me/catalog-items/${encodeURIComponent(itemId)}`);
}

/**
 * The shop's own accreditation lines, as the catalog contract projects them.
 *
 * `/supplier-services` is the older route the accreditation screens use and it
 * carries no `acceptedFormats`, which is exactly what a listing inherits — so
 * the board reads the `/me` projection instead of guessing that a line accepts
 * nothing.
 */
export async function listMyCatalogServices(): Promise<unknown> {
  return request<unknown>("/me/supplier-services");
}

/**
 * Open a listing. `starterId` clones a GRIDGO starter's steps and add-ons into
 * the shop's own rows at create time; without one the listing starts blank.
 */
export async function createCatalogItem(body: Record<string, unknown>): Promise<unknown> {
  return request<unknown>("/me/catalog-items", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function updateCatalogItem(
  itemId: string,
  version: number | null,
  body: Record<string, unknown>,
): Promise<unknown> {
  return request<unknown>(`/me/catalog-items/${encodeURIComponent(itemId)}`, {
    method: "PATCH",
    ...versioned(version, body),
  });
}

/**
 * The dates clients would see for a production time not saved yet
 * (gridgo-api `docs/SCHEDULING_API.md`). Read only through
 * `normalizePreview` in `lib/productionTimePreview.ts`.
 */
export async function getProductionTimePreview(
  itemId: string,
  query: Record<string, string>,
): Promise<unknown> {
  const search = new URLSearchParams(query).toString();
  return request<unknown>(
    `/me/catalog-items/${encodeURIComponent(itemId)}/production-time-preview?${search}`,
  );
}

/**
 * One production time for every listing the shop owns, hidden ones and
 * drafts included. `expectedVersions` names every one of them, or GRIDGO
 * answers `409 catalog_items_stale` and changes nothing.
 */
export async function applyCatalogProductionTime(body: {
  productionTime: Record<string, unknown>;
  expectedVersions: Record<string, number>;
}): Promise<unknown> {
  return request<unknown>("/me/catalog-items/production-time", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/**
 * Take a listing off the shop.
 *
 * A listing a client has already ordered from is archived rather than deleted,
 * and GRIDGO says which by what it returns: the archived item, or `{ ok: true }`.
 * The caller has to tell the shop which happened — "gone" and "kept for a job
 * you already have" are different facts.
 */
export async function deleteCatalogItem(
  itemId: string,
  version: number | null,
): Promise<unknown> {
  return request<unknown>(versionedPath(`/me/catalog-items/${encodeURIComponent(itemId)}`, version), {
    method: "DELETE",
  });
}

/**
 * Replace the listing's accepted-format set.
 *
 * `mode` is the field GRIDGO reads: `inherit` keeps no item rows and follows
 * the service line, `override` requires at least one active governed code.
 */
export async function putCatalogItemFileFormats(
  itemId: string,
  version: number | null,
  mode: "inherit" | "override",
  formatCodes: string[],
): Promise<unknown> {
  return request<unknown>(`/me/catalog-items/${encodeURIComponent(itemId)}/file-formats`, {
    method: "PUT",
    ...versioned(version, { mode, formatCodes }),
  });
}

/**
 * Open a step or an add-on.
 *
 * GRIDGO will not create an empty group — a step with nothing to choose is a
 * dead end on a client's screen — so the first option goes in the same call.
 */
export async function createCatalogOptionGroup(
  itemId: string,
  itemVersion: number | null,
  body: Record<string, unknown>,
): Promise<unknown> {
  return request<unknown>(`/me/catalog-items/${encodeURIComponent(itemId)}/option-groups`, {
    method: "POST",
    ...versioned(itemVersion, body),
  });
}

export async function updateCatalogOptionGroup(
  itemId: string,
  groupId: string,
  groupVersion: number | null,
  body: Record<string, unknown>,
): Promise<unknown> {
  return request<unknown>(
    `/me/catalog-items/${encodeURIComponent(itemId)}/option-groups/${encodeURIComponent(groupId)}`,
    { method: "PATCH", ...versioned(groupVersion, body) },
  );
}

export async function deleteCatalogOptionGroup(
  itemId: string,
  groupId: string,
  groupVersion: number | null,
): Promise<unknown> {
  return request<unknown>(
    versionedPath(
      `/me/catalog-items/${encodeURIComponent(itemId)}/option-groups/${encodeURIComponent(groupId)}`,
      groupVersion,
    ),
    { method: "DELETE" },
  );
}

export async function createCatalogOption(
  groupId: string,
  groupVersion: number | null,
  body: Record<string, unknown>,
): Promise<unknown> {
  return request<unknown>(`/me/catalog-option-groups/${encodeURIComponent(groupId)}/options`, {
    method: "POST",
    ...versioned(groupVersion, body),
  });
}

export async function updateCatalogOption(
  groupId: string,
  optionId: string,
  groupVersion: number | null,
  body: Record<string, unknown>,
): Promise<unknown> {
  return request<unknown>(
    `/me/catalog-option-groups/${encodeURIComponent(groupId)}/options/${encodeURIComponent(optionId)}`,
    { method: "PATCH", ...versioned(groupVersion, body) },
  );
}

export async function deleteCatalogOption(
  groupId: string,
  optionId: string,
  groupVersion: number | null,
): Promise<unknown> {
  return request<unknown>(
    versionedPath(
      `/me/catalog-option-groups/${encodeURIComponent(groupId)}/options/${encodeURIComponent(optionId)}`,
      groupVersion,
    ),
    { method: "DELETE" },
  );
}

/**
 * Set the order of a listing's sample photos. The first id is the board thumb.
 *
 * The first id is the board thumb. A shorter list is the samples that stay —
 * that is how a photo comes off a listing. An unknown id is rejected as stale.
 */
export async function reorderCatalogItemPhotos(
  itemId: string,
  version: number | null,
  fileIds: string[],
): Promise<unknown> {
  return request<unknown>(`/me/catalog-items/${encodeURIComponent(itemId)}/photos/reorder`, {
    method: "POST",
    ...versioned(version, { fileIds }),
  });
}

/**
 * Bind an uploaded photo to one listing.
 *
 * Attaching at a `sortOrder` a photo already holds **replaces** that photo,
 * which is the only way a sample comes off a listing: the contract has no
 * detach, and an attached file cannot be deleted while it is referenced.
 */
export async function attachCatalogItemPhoto(
  fileId: string,
  catalogItemId: string,
  sortOrder: number,
  altText?: string,
): Promise<unknown> {
  const body: Record<string, unknown> = { catalogItemId, sortOrder };
  if (altText) body.altText = altText;
  return request<unknown>(`/files/${encodeURIComponent(fileId)}/attach`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/**
 * GRIDGO's own starters for one kind of work.
 *
 * Platform seed data, not records the shop mutates: creating from one copies
 * its steps and add-ons into the shop's own rows, and the starter is never
 * referenced again.
 */
export async function listListingStarters(subcategoryCode: string): Promise<unknown> {
  return request<unknown>(
    `/listing-starters?subcategoryCode=${encodeURIComponent(subcategoryCode)}`,
  );
}

/*
  Listing review (gridgo-api `docs/SUPPLIER_CATALOG_API.md#listing-review-and-product-type-picker`).
  Read only through `lib/productTypes.ts` and `lib/listings.ts`.
*/

/** Every active product type, with one approved sample and its starters. Answers `{ productTypes }`. */
export async function listProductTypes(): Promise<unknown> {
  return request<unknown>("/me/product-types");
}

/** Send a listing to Operations. Validates completeness; answers `{ item }`. */
export async function submitCatalogItem(
  itemId: string,
  version: number | null,
): Promise<unknown> {
  return request<unknown>(`/me/catalog-items/${encodeURIComponent(itemId)}/submit`, {
    method: "POST",
    ...versioned(version, {}),
  });
}

/** Ask Operations for a product type GRIDGO does not list. Answers `201 { request }`. */
export async function createProductTypeRequest(body: {
  categoryCode: string;
  name: string;
  description: string;
}): Promise<unknown> {
  return request<unknown>("/me/product-type-requests", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** This shop's own product-type requests. Answers `{ requests, nextCursor }`. */
export async function listProductTypeRequests(): Promise<unknown> {
  return request<unknown>("/me/product-type-requests");
}

/*
  Product templates (gridgo-supplier#268, gridgo-api `docs/PRODUCT_TEMPLATES_API.md`).
  Read only through `lib/productTemplates.ts` and `lib/productTemplatesApi.ts`.
*/

/** GRIDGO's templates, the ready-time chips and `checkYourProducts`. */
export async function listProductTemplates(query: { q?: string; group?: string } = {}): Promise<unknown> {
  const params = new URLSearchParams();
  if (query.q?.trim()) params.set("q", query.q.trim().slice(0, 120));
  if (query.group) params.set("group", query.group);
  const search = params.toString();
  return request<unknown>(`/me/product-templates${search ? `?${search}` : ""}`);
}

/**
 * The new Add products flow's categories and services (gridgo-api
 * `docs/PRODUCT_TEMPLATES_API.md` → "Add products catalogue"). Read only
 * through `lib/addProductsApi.ts`.
 */
export async function getAddProducts(): Promise<unknown> {
  return request<unknown>("/me/add-products");
}

/**
 * "Save and go live" for the whole Add products visit (gridgo-api
 * `docs/PRODUCT_TEMPLATES_API.md` → "Save every service"): one transaction,
 * all or nothing. Built and read only through `lib/addProductsSave.ts`.
 */
export async function saveAddProducts(body: Record<string, unknown>, idempotencyKey: string): Promise<unknown> {
  // One key per attempt, the same on a retry of it (review C1); GRIDGO ignores it until its side lands.
  return request<unknown>("/me/add-products/save", {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(body),
  });
}

/** The client's view and a dated ready-by example for a table not saved yet. Saves nothing. */
export async function previewTemplateProduct(body: Record<string, unknown>): Promise<unknown> {
  return request<unknown>("/me/template-products/preview", { method: "POST", body: JSON.stringify(body) });
}

/** Add a template product. Answers `201 { item }`. */
export async function createTemplateProduct(body: Record<string, unknown>): Promise<unknown> {
  return request<unknown>("/me/template-products", { method: "POST", body: JSON.stringify(body) });
}

/** One template product with its full price table. Answers `{ item, prices }`. */
export async function getTemplateProduct(itemId: string): Promise<unknown> {
  return request<unknown>(`/me/template-products/${encodeURIComponent(itemId)}`);
}

/** Replace the whole price table, ready time and More options. Also confirms GRIDGO-prepared prices. */
export async function updateTemplateProduct(
  itemId: string,
  version: number | null,
  body: Record<string, unknown>,
): Promise<unknown> {
  return request<unknown>(`/me/template-products/${encodeURIComponent(itemId)}`, {
    method: "PUT",
    ...versioned(version, body),
  });
}

/** GRIDGO's ready-by example for a saved product under another chip. Saves nothing. */
export async function templateReadyPreview(itemId: string, readyTime: string): Promise<unknown> {
  return request<unknown>(`/me/template-products/${encodeURIComponent(itemId)}/ready-preview`, {
    method: "POST",
    body: JSON.stringify({ readyTime }),
  });
}

/** Confirm prices the GRIDGO team prepared, unchanged. Answers `{ item }`. */
export async function confirmTemplateProduct(itemId: string, version: number | null): Promise<unknown> {
  return request<unknown>(`/me/template-products/${encodeURIComponent(itemId)}/confirm`, {
    method: "POST",
    ...versioned(version, {}),
  });
}

/** Ask GRIDGO for a template, or to set products up from a price list. Answers `201 { request }`. */
export async function createProductSetupRequest(body: {
  kind: "template" | "setup";
  requestedName?: string;
  message?: string;
  fileIds?: string[];
}): Promise<unknown> {
  return request<unknown>("/me/product-setup-requests", { method: "POST", body: JSON.stringify(body) });
}

/** This shop's template and setup requests. Answers `{ requests }`. */
export async function listProductSetupRequests(): Promise<unknown> {
  return request<unknown>("/me/product-setup-requests");
}

/* --------------------------------------------------------------------------
   What a client does before it sends work

   `docs/SUPPLIER_CATALOG_API.md` carries these now: a collection under the
   item, its member route, a reorder route, and the **item's** version on every
   write. A listing holds at most eight.

   They are still the newest thing on GRIDGO, so `lib/listingsApi.ts` — the only
   caller — keeps treating a missing route as a fact to state rather than an
   error to swallow. A deployment that has not caught up says so; it does not
   turn red.
   -------------------------------------------------------------------------- */

export async function listPrepSteps(itemId: string): Promise<unknown> {
  return request<unknown>(`/me/catalog-items/${encodeURIComponent(itemId)}/prep-steps`);
}

export async function createPrepStep(
  itemId: string,
  version: number | null,
  body: Record<string, unknown>,
): Promise<unknown> {
  return request<unknown>(`/me/catalog-items/${encodeURIComponent(itemId)}/prep-steps`, {
    method: "POST",
    ...versioned(version, body),
  });
}

export async function deletePrepStep(
  itemId: string,
  stepId: string,
  version: number | null,
): Promise<unknown> {
  return request<unknown>(
    versionedPath(
      `/me/catalog-items/${encodeURIComponent(itemId)}/prep-steps/${encodeURIComponent(stepId)}`,
      version,
    ),
    { method: "DELETE" },
  );
}

/**
 * Put the prep steps in the order a client should read them.
 *
 * The whole current set goes with it, exactly as the photo reorder does, and a
 * set that no longer matches is refused as stale rather than half-applied. This
 * is also why a step never moves by patching one position: two steps swapping
 * would collide on the position they are passing through.
 */
export async function reorderPrepSteps(
  itemId: string,
  version: number | null,
  stepIds: string[],
): Promise<unknown> {
  return request<unknown>(
    `/me/catalog-items/${encodeURIComponent(itemId)}/prep-steps/reorder`,
    { method: "POST", ...versioned(version, { stepIds }) },
  );
}

/* --------------------------------------------------------------------------
   Provisional — the shop's own details

   The record behind the identity card on Account: the name clients and riders
   see, the person GRIDGO talks to, and the number the rider calls. GRIDGO is
   adding `/me/supplier-profile` in parallel with this app, so a 404 is a fact
   to state rather than an error to swallow — `lib/shopProfile.ts` is the only
   caller and owns that decision.

   The write carries the version it was read at, as both `expectedVersion` in
   the body and `If-Match` in the header, or GRIDGO answers
   `400 expected_version_required`. It is sent inline here rather than through
   the board's own helper so this pair stays readable on its own.

   Email is deliberately absent from the patch type. It belongs to the GRIDGO
   sign-in, and the platform refuses it — so this app never offers it.
   -------------------------------------------------------------------------- */

export type SupplierProfile = {
  userId: string;
  shopName: string;
  contactName: string;
  /** Canonical `+639XXXXXXXXX`, or null when the shop has never given one. */
  phone: string | null;
  /** Owned by the GRIDGO sign-in. Read-only everywhere in this app. */
  email: string;
  shop: ShopLocation | null;
  pickupAvailable: boolean;
  /** Round-tripped on every write. A stale one is a 409, not a silent write. */
  version: number;
  updatedAt: string;
  /**
   * The shop's own pictures, as the platform projects them. Nothing in this
   * app reads them yet, so the shape stays unread rather than guessed.
   */
  media: unknown;
};

/**
 * What this app may change on the shop's own record.
 *
 * `email` is not here on purpose — see the note above.
 */
export type SupplierProfilePatch = {
  shopName?: string;
  contactName?: string;
  phone?: string;
  /** The shop's own pin. GRIDGO measures delivery distance from this point. */
  shop?: ShopLocation;
};

/** Provisional. The signed-in shop's own details (the API scopes this by bearer). */
export async function getSupplierProfile(): Promise<SupplierProfile> {
  const result = await request<{ profile: SupplierProfile }>("/me/supplier-profile");
  return result.profile;
}

/**
 * Provisional. Change the shop's own details.
 *
 * `version` is the one the profile was read at. GRIDGO compares it and refuses
 * a write built on details that have since moved, so the caller has to offer
 * the latest rather than overwrite what it cannot see.
 */
export async function updateSupplierProfile(
  version: number,
  patch: SupplierProfilePatch,
): Promise<SupplierProfile> {
  const result = await request<{ profile: SupplierProfile }>("/me/supplier-profile", {
    method: "PATCH",
    headers: { "If-Match": String(version) },
    body: JSON.stringify({ ...patch, expectedVersion: version }),
  });
  return result.profile;
}

/* --------------------------------------------------------------------------
   The shop's hours (gridgo-api `docs/SHOP_HOURS_API.md`)

   Weekly hours, closure dates, closing for a while and today's extension.
   Read only through `normalizeShopHours` in `lib/shopHours.ts`, which also
   builds every patch. The write carries the same shared version as
   `/me/supplier-profile`; a stale one is `409 supplier_profile_stale`.
   -------------------------------------------------------------------------- */

export async function getShopHours(): Promise<unknown> {
  return request<unknown>("/me/shop-hours");
}

export async function updateShopHours(
  version: number,
  patch: Record<string, unknown>,
): Promise<unknown> {
  return request<unknown>("/me/shop-hours", {
    method: "PATCH",
    body: JSON.stringify({ ...patch, expectedVersion: version }),
  });
}

/**
 * The shop's status for My shop and the status sheet (gridgo-api
 * `docs/EXPRESS_API.md#my-shop-status-and-night-documents`). Read through
 * `normalizeShopStatus` in `lib/shopStatus.ts`. Staff may read; only the Owner
 * may write.
 */
export async function getShopStatus(): Promise<unknown> {
  return request<unknown>("/me/shop-status");
}

export async function updateShopStatus(
  version: number,
  patch: Record<string, unknown>,
): Promise<unknown> {
  return request<unknown>("/me/shop-status", {
    method: "PATCH",
    body: JSON.stringify({ ...patch, expectedVersion: version }),
  });
}

/**
 * Clients near the shop waiting to print while it is closed (gridgo-api
 * `docs/EXPRESS_API.md#clients-waiting`, api#583 S5). Answers 404 when
 * `clientsWaiting` is off or on an older server. Read through
 * `normalizeClientsWaiting` in `lib/clientsWaiting.ts`.
 */
export async function getClientsWaiting(): Promise<unknown> {
  return request<unknown>("/me/clients-waiting");
}

/* --------------------------------------------------------------------------
 * Reviews: what clients said about each finished job, read back.
 * ------------------------------------------------------------------------ */

/** Star averages over a set of reviews. Null until there is one. */
export type ReviewStats = {
  count: number;
  quality: number | null;
  speed: number | null;
  value: number | null;
  /** The plain mean of the three. What the shop is ranked by. */
  overall: number | null;
};

export type CategoryStanding = ReviewStats & {
  categoryCode: string;
  categoryName: string;
  /** Null when no review in this category has been left yet. */
  position: number | null;
  /** How many shops are ranked in this category. */
  of: number;
};

/** One rated job. Never carries who left it. */
export type ShopReview = {
  id: string;
  orderId: string;
  createdAt: string;
  qualityStars: number;
  speedStars: number;
  valueStars: number;
  comment: string | null;
  categoryCode: string | null;
  categoryName: string | null;
  subcategoryCode: string | null;
  subcategoryName: string | null;
  itemName: string | null;
};

export type MyReviews = {
  summary: ReviewStats & {
    /** Whether the shop hit the date its own board promised, across finished jobs. */
    onTime: { count: number; rate: number } | null;
    /** Reviews still needed before matching scores the shop on stars rather than its listing. */
    reviewsUntilMatching: number;
  };
  ranking: {
    position: number | null;
    of: number;
    byCategory: CategoryStanding[];
  };
  reviews: ShopReview[];
};

/** The shop's own reviews and standing. The API scopes this by bearer. */
export async function getMyReviews(): Promise<MyReviews> {
  return request<MyReviews>("/me/reviews");
}

/* --------------------------------------------------------------------------
   Where the shop gets paid

   The contract is "Supplier payout account" in `docs/OPERATIONAL_MODEL_V2_API.md`
   in gridgo-api. Operations releases a payout by scanning the shop's own
   receiving QR, so this record is that picture plus the words a person needs
   to check they are paying the right shop.
   -------------------------------------------------------------------------- */

export type PayoutProvider = "gcash" | "maya" | "bank" | "other";

export type PayoutAccount = {
  supplierId: string;
  provider: PayoutProvider;
  /** The name the wallet or bank shows back after a scan. */
  accountName: string;
  /** Canonical `+639XXXXXXXXX` for a wallet; free text for a bank. Null when never given. */
  accountNumber: string | null;
  /** The bank or wallet, when `provider` is `bank` or `other`. */
  institution: string | null;
  /** The bound plate, or null until one is saved. Bytes come from `getDownloadUrl`. */
  qr: {
    fileId: string;
    originalFilename: string | null;
    detectedContentType: string | null;
    size: number | null;
    readyAt: string | null;
  } | null;
  /** Round-tripped on every write. A stale one is a 409, not a silent write. */
  version: number;
  updatedAt: string;
  /** Whose QR it is. Absent on an older GRIDGO and on accounts saved before it was asked. */
  holder?: PayoutHolder | null;
  /** The payout consent the Owner ticked, with GRIDGO's exact wording. */
  consent?: { accepted: boolean; wording: string; at?: string | null } | null;
  /** Held payouts after a destination change: read through `payoutPausedUntil`. */
  payoutStatus?: unknown;
};

export type PayoutHolder = "mine" | "family" | "business" | "friend" | "staff";

/**
 * What one save may change. `qrFileId` binds a stored `supplier_payout_qr`
 * upload; `null` removes the picture and keeps the words.
 */
export type PayoutAccountPatch = {
  provider?: PayoutProvider;
  accountName?: string;
  accountNumber?: string;
  institution?: string;
  qrFileId?: string | null;
  /** Sent only by guided sign-up and screens that show the consent. */
  holder?: PayoutHolder;
  consent?: { accepted: true; wording: string };
};

export async function getPayoutAccount(): Promise<PayoutAccount | null> {
  const result = await request<{ payoutAccount: PayoutAccount | null }>("/me/payout-account");
  return result.payoutAccount;
}

/**
 * Create or change where the shop gets paid.
 *
 * `version` is the one the account was read at, or null when the shop has no
 * account yet and this save creates it. GRIDGO refuses a write built on an
 * account that has since moved, so the caller offers the latest rather than
 * overwriting what it cannot see.
 */
export async function updatePayoutAccount(
  version: number | null,
  patch: PayoutAccountPatch,
): Promise<PayoutAccount> {
  const result = await request<{ payoutAccount: PayoutAccount }>("/me/payout-account", {
    method: "PATCH",
    ...versioned(version, patch),
  });
  return result.payoutAccount;
}

/** Remove the account and its plate. Nothing is left for Operations to scan. */
export async function removePayoutAccount(version: number): Promise<void> {
  await request<{ payoutAccount: null }>("/me/payout-account", {
    method: "DELETE",
    headers: { "If-Match": String(version) },
  });
}

/** Lives in `lib/money.ts` so pure modules can format without loading this client. */
export { formatPhp } from "@/lib/money";

export type SupportChatPartyRole = "client" | "supplier" | "rider";
export type SupportChatSenderRole = SupportChatPartyRole | "ops_admin" | "super_admin";

export type SupportChatThread = {
  id: string;
  partyUserId: string;
  partyRole: SupportChatPartyRole;
  partyName?: string | null;
  partyEmail?: string | null;
  lastMessageAt?: string | null;
  lastMessagePreview?: string | null;
  lastMessageSenderRole?: SupportChatSenderRole | null;
  unreadCount: number;
  createdAt: string;
  updatedAt: string;
};

export type SupportChatAttachment = {
  fileId: string;
  contentType?: string | null;
  originalFilename?: string | null;
};

export type SupportChatMessage = {
  id: string;
  threadId: string;
  senderUserId: string;
  senderRole: SupportChatSenderRole;
  senderName?: string | null;
  senderImageUrl?: string | null;
  body: string;
  attachments?: SupportChatAttachment[];
  createdAt: string;
  mine: boolean;
};

export async function getSupportChatMe(): Promise<{
  threads?: SupportChatThread[];
  thread: SupportChatThread | null;
  messages: SupportChatMessage[];
  unreadCount?: number;
}> {
  return request("/support-chat/me");
}

/**
 * The rider's last position on the way to this shop, and the shop's own
 * pick-up point. GRIDGO stops sharing it at pick-up. Read through
 * `lib/riderApproach.ts`.
 */
export async function getRiderApproach(orderId: string): Promise<RiderApproach> {
  return parseRiderApproach(await request<unknown>(`/dispatch/${encodeURIComponent(orderId)}/location`));
}

/** This job's conversation with its rider (`lib/pickupChat.ts`). Opening it marks it read. */
export async function getPickupChat(
  orderId: string,
): Promise<{ chat: PickupChatSummary | null; messages: PickupChatMessage[] }> {
  const result = await request<{ chat?: unknown; messages?: PickupChatMessage[] }>(
    `/orders/${encodeURIComponent(orderId)}/pickup-chat`,
  );
  return { chat: pickupChatOf({ pickupChat: result.chat }), messages: Array.isArray(result.messages) ? result.messages : [] };
}

/** `attachmentFileIds` are `pickup_chat_image` uploads; a photo may be the whole message. */
export async function sendPickupMessage(
  orderId: string,
  body: string,
  options?: { attachmentFileIds?: string[] },
): Promise<{ chat: PickupChatSummary | null; message: PickupChatMessage }> {
  const result = await request<{ chat?: unknown; message: PickupChatMessage }>(
    `/orders/${encodeURIComponent(orderId)}/pickup-chat/messages`,
    {
      method: "POST",
      body: JSON.stringify({
        body,
        ...(options?.attachmentFileIds?.length ? { attachmentFileIds: options.attachmentFileIds } : {}),
      }),
    },
  );
  return { chat: pickupChatOf({ pickupChat: result.chat }), message: result.message };
}

/**
 * One page of this job's conversation with the client (`lib/clientChat.ts`),
 * oldest first. `after` is the last message already held; reading marks the
 * returned page read on GRIDGO's side.
 */
export async function getClientChat(
  orderId: string,
  after?: string | null,
): Promise<{ chat: ClientChatThread | null; messages: ClientChatMessage[]; nextAfter: string | null }> {
  const query = new URLSearchParams({ limit: "100" });
  if (after) query.set("after", after);
  const result = await request<{ chat?: unknown; messages?: unknown; nextAfter?: unknown }>(
    `/orders/${encodeURIComponent(orderId)}/client-shop-chat?${query.toString()}`,
  );
  return {
    chat: parseClientChatThread(result.chat),
    messages: Array.isArray(result.messages)
      ? result.messages.map(parseClientChatMessage).filter((row): row is ClientChatMessage => row !== null)
      : [],
    nextAfter: typeof result.nextAfter === "string" && result.nextAfter ? result.nextAfter : null,
  };
}

/** `attachmentFileIds` are `client_shop_chat_attachment` uploads; one may be the whole message. */
export async function sendClientChatMessage(
  orderId: string,
  body: string,
  attachmentFileIds: string[] = [],
): Promise<{ chat: ClientChatThread | null; message: ClientChatMessage | null }> {
  const result = await request<{ chat?: unknown; message?: unknown }>(
    `/orders/${encodeURIComponent(orderId)}/client-shop-chat/messages`,
    { method: "POST", body: JSON.stringify({ body, attachmentFileIds }) },
  );
  return { chat: parseClientChatThread(result.chat), message: parseClientChatMessage(result.message) };
}

/** One of GRIDGO's one-tap replies (`chat.quickReplies`), sent as an ordinary message. */
export async function sendClientChatQuickReply(
  orderId: string,
  code: string,
): Promise<{ chat: ClientChatThread | null; message: ClientChatMessage | null }> {
  const result = await request<{ chat?: unknown; message?: unknown }>(
    `/orders/${encodeURIComponent(orderId)}/client-shop-chat/messages`,
    { method: "POST", body: JSON.stringify({ quickMessage: { code } }) },
  );
  return { chat: parseClientChatThread(result.chat), message: parseClientChatMessage(result.message) };
}

/**
 * "Joan is typing…" for everyone else in an Express chat. `true` holds it for
 * eight seconds, so a writer renews it; `false` takes it down at once.
 */
export async function setClientChatTyping(orderId: string, typing: boolean): Promise<void> {
  await request<{ ok?: boolean }>(`/orders/${encodeURIComponent(orderId)}/client-shop-chat/typing`, {
    method: "POST",
    body: JSON.stringify({ typing }),
  });
}

/** The shop's shared Express inbox (`lib/shopInbox.ts`). Reading it marks nothing read. */
export async function getShopChats(filter: ShopInboxFilter = "all", offset = 0): Promise<ShopInbox> {
  const query = new URLSearchParams({ filter, limit: "100" });
  if (offset) query.set("offset", String(offset));
  return parseShopInbox(await request<unknown>(`/me/shop-chats?${query.toString()}`));
}

/**
 * Replace the extras agreed in chat on a new Express job (`lib/expressExtras.ts`).
 * `expectedVersion` is the version last read; an empty list removes them all.
 */
export async function setExpressExtras(
  orderId: string,
  expectedVersion: number,
  items: ShopExtraInput[],
): Promise<ShopExtras | null> {
  const result = await request<{ shopExtras?: unknown }>(`/orders/${encodeURIComponent(orderId)}/express/extras`, {
    method: "PATCH",
    body: JSON.stringify({ expectedVersion, items }),
  });
  return shopExtrasOf({ expressOrder: { shopExtras: result.shopExtras } });
}

/** One report per message per shop; sending it again keeps the first reason. */
export async function reportClientChatMessage(orderId: string, messageId: string, reason: ReportReason): Promise<void> {
  await request<{ ok?: boolean }>(
    `/orders/${encodeURIComponent(orderId)}/client-shop-chat/messages/${encodeURIComponent(messageId)}/reports`,
    { method: "POST", body: JSON.stringify({ reason }) },
  );
}

/** The client's approval records for this job (`lib/approvalProof.ts`). */
export async function getApprovalProof(orderId: string): Promise<ApprovalProofRecord[]> {
  const result = await request<{ approvalProofs?: unknown }>(`/orders/${encodeURIComponent(orderId)}/approval-proof`);
  return parseApprovalProofs(result.approvalProofs);
}

/* --------------------------------------------------------------------------
   Internet calls with the rider (`lib/orderCall.ts`, gridgo-api
   `docs/CALLS_API.md`). Read through `parseCall`, so a projection that drifts
   reaches no screen.
   -------------------------------------------------------------------------- */

function callsPath(orderId: string, callId?: string, action?: string): string {
  return `/orders/${encodeURIComponent(orderId)}/calls${callId ? `/${encodeURIComponent(callId)}` : ""}${action ? `/${action}` : ""}`;
}

function callOf(raw: { call?: unknown } | null | undefined): OrderCall {
  const call = parseCall(raw?.call);
  if (!call) throw new Error("GRIDGO sent a call this app cannot read.");
  return call;
}

/** Start ringing the rider. `409 call_already_active` means one is live; list to find it. */
export async function startCall(orderId: string, pair: string): Promise<OrderCall> {
  return callOf(await request<{ call?: unknown }>(callsPath(orderId), { method: "POST", body: JSON.stringify({ pair }) }));
}

/** This shop's calls on the job, active first then newest. */
export async function listCalls(orderId: string): Promise<OrderCall[]> {
  const result = await request<{ calls?: unknown }>(callsPath(orderId));
  return parseCalls(result?.calls);
}

export async function getCall(orderId: string, callId: string): Promise<OrderCall> {
  return callOf(await request<{ call?: unknown }>(callsPath(orderId, callId)));
}

export type CallAction = "accept" | "decline" | "cancel" | "end" | "heartbeat";

export async function callAction(orderId: string, callId: string, action: CallAction): Promise<OrderCall> {
  return callOf(await request<{ call?: unknown }>(callsPath(orderId, callId, action), { method: "POST", body: "{}" }));
}

export type CallSignalBody =
  | { clientId: string; kind: "offer" | "answer"; sdp: string }
  | { clientId: string; kind: "ice"; candidate: string; sdpMid: string | null; sdpMLineIndex: number | null };

export type CallSignal = CallSignalBody & { id: number };

export async function sendCallSignal(orderId: string, callId: string, signal: CallSignalBody): Promise<void> {
  await request(callsPath(orderId, callId, "signals"), { method: "POST", body: JSON.stringify(signal) });
}

/** The rider's signals after `after`, plus the call's state, in one read. */
export async function getCallSignals(
  orderId: string,
  callId: string,
  after: number,
): Promise<{ signals: CallSignal[]; cursor: number; call: OrderCall | null }> {
  const result = await request<{ signals?: unknown; cursor?: unknown; call?: unknown }>(
    `${callsPath(orderId, callId, "signals")}?after=${after}`,
  );
  const signals = Array.isArray(result?.signals)
    ? (result.signals as CallSignal[]).filter((s) => s && typeof s.id === "number" && typeof s.kind === "string")
    : [];
  const cursor = typeof result?.cursor === "number" ? result.cursor : after;
  return { signals, cursor, call: parseCall(result?.call) };
}

export type IceServer = { urls: string[] | string; username?: string; credential?: string };

/** Fresh STUN/TURN for one call. Never reused for another call. */
export async function getCallIceServers(orderId: string, callId: string): Promise<IceServer[]> {
  const result = await request<{ iceServers?: unknown }>(callsPath(orderId, callId, "ice"));
  if (!Array.isArray(result?.iceServers)) return [];
  return (result.iceServers as IceServer[])
    .filter((server) => server && (typeof server.urls === "string" || Array.isArray(server.urls)))
    .map(({ urls, username, credential }) => ({
      urls,
      ...(typeof username === "string" ? { username } : {}),
      ...(typeof credential === "string" ? { credential } : {}),
    }));
}

export async function getSupportChatThread(
  threadId: string,
  filters?: { q?: string; media?: boolean },
): Promise<{
  thread: SupportChatThread;
  messages: SupportChatMessage[];
}> {
  const params = new URLSearchParams();
  if (filters?.q?.trim()) params.set("q", filters.q.trim());
  if (filters?.media) params.set("media", "1");
  const query = params.toString();
  return request(
    `/support-chat/threads/${encodeURIComponent(threadId)}${query ? `?${query}` : ""}`,
  );
}

export async function openSupportChatThread(): Promise<{ thread: SupportChatThread }> {
  return request("/support-chat/me/threads", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

/**
 * `newThread` starts a conversation of its own (or reuses the shop's empty
 * one) instead of adding to the latest — how a problem report arrives as its
 * own thread. Ignored when `threadId` names one.
 */
export async function sendSupportChatMessage(
  body: string,
  threadId?: string,
  options: { newThread?: boolean; attachmentFileIds?: string[] } = {},
): Promise<{
  thread: SupportChatThread;
  message: SupportChatMessage;
}> {
  return request("/support-chat/me/messages", {
    method: "POST",
    body: JSON.stringify({
      body,
      ...(threadId ? { threadId } : options.newThread ? { newThread: true } : {}),
      ...(options.attachmentFileIds?.length
        ? { attachmentFileIds: options.attachmentFileIds }
        : {}),
    }),
  });
}

export async function deleteSupportChatThread(threadId: string): Promise<void> {
  await request(`/support-chat/threads/${encodeURIComponent(threadId)}`, {
    method: "DELETE",
  });
}

export async function markSupportChatRead(threadId?: string): Promise<{
  thread: SupportChatThread | null;
  unreadCount?: number;
}> {
  if (threadId) {
    return request(`/support-chat/threads/${encodeURIComponent(threadId)}/read`, {
      method: "PATCH",
      body: JSON.stringify({}),
    });
  }
  return request("/support-chat/me/read", { method: "PATCH", body: JSON.stringify({}) });
}

// ---------------------------------------------------------------------------
// Legal documents, consent and privacy requests
//
// `docs/LEGAL_API.md` in gridgo-api is the contract. The library is public:
// apply reads it before an account exists. Every acceptance carries the exact
// version IDs read here, never a hard-coded "version 1".
// ---------------------------------------------------------------------------

/** The consent protocol this build speaks. Any other value is refused. */
export const LEGAL_CONSENT_VERSION = 1;

export type LegalAudience = "all" | "client" | "supplier" | "rider" | "staff";

export type LegalVersion = {
  /** Opaque version ID — what an acceptance names. */
  id: string;
  /** The stable slot, e.g. `supplier-agreement`. */
  documentId: string;
  version: number;
  title: string;
  audience: LegalAudience | string;
  /** Plain text. Never rendered as HTML. */
  text: string;
  pdfFileId?: string | null;
  pdfUrl?: string | null;
  effectiveAt: string;
  publishedAt?: string | null;
  placeholder: boolean;
  material: boolean;
  /** Only ever true on a real Supplier Agreement: it allows late-production deductions. */
  penalties?: boolean;
  changeSummary?: string | null;
  status: "placeholder" | "live" | string;
};

export type LegalPending = {
  blocking: boolean;
  pending: LegalVersion[];
  notices: LegalVersion[];
};

/** Who is agreeing from where: caller-reported, never a hardware identity. */
export type LegalAcceptanceContext = { app: string; device: string };

export type EnrollmentConsentBody = LegalAcceptanceContext & {
  accepted: true;
  versionIds: string[];
  method: "checkbox";
  junior: boolean;
  guardian?: boolean;
  marketing: boolean;
};

export async function listLegalDocuments(
  audience: LegalAudience = "supplier",
): Promise<LegalVersion[]> {
  const result = await request<{ documents: LegalVersion[] }>(
    `/legal/documents?audience=${encodeURIComponent(audience)}`,
  );
  return result.documents ?? [];
}

export async function getLegalVersion(versionId: string): Promise<LegalVersion> {
  const result = await request<{ document: LegalVersion }>(
    `/legal/versions/${encodeURIComponent(versionId)}`,
  );
  return result.document;
}

export function getLegalVersionPdf(
  versionId: string,
): Promise<{ url: string; expiresAt: string; expiresInSeconds: number }> {
  return request(`/legal/versions/${encodeURIComponent(versionId)}/pdf`);
}

export function getLegalPending(): Promise<LegalPending> {
  return request<LegalPending>("/me/legal/pending");
}

export function acceptLegalVersions(
  versionIds: string[],
  context: LegalAcceptanceContext,
): Promise<LegalPending & { recorded: number }> {
  return request("/me/legal/accept", {
    method: "POST",
    body: JSON.stringify({
      accepted: true,
      versionIds,
      method: "blocking_screen",
      ...context,
    }),
  });
}

export type PrivacyRequestKind = "access" | "correction" | "deletion";

export type PrivacyRequest = {
  id: string;
  kind: PrivacyRequestKind | string;
  status: "pending" | "in_progress" | "completed" | "rejected" | string;
  details?: string | null;
  resolution?: string | null;
  requestedAt: string;
  dueAt: string;
  updatedAt?: string | null;
};

export async function createPrivacyRequest(
  kind: PrivacyRequestKind,
  details?: string,
): Promise<PrivacyRequest> {
  const trimmed = details?.trim();
  const result = await request<{ request: PrivacyRequest }>("/me/privacy-requests", {
    method: "POST",
    body: JSON.stringify({ kind, confirmed: true, ...(trimmed ? { details: trimmed } : {}) }),
  });
  return result.request;
}

export async function listPrivacyRequests(): Promise<PrivacyRequest[]> {
  const result = await request<{ requests: PrivacyRequest[] }>("/me/privacy-requests");
  return result.requests ?? [];
}

/**
 * The account deletion request Sign in with Apple's disconnect hangs off
 * (gridgo-api `docs/APPLE_REVOCATION_API.md`). The privacy request above is
 * still what this app files and shows; this one is filed beside it only for an
 * Apple-linked iPhone, because the revocation route refuses without it.
 * Idempotent: a repeat answers the same `202`.
 */
export async function fileAccountDeletionRequest(): Promise<void> {
  await request("/me/account-deletion-request", {
    method: "POST",
    body: JSON.stringify({ confirmed: true }),
  });
}

export type AppleRevocation = {
  clientId: string;
  status: "revoked" | "retry_required" | string;
  attemptedAt?: string | null;
  revokedAt: string | null;
  error: string | null;
};

/** The pending deletion request, with the latest Apple attempt per app. */
export type AccountDeletionRequest = {
  id: string;
  status: string;
  /** Latest attempt per bundle. Empty means unknown, not "not needed". */
  appleRevocations: AppleRevocation[];
};

/** `GET /me/account-deletion-request`: `null` when none is pending. */
export async function getAccountDeletionRequest(): Promise<AccountDeletionRequest | null> {
  const result = await request<{ request?: AccountDeletionRequest | null }>(
    "/me/account-deletion-request",
  );
  const found = result.request;
  if (!found) return null;
  return { ...found, appleRevocations: found.appleRevocations ?? [] };
}

/**
 * Hand GRIDGO a fresh Apple authorization code to revoke. The code is single
 * use and never stored or logged here; sending the same code again replays the
 * recorded result instead of spending it twice.
 */
export async function revokeAppleAuthorization(
  clientId: string,
  authorizationCode: string,
): Promise<{ requestId: string | null; appleRevocation: AppleRevocation | null }> {
  const result = await request<{ requestId?: string; appleRevocation?: AppleRevocation }>(
    "/me/account-deletion-request/apple-revocation",
    {
      method: "POST",
      body: JSON.stringify({ confirmed: true, clientId, authorizationCode }),
    },
  );
  return { requestId: result.requestId ?? null, appleRevocation: result.appleRevocation ?? null };
}

// ---------------------------------------------------------------------------
// Google Play closed-test opt-in. Contract: gridgo-api `docs/PLAY_OPTIN_API.md`.
// Telemetry and a Gmail confirmation only: it never touches a job, a price, a
// payout or the shop's hours. `lib/playOptIn.ts` owns what the shop sees.
// ---------------------------------------------------------------------------

export type PlayOptInStep = "confirm_gmail" | "join_group" | "open_optin" | "install_from_play" | "opted_in";
export type PlayOptInPlatform = "android" | "ios" | "web";
export type PlayOptInChannel = "play" | "sideload";
export type PlayOptInEvent = "shown" | "tapped" | "dismissed" | "group_opened" | "optin_opened";

export type PlayOptInState = {
  app: string;
  show: boolean;
  step: PlayOptInStep;
  gmailSuggestion: string | null;
  /** `automatic`: GRIDGO adds the Gmail to the tester group. `link`: the shop joins it. */
  groupMode: "automatic" | "link";
  campaignEnabled: boolean;
  optInUrl: string;
  groupJoinUrl: string | null;
  target: number;
  optedIn: boolean;
  dismissCount: number;
  playStoreUrl: string;
};

/** Where and how this install runs; sent on every opt-in call. */
export type PlayOptInInstall = { platform: PlayOptInPlatform; channel: PlayOptInChannel };

/** Also GRIDGO's install report: an Android `play` read marks the account opted in. */
export async function getPlayOptIn(install: PlayOptInInstall): Promise<PlayOptInState> {
  const query = `app=supplier&platform=${install.platform}&channel=${install.channel}`;
  return request<PlayOptInState>(`/me/play-optin?${query}`);
}

/** `googleAccount` is the shop's own word that a non-Gmail address is a Google account. */
export async function confirmPlayOptInGmail(
  install: PlayOptInInstall,
  email: string,
  googleAccount: boolean,
): Promise<PlayOptInState> {
  return request<PlayOptInState>("/me/play-optin/confirm-gmail", {
    method: "POST",
    body: JSON.stringify({
      app: "supplier",
      ...install,
      email,
      ...(googleAccount ? { googleAccount: true } : {}),
    }),
  });
}

/** `dismissed` counts once per call: never retry it. */
export async function reportPlayOptInEvent(install: PlayOptInInstall, type: PlayOptInEvent): Promise<void> {
  await request<{ ok: true }>("/me/play-optin/event", {
    method: "POST",
    body: JSON.stringify({ app: "supplier", ...install, type }),
  });
}
const teamPath = "/me/team-chats";
function teamThread(id: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("Unknown team conversation");
  return teamPath + "/" + id;
}

export const teamChats = {
  async inbox(filter: TeamFilter, offset = 0, limit = 50) {
    const query = new URLSearchParams({ filter, limit: String(limit), offset: String(offset) });
    return readTeamInbox(await request<Parameters<typeof readTeamInbox>[0]>(teamPath + "?" + query));
  },
  presence: () => request<{ lastActiveAt: string }>(teamPath + "/presence", { method: "POST", body: "{}" }),
  page: (id: string, after?: string) =>
    request<TeamPage>(teamThread(id) + "?limit=100" + (after ? "&after=" + encodeURIComponent(after) : "")),
  send: (id: string, body: string) =>
    request<{ message: TeamMessage }>(teamThread(id) + "/messages", {
      method: "POST",
      body: JSON.stringify({ body: body.trim() }),
    }),
  read: (id: string, messageId: string) =>
    request<{ ok: true }>(teamThread(id) + "/read", { method: "POST", body: JSON.stringify({ messageId }) }),
};

// Owner-only design preview. The approved version is never part of a write.
const productsPath = "/me/preview-products";
function productPath(row: Product) {
  return productsPath + "/" + encodeURIComponent(row.id);
}
async function changeProduct(path: string, body: object, method = "POST") {
  const result = await request<{ item: Product }>(path, { method, body: JSON.stringify(body) });
  return result.item;
}
export const previewProducts = {
  options: () => request<ProductOptions>(productsPath + "/options"),
  pricePreview: (draft: PriceDraft, selection?: Selection) =>
    request<PricePreview>(productsPath + "/price-preview", {
      method: "POST",
      body: JSON.stringify({ draft, selection }),
    }),
  list: async () => (await request<{ items: Product[] }>(productsPath)).items,
  get: async (id: string) =>
    (await request<{ item: Product }>(productsPath + "/" + encodeURIComponent(id))).item,
  create: (draft: ProductDraft) => changeProduct(productsPath, { draft }),
  save: (row: Product, draft: ProductDraft) =>
    changeProduct(productPath(row), { expectedVersion: row.version, draft }, "PUT"),
  submit: (row: Product) => changeProduct(productPath(row) + "/submit", { expectedVersion: row.version }),
  copy: (row: Product, name: string) =>
    changeProduct(productPath(row) + "/copy", { expectedVersion: row.version, name }),
  visibility: (row: Product, paused: boolean) =>
    changeProduct(productPath(row) + "/visibility", { expectedVersion: row.version, paused }),
  remove: (row: Product) =>
    request<{ ok: true }>(productPath(row), {
      method: "DELETE",
      body: JSON.stringify({ expectedVersion: row.version }),
    }),
  preview: (draft: ProductDraft, selection: Selection) =>
    request<ProductPreview>(productsPath + "/preview", {
      method: "POST",
      body: JSON.stringify({ draft, selection }),
    }),
};
