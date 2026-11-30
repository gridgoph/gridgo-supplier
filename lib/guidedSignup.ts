import * as api from "@/lib/api";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import { isPhoneish } from "@/lib/onboardingSteps";
import { isPlaced, pinProblem, type ShopPin } from "@/lib/shopLocation";

/**
 * Guided sign-up for a document shop (gridgo-supplier#265, gridgo-api
 * `docs/SUPPLIER_SIGNUP_API.md`).
 *
 * The only place the sign-up draft, its `nextStep` and GRIDGO's wording are
 * read, and the only place a mission becomes a title, a time and a state.
 *
 * Three rules the screens are built on:
 *
 * - **GRIDGO decides what is done.** `nextStep` is the first unfinished step
 *   in GRIDGO's order, not the order the missions are drawn in, so a mission
 *   is done because the draft or the shop says so — never because a screen
 *   was visited.
 * - **GRIDGO's words, not ours.** The location and payout consent are sent
 *   back exactly as GRIDGO wrote them, the print groups are GRIDGO's list and
 *   the per-page price is GRIDGO's schedule. Nothing here hard-codes a price.
 * - **A server without the guided flow is a fact, not an error.** A 404 or
 *   405 is `not_open_yet`, and apply falls back to the older four steps.
 */

/* --------------------------------------------------------------------------
   Shapes
   -------------------------------------------------------------------------- */

export type ShopKind = "print_shop" | "home_printer";
export type RegistrantRole = "owner" | "manager";
export type Paper = "short" | "a4" | "long" | "a3";
export type Colour = "bw" | "colour";
export type Finishing = "stapling" | "binding" | "photo_paper";

/** GRIDGO's order: `eligibility → shop → location → prints → enroll`, then the shop's own. */
export type SignupNextStep =
  | "eligibility"
  | "shop"
  | "location"
  | "pickup"
  | "prints"
  | "enroll"
  | "hours"
  | "team"
  | "owner_claim"
  | "payout"
  | "listing_photos"
  | "finish"
  | "complete";

export type DocumentChoices = {
  papers: Paper[];
  colours: Colour[];
  duplex: boolean;
  a3PricesMinor?: Partial<Record<Colour, number>>;
  finishing?: Partial<Record<Finishing, number>>;
  /** The shop's own whole-peso prices per paper and tier (`lib/shopOnboarding.ts`). */
  pricesMinor?: Record<string, Partial<Record<"bw" | "light" | "full", number>>>;
};

export type SignupSteps = {
  eligibility?: { shopKind: ShopKind; registrantRole: RegistrantRole; adult: boolean };
  shop?: { shopName: string; contactName: string; phone: string; ownerPhone?: string };
  location?: {
    point: { lat: number; lng: number; label: string };
    /** A home printer's private pin (gridgo-api#412). */
    barangay?: string;
    street?: string;
    propertyType?: "house" | "boarding_house";
    landmark?: string | null;
  };
  /** A home printer's pickup point (report 2EBCAAF0). */
  pickup?: { mode: string; point?: { lat: number; lng: number } | null };
  prints?: { groups: string[]; documents?: DocumentChoices };
  /** Hours saved before the shop opens, `{schedule}`. */
  hours?: { schedule: unknown };
  /** Set by `POST /me/supplier-signup/finish`. */
  finish?: { at: string; autoApproved: boolean };
  ownerClaim?: { status: string };
};

export type GuidedSignup = {
  version: number;
  supplierId: string | null;
  steps: SignupSteps;
  nextStep: SignupNextStep;
};

/** What GRIDGO hands every sign-up read beside the draft. */
export type SignupTerms = {
  printGroups: string[];
  locationConsentWording: string;
  payoutConsentWording: string;
  documentRates: { bwMinor: number; colourMinor: number };
  /** Home printers' pickup consent and file-privacy agreement, word for word. */
  homePickupPointConsentWording: string;
  homeFilePrivacyWording: string;
  /** Area price guides near the saved pin, nearest first. Raw: read with `readAreaGuides`. */
  areaPriceGuides: unknown;
  /** The release switches. Both off in production until the release decision. */
  onboardingSettings: { autoApproveDocuments: boolean; unverifiedShopsEnabled: boolean };
};

export type PayoutStatus = {
  held: boolean;
  reason: string | null;
  ownerClaimRequired: boolean;
  pausedUntil: string | null;
};

const NEXT_STEPS: readonly SignupNextStep[] = [
  "eligibility",
  "shop",
  "location",
  "pickup",
  "prints",
  "enroll",
  "hours",
  "team",
  "owner_claim",
  "payout",
  "listing_photos",
  "finish",
  "complete",
];

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function minor(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function readSignup(value: unknown): GuidedSignup | null {
  const row = record(value);
  if (!row) return null;
  const steps = record(row.steps) ?? {};
  const next = NEXT_STEPS.includes(row.nextStep as SignupNextStep)
    ? (row.nextStep as SignupNextStep)
    : "eligibility";
  return {
    version: typeof row.version === "number" ? row.version : 0,
    supplierId: typeof row.supplierId === "string" ? row.supplierId : null,
    steps: steps as SignupSteps,
    nextStep: next,
  };
}

export function readTerms(value: unknown): SignupTerms | null {
  const row = record(value);
  if (!row) return null;
  const rates = record(row.documentRates);
  const groups = Array.isArray(row.printGroups)
    ? row.printGroups.filter((group): group is string => typeof group === "string")
    : [];
  const bwMinor = minor(rates?.bwMinor);
  const colourMinor = minor(rates?.colourMinor);
  if (!groups.length || !bwMinor || !colourMinor) return null;
  return {
    printGroups: groups,
    locationConsentWording: text(row.locationConsentWording),
    payoutConsentWording: text(row.payoutConsentWording),
    documentRates: { bwMinor, colourMinor },
    homePickupPointConsentWording: text(row.homePickupPointConsentWording),
    homeFilePrivacyWording: text(row.homeFilePrivacyWording),
    areaPriceGuides: row.areaPriceGuides ?? [],
    onboardingSettings: {
      autoApproveDocuments: record(row.onboardingSettings)?.autoApproveDocuments === true,
      unverifiedShopsEnabled: record(row.onboardingSettings)?.unverifiedShopsEnabled === true,
    },
  };
}

export function readPayoutStatus(value: unknown): PayoutStatus | null {
  const row = record(value);
  if (!row) return null;
  return {
    held: row.held === true,
    reason: typeof row.reason === "string" ? row.reason : null,
    ownerClaimRequired: row.ownerClaimRequired === true,
    pausedUntil: typeof row.pausedUntil === "string" ? row.pausedUntil : null,
  };
}

/* --------------------------------------------------------------------------
   Calls
   -------------------------------------------------------------------------- */

export type SignupRead =
  | { status: "ok"; signup: GuidedSignup; terms: SignupTerms }
  /** This GRIDGO has no guided sign-up: apply uses the older steps. */
  | { status: "not_open_yet" }
  | { status: "failed"; message: string };

function routeAbsent(error: unknown): boolean {
  return error instanceof api.ApiError && (error.status === 404 || error.status === 405);
}

function errorCode(error: unknown): string | null {
  if (!(error instanceof api.ApiError)) return null;
  const body = record(error.body);
  return typeof body?.error === "string" ? body.error : null;
}

function errorField(error: unknown): string | null {
  if (!(error instanceof api.ApiError)) return null;
  const body = record(error.body);
  return typeof body?.field === "string" ? body.field : null;
}

function readResponse(raw: unknown): SignupRead {
  const body = record(raw);
  const signup = readSignup(body?.signup);
  const terms = readTerms(body);
  if (!signup || !terms) return { status: "not_open_yet" };
  return { status: "ok", signup, terms };
}

export async function loadGuidedSignup(): Promise<SignupRead> {
  try {
    return readResponse(await api.getGuidedSignup());
  } catch (error) {
    if (routeAbsent(error)) return { status: "not_open_yet" };
    return { status: "failed", message: humanizeApiError(error, offlineMessage("load your sign-up")) };
  }
}

export type SignupStepName = "eligibility" | "shop" | "location" | "pickup" | "prints" | "hours";

export type StepSave =
  | { status: "ok"; signup: GuidedSignup; terms: SignupTerms }
  | { status: "stale" }
  /** The shop was opened since: this draft is done, carry on in the shop. */
  | { status: "enrolled" }
  | { status: "failed"; message: string; field?: string };

/** Sentences for the refusals a shop can fix, by the field GRIDGO named. */
const STEP_REFUSALS: Record<string, string> = {
  shop_mobile_verification_required: "Confirm your mobile number with the code we text you first.",
  supplier_signup_restart_required:
    "You already chose owner or manager. To change it, ask Operations to restart your sign-up.",
  supplier_signup_step_required: "Finish the earlier steps first.",
  ownerPhone: "Enter your owner's mobile number. It must be different from yours.",
  phone: "Enter a Philippine mobile number, like 0917 123 4567.",
  shopName: "Enter your shop's name.",
  contactName: "Enter your name.",
  point: "Place your shop on the map.",
  label: "Place your shop on the map.",
  consent: "Tick the location consent to continue.",
  groups: "Choose at least one thing your shop prints.",
  eligibility: "Answer all three questions to continue.",
  pricesMinor: "Set a whole-peso price for every paper and colour.",
  schedule: "Check your days and hours, then try again.",
  mode: "Choose where students pick up.",
  home_file_privacy_required: "GRIDGO could not record your file privacy promise. Try again.",
  home_pickup_point_consent_required: "GRIDGO could not record your pickup point consent. Try again.",
  invalid_home_pickup_point: "Move the pickup point onto the map and try again.",
};

export async function saveSignupStep(
  version: number,
  step: SignupStepName,
  value: Record<string, unknown>,
): Promise<StepSave> {
  try {
    const read = readResponse(await api.saveGuidedSignupStep(version, step, value));
    if (read.status !== "ok") return { status: "failed", message: "GRIDGO did not save that step. Try again." };
    return read;
  } catch (error) {
    const code = errorCode(error);
    if (code === "supplier_signup_stale") return { status: "stale" };
    if (code === "supplier_signup_enrolled") return { status: "enrolled" };
    const field = errorField(error);
    const sentence = (code && STEP_REFUSALS[code]) ?? (field && STEP_REFUSALS[field]) ?? null;
    if (sentence) return { status: "failed", message: sentence, ...(field ? { field } : {}) };
    return {
      status: "failed",
      message: humanizeApiError(error, offlineMessage("save this step")),
    };
  }
}

export type ShopSignupRead =
  | { status: "ok"; signup: GuidedSignup | null; payoutStatus: PayoutStatus | null }
  | { status: "not_open_yet" }
  | { status: "failed"; message: string };

/** `GET /me/supplier-signup`. A shop that did not use guided sign-up reads `signup: null`. */
export async function loadShopSignup(): Promise<ShopSignupRead> {
  try {
    const body = record(await api.getMySupplierSignup());
    const signup = readSignup(body?.signup);
    return {
      status: "ok",
      signup: signup && signup.supplierId ? signup : null,
      payoutStatus: readPayoutStatus(body?.payoutStatus),
    };
  } catch (error) {
    if (routeAbsent(error)) return { status: "not_open_yet" };
    return { status: "failed", message: humanizeApiError(error, offlineMessage("load your setup")) };
  }
}

export type FinishOutcome =
  | { status: "ok"; live: boolean; signup: GuidedSignup | null }
  /** GRIDGO still misses a fact: the screen says which step to go back to. */
  | { status: "incomplete" }
  | { status: "stale" }
  | { status: "failed"; message: string };

/**
 * The Owner's last step (gridgo-api `docs/SHOP_ONBOARDING_API.md`). A replay
 * at the returned version is idempotent, so a retry after a lost answer is
 * safe. `live` is GRIDGO's word: false means saved, waiting for Operations.
 */
export async function finishShopSignup(version: number): Promise<FinishOutcome> {
  try {
    const body = record(await api.finishSupplierSignup(version));
    return { status: "ok", live: body?.live === true, signup: readSignup(body?.signup) };
  } catch (error) {
    const code = errorCode(error);
    if (code === "supplier_signup_stale") return { status: "stale" };
    if (code === "supplier_signup_incomplete") return { status: "incomplete" };
    return { status: "failed", message: humanizeApiError(error, offlineMessage("finish your setup")) };
  }
}

/* --------------------------------------------------------------------------
   Step 0
   -------------------------------------------------------------------------- */

export type Eligibility = {
  shopKind: ShopKind | null;
  registrantRole: RegistrantRole | null;
  adult: boolean;
};

export const EMPTY_ELIGIBILITY: Eligibility = { shopKind: null, registrantRole: null, adult: false };

export const SHOP_KIND_OPTIONS = [
  { value: "print_shop", label: "I have a print shop", detail: "Imprentahan nga tindahan" },
  {
    value: "home_printer",
    label: "I print from home",
    detail: "Documents, mostly at night. No shop hours. · Nag-print sa balay",
  },
] as const;

/**
 * The kinds this GRIDGO takes. Home printing is offered only when GRIDGO's
 * settings carry its policy (`homePrintingOffered`), so an older API keeps
 * today's sign-up exactly.
 */
export function shopKindOptions(homeOffered: boolean) {
  return SHOP_KIND_OPTIONS.filter((option) => homeOffered || option.value !== "home_printer");
}

/** A home printer is always its own owner: there is no manager to ask about. */
export function isHomeKind(value: { shopKind: ShopKind | null } | undefined | null): boolean {
  return value?.shopKind === "home_printer";
}

export function isHomeSignup(signup: GuidedSignup | null): boolean {
  return signup?.steps.eligibility?.shopKind === "home_printer";
}

export const ROLE_OPTIONS = [
  { value: "owner", label: "I own the shop", detail: "Ako ang tag-iya" },
  { value: "manager", label: "I manage it for the owner", detail: "Ako ang nagdumala" },
] as const;

export function eligibilityProblems(value: Eligibility): Partial<Record<keyof Eligibility, string>> {
  const problems: Partial<Record<keyof Eligibility, string>> = {};
  if (!value.shopKind) problems.shopKind = "Choose where you print.";
  if (!value.registrantRole && value.shopKind !== "home_printer") problems.registrantRole = "Choose owner or manager.";
  if (!value.adult)
    problems.adult =
      value.shopKind === "home_printer"
        ? "You must be 18 or older to print on GRIDGO."
        : "You must be 18 or older to open a shop on GRIDGO.";
  return problems;
}

export function eligibilityValue(value: Eligibility): Record<string, unknown> | null {
  const role = value.shopKind === "home_printer" ? "owner" : value.registrantRole;
  if (!value.shopKind || !role || !value.adult) return null;
  return { shopKind: value.shopKind, registrantRole: role, adult: true };
}

/* --------------------------------------------------------------------------
   Your shop
   -------------------------------------------------------------------------- */

/**
 * `+639XXXXXXXXX`, the form GRIDGO stores and Clerk compares. `null` when the
 * typed number is not a Philippine mobile.
 */
export function philippineMobile(value: string): string | null {
  const digits = value.replace(/[^0-9]/g, "");
  const local = digits.startsWith("63") ? digits.slice(2) : digits.startsWith("0") ? digits.slice(1) : digits;
  return /^9\d{9}$/.test(local) ? `+63${local}` : null;
}

export type ShopFields = {
  shopName: string;
  contactName: string;
  phone: string;
  ownerPhone: string;
};

export function shopProblems(
  fields: ShopFields,
  options: { manager: boolean; phoneConfirmed: boolean; home?: boolean },
): Partial<Record<keyof ShopFields, string>> {
  const problems: Partial<Record<keyof ShopFields, string>> = {};
  if (!fields.shopName.trim())
    problems.shopName = options.home ? "Enter a name for your printing." : "Enter your shop's name.";
  if (!fields.contactName.trim()) problems.contactName = "Enter your name.";
  const mobile = philippineMobile(fields.phone);
  if (!mobile) problems.phone = "Enter a mobile number like 0917 123 4567.";
  else if (!options.phoneConfirmed) problems.phone = "Confirm this number with the code we text you.";
  if (options.manager) {
    const owner = philippineMobile(fields.ownerPhone);
    if (!owner) problems.ownerPhone = "Enter your owner's mobile number, like 0917 123 4567.";
    else if (owner === mobile) problems.ownerPhone = "Your owner's number must be different from yours.";
  }
  return problems;
}

export function shopValue(fields: ShopFields, manager: boolean): Record<string, unknown> {
  return {
    shopName: fields.shopName.trim(),
    contactName: fields.contactName.trim(),
    phone: philippineMobile(fields.phone) ?? fields.phone.trim(),
    ...(manager ? { ownerPhone: philippineMobile(fields.ownerPhone) ?? fields.ownerPhone.trim() } : {}),
  };
}

/** Kept loose on purpose: the step only needs a typo check, GRIDGO decides. */
export function looksLikeMobile(value: string): boolean {
  return isPhoneish(value) && philippineMobile(value) !== null;
}

/* --------------------------------------------------------------------------
   Pin
   -------------------------------------------------------------------------- */

export function pinStepProblem(pin: ShopPin | null, consented: boolean): string | null {
  const problem = pinProblem(pin, pin?.label ?? "");
  if (problem) return problem;
  if (!consented) return "Tick the box to let GRIDGO use your pin.";
  return null;
}

export function locationValue(pin: ShopPin, wording: string): Record<string, unknown> | null {
  if (!isPlaced(pin) || !pin.label.trim()) return null;
  return {
    point: { lat: pin.lat, lng: pin.lng, label: pin.label.trim() },
    consent: { accepted: true, wording },
  };
}

/* --------------------------------------------------------------------------
   What the shop prints
   -------------------------------------------------------------------------- */

/** Words for GRIDGO's print-group codes. An unknown code still gets a readable name. */
const GROUP_LABELS: Record<string, { label: string; detail: string }> = {
  documents: { label: "Documents", detail: "Prints, photocopies, school and office papers" },
  marketing: { label: "Marketing prints", detail: "Flyers, cards, brochures, stickers" },
  banners_signage: { label: "Banners and signs", detail: "Tarpaulins, standees, signage" },
  apparel: { label: "Shirts and apparel", detail: "Shirt printing, caps, uniforms" },
  merchandise: { label: "Merchandise", detail: "Mugs, keychains, giveaways" },
  awards: { label: "Awards", detail: "Plaques, certificates, medals" },
  construction: { label: "Plans and blueprints", detail: "Large-format plans and drawings" },
  packaging: { label: "Packaging", detail: "Boxes, labels, bags" },
};

export function groupLabel(code: string): { label: string; detail: string | null } {
  const known = GROUP_LABELS[code];
  if (known) return known;
  const words = code.replace(/_/g, " ");
  return { label: words.charAt(0).toUpperCase() + words.slice(1), detail: null };
}

/** Documents first, then GRIDGO's own order for the rest. */
export function orderedGroups(groups: string[]): string[] {
  return [...groups].sort((a, b) => (a === "documents" ? -1 : b === "documents" ? 1 : 0));
}

export const PAPERS: readonly { value: Paper; label: string }[] = [
  { value: "short", label: "Short" },
  { value: "a4", label: "A4" },
  { value: "long", label: "Long" },
  { value: "a3", label: "A3" },
];

/* --------------------------------------------------------------------------
   Progress
   -------------------------------------------------------------------------- */

/** GRIDGO has nothing left for the shop to set up. */
export function setupComplete(signup: GuidedSignup | null): boolean {
  return Boolean(signup && (signup.nextStep === "listing_photos" || signup.nextStep === "complete"));
}
