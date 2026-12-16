import { PASSWORD_RULE } from "@/lib/signup";
import { RECEIPT_SCAN_NEEDED } from "@/lib/receiptScan";
import { EXPRESS_LAYOUT_REQUIRED } from "@/lib/express";
import { EXPRESS_PLAN_PRICES_INVALID } from "@/lib/expressPlanPricing";

/** Shared with the transport without importing it back into its error helpers. */
export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, body: unknown) {
    super(
      typeof body === "object" && body && "error" in body
        ? String((body as { error: string }).error)
        : `HTTP ${status}`,
    );
    this.status = status;
    this.body = body;
  }
}

/**
 * Turn a demo-API failure into a sentence that names what happened and how to
 * fix it. No error code, state string, or snake_case identifier may reach the
 * screen — this module is the only place that reads them.
 */

/** A Clerk identity that GRIDGO will not project as a shop. */
export const supplierAccountNotFoundMessage =
  "No supplier account is connected to this sign-in. Apply as a shop, or ask Operations to check your invitation.";

/** A product needs one of the shop's service lines in its kind of work (`template_service_required`). */
export const SERVICE_LINE_MISSING_MESSAGE =
  "Add this kind of work to Services you offer first. GRIDGO only lists products under a service you have.";

export function apiErrorCode(error: unknown): string {
  if (!(error instanceof ApiError)) return "";
  const body = error.body;
  return typeof body === "object" && body && "error" in body
    ? String((body as { error: string }).error)
    : "";
}

/** Verified Clerk session, no GRIDGO user yet — open apply, do not treat as a dead token. */
export function isUnmappedIdentity(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401 && apiErrorCode(error) === "unmapped_identity";
}

/**
 * GRIDGO refused to let the job be packed because no production photo is on
 * it. The caller turns this into the photo step rather than a dead end.
 */
export function isProductionPhotoRequired(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && apiErrorCode(error) === "production_photo_required";
}

/** The job left production while a finished-product photo was on its way; reload it. */
export function isFinishedPhotoNotAllowed(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  const code = apiErrorCode(error);
  return code === "finished_product_photo_upload_not_allowed" || code === "production_finish_not_available";
}

export function isPackingPhotoRequired(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && apiErrorCode(error) === "packing_photo_required";
}

/** GRIDGO refused "Ready for dispatch" for want of the shop's receipt scan (`lib/receiptScan.ts`). */
export function isReceiptScanRequired(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && apiErrorCode(error) === "receipt_scan_required";
}

/** The shop's record moved on since it was read (shop details and shop hours share one version). */
export function isSupplierProfileStale(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && apiErrorCode(error) === "supplier_profile_stale";
}

/** The status sheet's write found the shop's record moved on (`shop_profile_stale`). */
export function isShopStatusStale(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  const code = apiErrorCode(error);
  return code === "shop_profile_stale" || code === "supplier_profile_stale";
}

/** The listing moved on since this phone read it (another device, or GRIDGO). */
export function isCatalogItemStale(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && apiErrorCode(error) === "catalog_item_stale";
}

/**
 * GRIDGO refused a listing's production time, on a save that sent one. Older
 * builds answer with `invalid_catalog_item`, naming a turnaround field or no
 * field at all; both read as `invalid_production_time`, as on the web
 * dashboard. One that names another field (the name, the price) stays that
 * field's own refusal.
 */
export function isProductionTimeRefused(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 400) return false;
  const code = apiErrorCode(error);
  if (code === "invalid_production_time") return true;
  const body = error.body as { field?: unknown } | null;
  const field = typeof body === "object" && body && typeof body.field === "string" ? body.field : "";
  return code === "invalid_catalog_item" && (!field || /^(productionTime|turnaround|minimumTurnaround)/.test(field));
}

/**
 * The date preview's documented refusals (gridgo-api `docs/SCHEDULING_API.md`,
 * "Preview before saving"), each with what the shop can do about it. Null for
 * any other failure, which keeps its ordinary sentence and a "Try again".
 */
const PREVIEW_REFUSED: Record<string, string> = {
  catalog_item_not_found: "This listing is no longer on your board, so there are no dates to show.",
  production_day_length_unavailable:
    "The dates cannot be worked out until your usual hours are the same on every open day. Give a shorter day its own hours instead.",
  shop_never_open:
    "GRIDGO could not fit this work into your open hours in the coming weeks. Check your open days and hours.",
  invalid_schedule: "GRIDGO could not read your shop hours. Set your open days and hours again, then try again.",
  invalid_production_time: "GRIDGO could not show dates for this time. Change it, then try again.",
};

export function previewRefusal(error: unknown): string | null {
  return error instanceof ApiError ? (PREVIEW_REFUSED[apiErrorCode(error)] ?? null) : null;
}

/** A listing was added, removed or changed since the shop's listings were read. */
export function isCatalogItemsStale(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && apiErrorCode(error) === "catalog_items_stale";
}

/** The job left production while a photo was on its way; reload it. */
export function isProductionPhotoUploadNotAllowed(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && apiErrorCode(error) === "production_photo_upload_not_allowed";
}

/** Codes gridgo-api answers when an agreement could not be recorded (`docs/LEGAL_API.md`). */
const LEGAL_REFUSALS = new Set([
  "legal_consent_required",
  "legal_version_changed",
  "invalid_legal_versions",
  "invalid_acceptance_metadata",
  "unsupported_legal_consent_version",
  "legal_audience_mismatch",
]);

/** GRIDGO refused the agreement itself; nothing it was sent with was committed. */
export function isLegalRefusal(error: unknown): boolean {
  return error instanceof ApiError && LEGAL_REFUSALS.has(apiErrorCode(error));
}

/** A newer version took effect while the shop was reading. */
export function isLegalVersionChanged(error: unknown): boolean {
  return error instanceof ApiError && apiErrorCode(error) === "legal_version_changed";
}

/** Mapped GRIDGO identity that is not a shop. */
export function isNonSupplierIdentity(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.status !== 403) return false;
  const code = apiErrorCode(error);
  return code === "supplier_account_not_found" || code === "membership_required";
}

/**
 * What stopped Sign in with Apple's disconnect, in the words of gridgo-api
 * `docs/APPLE_REVOCATION_API.md`'s error table. `lib/appleRevocation.ts` turns
 * each into a sentence and decides whether the same code may be sent again.
 * No answer at all (offline, timed out) is `lost`: the code may or may not
 * have been spent, so the same code goes again before Apple is asked.
 */
export type AppleRevocationRefusal =
  | "lost"
  | "busy"
  | "sign_in_unchecked"
  | "deletion_request_missing"
  | "code_expired"
  | "apple_unreachable"
  | "apple_unchecked"
  | "apple_unconfirmed"
  | "wrong_apple_id"
  | "not_linked"
  | "not_configured"
  | "app_setup"
  | "signed_out";

const APPLE_REVOCATION_REFUSALS: Record<string, AppleRevocationRefusal> = {
  apple_revocation_in_progress: "busy",
  clerk_unavailable: "sign_in_unchecked",
  account_deletion_request_required: "deletion_request_missing",
  invalid_apple_authorization_code: "code_expired",
  apple_unavailable: "apple_unreachable",
  apple_token_exchange_failed: "apple_unreachable",
  apple_identity_invalid: "apple_unchecked",
  apple_revocation_failed: "apple_unconfirmed",
  apple_identity_mismatch: "wrong_apple_id",
  apple_account_not_linked: "not_linked",
  apple_revocation_not_configured: "not_configured",
  invalid_apple_client_id: "app_setup",
  confirmation_required: "app_setup",
};

export function appleRevocationRefusal(error: unknown): AppleRevocationRefusal {
  if (!(error instanceof ApiError)) return "lost";
  const known = APPLE_REVOCATION_REFUSALS[apiErrorCode(error)];
  if (known) return known;
  if (error.status === 401) return "signed_out";
  // An answer GRIDGO's table does not name: the code may be unspent, and a
  // replay is answered from the record, so the same code is the safe retry.
  return "lost";
}

const MESSAGES: Record<string, string> = {
  // Home printers (gridgo-api docs/HOME_PRINTERS_API.md).
  home_current_location_required: "GRIDGO needs your location to put you online. Allow location and try again.",
  home_pin_change_limited: "Your home pin can move once a month. Try again after the date shown.",
  home_verified_pickup_required: "Pickup at home opens once you're Verified.",
  home_documents_only: "Home printers print Short, A4 and Long documents only.",
  home_give_back_unavailable: "This job can no longer be given back. Open it to see what is next.",
  home_printer_required: "Only home printers can give a job back.",
  invalid_home_pin: "Check your pin, barangay, street and house type.",
  home_pin_consent_required: "Tick the box about how your pin is shared to continue.",
  home_file_privacy_required: "Agree to keep client files private first.",
  home_starter_review_required: "GRIDGO is still checking your Starter steps. You can go online once you're a Starter.",
  home_starter_revoked: "GRIDGO is reviewing your Starter level. Offers start again after that.",
  home_verification_deadline: "Your time to get Verified ended. Send your papers to take new jobs again.",
  home_weekly_cap: "You reached this week's jobs. Offers come back as older jobs pass a week.",
  home_fair_play_hold: "Offers are resting for a day after late give-backs. Try again after the time shown.",
  home_away_from_pin: "You're away from your home pin. Offers start again when you're back home.",
  home_express_accept_required: "Accept this job from its Express card first.",
  transition_not_allowed:
    "This job has already moved on. Pull down to refresh and take the step the job now shows.",
  order_not_found:
    "This job is no longer on your floor. GRIDGO may have rematched it to another shop.",
  service_not_found:
    "That service line is no longer on your account. Refresh, and ask Operations if it should still be there.",
  service_withdrawn:
    "This service line was withdrawn, so its capacity cannot be changed. Ask Operations to reinstate it.",
  forbidden:
    "Your account is not allowed to do this. Ask Operations to check your shop's accreditation.",
  invalid_service: "Some required details are missing. Fill every field and try again.",
  invalid_category_code:
    "GRIDGO has changed what it publishes since this screen loaded. Pull down to refresh and pick again.",
  invalid_material_code:
    "GRIDGO no longer offers one of the materials you picked. Refresh and choose from the current list.",
  invalid_finish_code:
    "GRIDGO no longer offers one of the finishes you picked. Refresh and choose from the current list.",
  already_live:
    "Operations has already verified this one, so there is nothing to send. Refresh to see it.",
  supplier_not_approved:
    "Your shop's accreditation is still with Operations, so services cannot be verified yet. They will let you know when it clears.",
  claim_hold_active:
    "A client claim is open on this job, so it cannot be packaged yet. Operations has to clear the claim first.",
  payout_held:
    "A client report or refund request is open on this job, so GRIDGO is holding what is left of your earnings until Operations settles it.",
  refund_fulfillment_stopped:
    "The client asked for a refund, so this job is paused. Do not continue it until Operations settles the refund with you.",
  refund_settlement_payout_hold:
    "A refund settlement replaced the rest of this job's payout. Operations sends the agreed settlement instead.",

  // Express (gridgo-api docs/EXPRESS_API.md). Expiry has its own words on the Express screens.
  express_file_replacement_pending: "Do not print yet. Open the job to check the file replacement.",
  express_acceptance_not_pending: "This Express order is no longer waiting for your answer. Refresh to see where it is.",
  artwork_file_check_required: "GRIDGO is still checking the client's files. Try again in a moment.",
  payment_required: "GRIDGO is still confirming the client's payment. Try again in a moment.",
  express_not_ready: "Mark the order ready before the client collects it.",
  express_pickup_required: "This order goes out with a rider, so there is no counter code.",
  express_pickup_code_required: "Enter the client's counter code to hand this order over.",
  production_progress_unavailable: "The count can only be saved while the job is printing. Refresh to see where it is.",
  invalid_production_progress: "Check the numbers: printed so far cannot be more than the total.",

  // Letting a job go, and asking for more time.
  shop_acceptance_expired:
    "The hour to answer this job has run out, so GRIDGO is passing it to another shop. It goes on your record as not answered in time.",
  decline_not_available:
    "This job is already accepted, so it cannot be declined. To give it back, cancel it from the job.",
  shop_cancel_reason_required: "Say why, in a sentence, then try again.",
  shop_cancel_not_available:
    "This job has left your counter, so it can no longer be cancelled here. Report a problem from the job instead.",
  shop_recovery_pending:
    "GRIDGO is already finding the client another shop for this job. Nothing more is needed from you.",
  reschedule_already_requested:
    "This job already has its one deadline request. Where it stands is on the job.",
  reschedule_not_available:
    "A new deadline can only be asked for while the job is in production, before it is marked ready.",
  reschedule_dates_missing:
    "GRIDGO has no ready-by on this job to move. Ask Operations to set it first.",
  invalid_reschedule_date: "Choose a time later than both now and your current ready-by.",
  invalid_reschedule_reason: "Tell the client why the job needs more time, in under 2,000 characters.",
  special_instructions_acknowledgement_required:
    "Read the special instructions and tick that you read them, then accept.",
  change_request_already_open:
    "This job already has a change request waiting. Where it stands is on the job.",
  change_request_pending:
    "This job has a change request waiting. Ask for a new deadline once the client has answered it.",
  reschedule_request_pending:
    "This job has a deadline request waiting. Ask for a change once the client has answered it.",
  change_request_window_closed:
    "A change can only be asked for before the job is marked ready. Refresh the job to see where it stands.",
  change_request_requires_committed_order:
    "This job is not paid for yet, so a change cannot be asked for. Refresh the job and try again.",
  change_request_multi_shop_legacy:
    "This job is shared with another shop, so GRIDGO handles changes to it. Report a problem with this job.",
  change_request_limit: "This job has had as many change requests as GRIDGO keeps. Report a problem with this job.",
  change_terms_required: "Say what you will do differently.",
  invalid_change_request: "Say what you will do differently and why, in the space given.",
  invalid_change_line: "That item is no longer on this job. Refresh the job and pick it again.",
  invalid_change_amount: "Enter the extra as an amount in pesos, or leave it empty for no extra.",
  invalid_print_layouts: "GRIDGO did not recognise one of the print layouts. Refresh the listing and mark them again.",
  express_requires_print_layout: EXPRESS_LAYOUT_REQUIRED,
  invalid_express_pricing: EXPRESS_PLAN_PRICES_INVALID,
  // Colour pricing (gridgo-api docs/COLOUR_PRICING_API.md). Same words as the web dashboard.
  invalid_colour_pricing:
    "GRIDGO could not read your colour prices. Name each paper size once, like A3 or 20x30, and enter prices in pesos or leave a tier blank.",
  colour_pricing_requires_per_page: "Pricing by colour works per page only. Set the pricing unit to per page first.",
  colour_pricing_requires_print_layout:
    "Pricing by colour needs at least one print layout, so GRIDGO knows how each page sits on the paper. Mark one under Artwork.",
  invalid_colour_correction:
    "GRIDGO could not read the corrected pages. Give every page a reading from 0 to 100% and a price in pesos, then send it again.",
  colour_correction_refund_required:
    "These prices come to less than the client paid. A lower price is a refund: contact the GRIDGO Team, who refund the client through Operations.",
  change_request_idempotency_conflict: "This request was already sent with different details. Go back to the job and check it.",
  change_deadline_operations_required:
    "A late-production deduction already applies to this job, so GRIDGO handles changes to it. Report a problem with this job.",
  reschedule_fulfillment_stopped:
    "The client declined your new deadline, so this job is paused while GRIDGO sorts out the next step.",
  reschedule_operations_required:
    "Operations is deciding the next step on this job. Wait for them to contact you.",

  // Shop team (gridgo-api docs/SHOP_TEAM_API.md).
  shop_owner_required: "Only the shop owner can do this.",
  shop_approval_pending: "The owner has not approved you yet.",
  shop_access_removed: "The owner removed you from this shop.",
  shop_membership_required: "You are not on this shop's team.",
  shop_unavailable: "This shop is not open on GRIDGO right now.",
  shop_selection_required: "You are on more than one shop's team. Ask Operations to help you pick one.",
  shop_invite_identity_mismatch:
    "This invite is for a different email or phone. Sign in with the one the owner used.",
  shop_invite_not_found: "This invite was not found. Ask the owner for a new one.",
  shop_invite_used: "This invite was already used. Ask the owner for a new one.",
  shop_invite_revoked: "The owner cancelled this invite. Ask for a new one.",
  shop_invite_expired: "This invite expired. Ask the owner for a new one.",
  shop_member_exists: "You are already on this shop's team.",
  shop_member_not_found: "That person is no longer on the team. Pull down to refresh.",
  shop_invite_required: "This person was removed. Send them a new invite.",
  shop_approval_required: "Approve this person first.",
  last_shop_owner: "Your shop needs at least one owner. Make someone else owner first.",
  invalid_invite_identity: "Check the email or phone number. A phone looks like +639171234567.",
  invalid_shop_invite_claim: "That link is not a GRIDGO team invite. Ask the owner to share it again.",
  // Phone-free staff, the shop phone and the team view (report F315793B).
  shop_mobile_verification_required:
    "A team link or QR needs a login made with a mobile. Ask the owner to invite your email from Team instead, or to add you with a PIN on the shop's phone.",
  shop_pin_invalid: "That PIN is not right. Try again.",
  shop_pin_rate_limited: "Too many wrong PINs. Wait 15 minutes, or ask the owner for a new PIN.",
  invalid_shop_pin: "A PIN is exactly 4 numbers.",
  shop_worker_locked: "This shop phone is locked. Pick who is working.",
  shop_worker_invalid: "This shop phone is locked. Pick who is working.",
  shop_device_session_required: "Sign in again on this phone, then pick who is working.",
  invalid_shop_member_name: "Check the name. Use up to 100 letters.",
  invalid_shop_team_photo: "That photo could not be used. Pick another, or leave it out.",
  invalid_shop_team_settings: "That setting could not be saved. Try again.",

  // Opening an account.
  email_already_registered:
    "That email already has a GRIDGO account. Sign in with it instead, or use a different address.",
  invalid_category_ranks:
    "Pick at least one kind of work and rank it. If a category has just been retired, close this and open it again to see the current list.",
  invitation_required:
    "This GRIDGO is not taking public shop applications. Ask Operations for an invitation link.",
  invalid_signup:
    "Some required details are missing or too short. Check every field, then try again.",
  invalid_password: PASSWORD_RULE,
  invalid_email: "Enter a working email address — GRIDGO sends your job alerts to it.",
  invalid_phone: "Enter a mobile number GRIDGO and the rider can reach you on.",
  // Play tester opt-in (gridgo-api `docs/PLAY_OPTIN_API.md`).
  invalid_gmail: "Enter the Gmail you use on Google Play.",
  google_group_unavailable: "Google did not answer. Try again in a moment.",
  group_not_configured: "The tester list is not open yet. Try again later.",
  campaign_not_available: "Testing on Google Play is closed for now.",
  gmail_not_confirmed: "Confirm your Gmail first.",
  group_step_required: "Join the tester group first.",
  invalid_shop_location:
    "GRIDGO needs your shop's location to work out delivery. Fill in the address and try again.",
  not_found:
    "GRIDGO no longer offers this way of opening a shop account. Update the app or ask Operations.",
  unexpected_field:
    "GRIDGO rejected a field this app should not send. Update the app and try again.",
  invalid_application:
    "Some required shop details are missing or not valid. Check your shop, location, and services, then try again.",
  idempotency_key_required:
    "GRIDGO could not accept this application. Try sending it again.",
  application_already_exists:
    "This shop application is already open. Sign in with the same email to continue.",
  clerk_unavailable:
    "GRIDGO could not confirm your sign-in just now. Wait a moment and try again.",
  supplier_account_not_found: supplierAccountNotFoundMessage,

  // Money and evidence.
  invalid_money:
    "Enter your price for this job in pesos before you accept it.",
  invalid_milestone_code:
    "That part of the job does not take your evidence. Close this and pick one of the parts listed on the job.",
  milestone_not_found:
    "That part of the job is no longer there. Pull down to refresh and try again.",
  pof_required: "GRIDGO needs your evidence for this part before it can release it.",
  proof_limit_reached:
    "This part already has 50 photos, the most GRIDGO keeps. Message the GRIDGO Team if they need more.",
  packing_photo_required: "Add a photo of the finished prints packed and ready before marking Ready for dispatch.",
  packing_photo_upload_not_allowed: "This job has moved past packing. Refresh the job to see its latest step.",
  production_photo_required:
    "Add a photo of this job first. GRIDGO needs one before it can be packaged — your start-of-production photo counts, a PDF does not.",
  production_photo_upload_not_allowed:
    "This job has moved past production, so it no longer takes progress photos. Its latest step is on the job.",
  // The newer handover (docs/SHOP_HANDOVER_API.md): finished photos, GRIDGO's review, packing at the counter.
  finished_product_photo_required:
    "Add a photo of the finished, unpacked products first. Photos GRIDGO already reviewed cannot be sent again.",
  finished_product_photo_upload_not_allowed:
    "This job has moved past production, so it no longer takes finished-product photos. Its latest step is on the job.",
  production_finished_required:
    "Send photos of the finished, unpacked products for GRIDGO's review first.",
  receipt_scan_required: RECEIPT_SCAN_NEEDED,
  production_review_required:
    "Wait for GRIDGO to approve the finished-product photos before calling a rider. Do not pack yet.",
  production_finish_not_available:
    "This job is not in production any more, so its finished photos cannot be sent. Its latest step is on the job.",
  handover_flow_not_available:
    "This job uses the older handover. Its next step is on the job.",
  pickup_held:
    "Something is holding this pickup. Operations has to clear it before the rider can take the job.",
  unpacked_inspection_required:
    "The rider checks the unpacked products first. Keep them unpacked until the checks pass.",
  milestone_not_reached:
    "The job has not reached this part yet. Take the step it shows and file your evidence then.",
  payment_method_not_allowed:
    "GRIDGO has retired that way of paying. The client pays digitally in two parts, and nothing is collected at your counter.",
  assignment_notification_required:
    "The client has not been told your price yet. Pull down to refresh and try again.",

  // GRIDGO product templates (gridgo-supplier#268).
  template_price_required: "Every ticked option needs a full price above ₱0. Enter one, or untick it.",
  template_already_added: "You already have this product. Open it from Products to change its prices.",
  template_service_required: SERVICE_LINE_MISSING_MESSAGE,
  invalid_ready_time: "Choose when it is ready.",
  invalid_template_request: "Something in this product is missing. Check the prices and More options, then try again.",
  invalid_template_options: "This product's options changed. Go back to the list and open it again.",
  product_template_not_found: "GRIDGO no longer offers this product. Go back to the list and pick again.",
  template_formats_unavailable: "The GRIDGO team still has to finish this product. Try again later, or message them.",
  template_manual_conversion_required:
    "This product is priced by colour, so it keeps its own editor until the GRIDGO team moves it over.",
  template_change_not_allowed: "Add a separate product for that one instead.",
  product_merged: "This product was merged into another one. Open the other one to change its prices.",
  already_confirmed: "These prices are already confirmed.",
  invalid_setup_file: "One of the files could not be used. Send a photo, PDF or voice note again.",
  setup_request_not_found: "That request is no longer open.",
  printer_cap_required: "Enter how wide your printer prints, in whole feet from 1 to 20.",

  // The shop's own board.
  catalog_item_not_found:
    "That listing is no longer on your board. Pull down to refresh and open it again.",
  catalog_item_stale:
    "This listing changed on another device while you were editing it. Pull down to refresh, then make your change again.",
  catalog_items_stale:
    "One of your listings changed while this was being applied, so nothing was changed. Try again.",
  invalid_production_time:
    "GRIDGO could not save this production time. Choose Same day with a number of hours, or Days with whole working days.",
  invalid_catalog_item:
    "Some details on this listing are missing or not valid. Check the name, price and pack size, then try again.",
  sample_price_required: "Set a price for one sample before offering it.",
  sample_not_supported: "Listings priced by colour cannot offer a sample. Turn the sample off, then save.",
  invalid_catalog_options:
    "Every step needs at least one option a client can choose. Add one, or remove the step.",
  invalid_subcategory_code:
    "GRIDGO has changed what it publishes since this screen loaded. Pull down to refresh and pick the kind of work again.",
  invalid_file_format:
    "GRIDGO no longer accepts one of those file types. Refresh and choose from the current list.",
  catalog_item_incomplete:
    "This listing is not finished yet, so it cannot go on the board. The listing screen says what is still missing.",
  catalog_photo_limit:
    "A listing holds eight sample photos. Remove one before adding another.",
  catalog_group_limit:
    "A listing holds six steps. Remove one before adding another.",
  catalog_option_limit:
    "A step holds twenty options. Remove one before adding another.",
  catalog_item_in_use:
    "A client has already ordered from this listing, so it is kept for that job's history. Hide it instead of removing it.",
  listing_suspended:
    "GRIDGO took this listing down, so it cannot go back on the board from here. Only GRIDGO can put it back. Your other changes still save.",
  listing_incomplete:
    "This listing is not finished yet, so Operations cannot review it. The listing screen says what is still missing.",
  listing_already_approved:
    "Operations has already approved this listing. Change it and your changes go to Operations by themselves.",
  name_required: "Name the product type, in 120 characters or fewer.",
  description_required: "Say what the product type is, in 2,000 characters or fewer.",
  categoryCode_required: "Choose which of your categories it belongs under.",

  // The shop's own details.
  invalid_supplier_profile:
    "Some of your shop details are missing or not valid. Check the shop name, contact person and mobile number, then try again.",
  supplier_profile_stale:
    "Your shop details changed somewhere else while this screen was open. Load the latest, then make your change again.",
  expected_version_required:
    "GRIDGO could not tell which version of your details this change was made against. Load the latest and make the change again.",
  // My shop status (docs/EXPRESS_API.md#my-shop-status-and-night-documents).
  invalid_shop_status: "GRIDGO could not use that change. Load your shop again and try once more.",
  express_night_capacity: "This job does not fit before your night jobs end.",
  // The shop's hours (docs/SHOP_HOURS_API.md).
  invalid_shop_hours:
    "GRIDGO could not use those hours. Each day needs a closing time later than its opening time, and closure dates can cover 90 dates or fewer.",
  production_day_length_unavailable:
    "Your usual hours must be the same on every open day. Give a shorter or longer day its own hours instead.",
  invalid_shop_extension:
    "GRIDGO could not extend today to that time. Pick a time later than your usual close, before midnight, and at least 30 minutes from now.",
  shop_closed: "Your shop is temporarily closed. Reopen it before extending today's hours.",
  pickup_fulfillment_not_available:
    "Collecting from your counter is not switched on yet. Ask Operations to move this job to delivery.",
  email_not_editable:
    "Your email belongs to your GRIDGO sign-in, so it cannot be changed here. Change it where you sign in and it changes here too.",
};

/**
 * The completeness codes a refused review submission names
 * (`409 listing_incomplete` → `blockers`). `lib/listings.ts` says them in words.
 */
export function apiErrorBlockers(error: unknown): string[] {
  if (apiErrorCode(error) !== "listing_incomplete" || !(error instanceof ApiError)) return [];
  const body = error.body as { blockers?: unknown };
  return Array.isArray(body.blockers)
    ? body.blockers.filter((code): code is string => typeof code === "string")
    : [];
}

/**
 * A route this deployment does not have yet — distinct from a missing job.
 * Screens built ahead of the platform say so instead of reading as broken.
 */
export function isRouteNotOpen(error: unknown): boolean {
  if (!(error instanceof ApiError) || (error.status !== 404 && error.status !== 405)) return false;
  return apiErrorCode(error) !== "order_not_found";
}

/**
 * What a shop can do about one thing GRIDGO still needs before a step. The
 * shop's vocabulary, so no screen ever branches on the platform's code.
 */
export type RequirementKind =
  | "production_photo"
  | "packing_photo"
  /** Newer handover: photos of the finished, unpacked products. */
  | "finished_photos"
  /** Newer handover: GRIDGO's review of those photos. */
  | "review"
  /** The shop's own receipt or invoice scan, when GRIDGO's Finance switch asks for one. */
  | "receipt_scan"
  | "claim"
  | "job_stopped"
  | "moved_on"
  | "other";

export type Requirement = { kind: RequirementKind; message: string };

const REQUIREMENT_KINDS: Record<string, RequirementKind> = {
  production_photo_required: "production_photo",
  packing_photo_required: "packing_photo",
  production_finished_required: "finished_photos",
  finished_product_photo_required: "finished_photos",
  production_review_required: "review",
  receipt_scan_required: "receipt_scan",
  claim_hold_active: "claim",
  refund_fulfillment_stopped: "job_stopped",
  reschedule_fulfillment_stopped: "job_stopped",
  shop_recovery_pending: "job_stopped",
  transition_not_allowed: "moved_on",
};

/**
 * GRIDGO's own sentence, when it is one a shop can read. Its refusals now
 * carry a plain `message`; one that is only a code, or has a code in it, is
 * not shown — the shop gets this app's sentence for that code instead.
 */
function plainSentence(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || !/\s/.test(text) || /\b[a-z0-9]+_[a-z0-9_]+\b/.test(text)) return null;
  return text;
}

function requirementOf(raw: unknown): Requirement | null {
  if (typeof raw !== "object" || raw === null) return null;
  const code = typeof (raw as { code?: unknown }).code === "string" ? (raw as { code: string }).code : "";
  const message = plainSentence((raw as { message?: unknown }).message) ?? MESSAGES[code];
  if (!code && !message) return null;
  return {
    kind: REQUIREMENT_KINDS[code] ?? "other",
    message: message ?? "GRIDGO needs something else on this job first. Ask Operations what it is.",
  };
}

/**
 * Everything GRIDGO lists as still missing before a step
 * (gridgo-api `docs/SUPPLIER_JOB_READINESS_API.md`), in its order. The same
 * shape arrives in a job's `transitionReadiness` and in a refused step.
 */
export function readRequirements(value: unknown): Requirement[] {
  if (!Array.isArray(value)) return [];
  return value.map(requirementOf).filter((item): item is Requirement => item !== null);
}

/**
 * A step GRIDGO refused, in its own words: the sentence it answered with, and
 * every requirement still missing — not only the first. Null for anything that
 * is not a refusal (a dead connection, a server fault), which keeps its own
 * sentence from `humanizeApiError`.
 */
export function stepRefusal(error: unknown): { message: string; missing: Requirement[] } | null {
  if (!(error instanceof ApiError) || ![400, 403, 409].includes(error.status)) return null;
  const body = typeof error.body === "object" && error.body !== null ? (error.body as Record<string, unknown>) : {};
  const message = plainSentence(body.message) ?? MESSAGES[apiErrorCode(error)];
  if (!message) return null;
  return { message, missing: readRequirements(body.missing) };
}

/**
 * Why New code did not go through, said to the Owner. The claimant-facing
 * sentences ("Ask the owner…") would be addressed to the wrong person here.
 */
export function replaceInviteErrorMessage(error: unknown): string {
  switch (apiErrorCode(error)) {
    case "shop_invite_used":
      return "Someone already joined with this code. Check Team to approve them.";
    case "shop_invite_revoked":
    case "shop_invite_not_found":
      return "This code was already cancelled. Make a new invite.";
    case "shop_invite_expired":
      return "This code expired. Make a new invite.";
    default:
      return humanizeApiError(error, offlineMessage("make a new code"));
  }
}

export function humanizeApiError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    const body = error.body;
    const code =
      typeof body === "object" && body && "error" in body
        ? String((body as { error: string }).error)
        : "";
    const fields =
      typeof body === "object" && body && "fields" in body && body.fields && typeof body.fields === "object"
        ? Object.keys(body.fields as object)
        : [];
    if (code === "invalid_application" && fields.some((field) => field.startsWith("serviceCategories"))) {
      return "GRIDGO does not recognize one of the print categories you picked. Pull down to refresh and pick again.";
    }
    const known = MESSAGES[code];
    if (known) return known;
    if (error.status === 401) {
      return "Your session ended. Sign in again to continue.";
    }
    if (error.status === 404) {
      return MESSAGES.not_found;
    }
    if (error.status >= 500) {
      return "GRIDGO could not complete this. Wait a moment and try again.";
    }
    /*
     A refusal is not a dead connection.

     Most callers pass a sentence worth keeping — push explains that alerts
     still arrive in the app — and those stand. What cannot stand is an offline
     sentence: a shop pressing start on a job GRIDGO had deliberately refused
     was told to check its signal, checked a connection that was working, tried
     again, and got the same thing.

     So only that one is replaced, and only when the server demonstrably
     answered. The platform's code stays out of it — no snake_case reaches a
     screen in this app, and a shop cannot act on one anyway.
    */
    if (fallback.startsWith(OFFLINE_PREFIX)) {
      return "GRIDGO would not accept this, and nothing was changed. Try once more, and tell Operations if it keeps happening.";
    }
    return fallback;
  }
  return fallback;
}

/** Supplier-role Clerk identity that the domain API will not project. */
export function supplierProjectionErrorMessage(error: unknown): string {
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
    return "No supplier account is connected to this sign-in. Sign out and apply as a shop, or ask Operations to check your invitation.";
  }
  return "GRIDGO could not open this supplier account. Try again, or ask Operations to check the invitation.";
}

/**
 * How an offline sentence starts, so a refusal can be told from a dead line.
 *
 * `humanizeApiError` needs to know whether the fallback it was handed claims
 * the request never arrived. Comparing against this is what lets a caller with
 * a better sentence keep it while an offline one is corrected.
 */
const OFFLINE_PREFIX = "Cannot reach GRIDGO to ";

/** Wording for a request that never reached the server at all. */
export function offlineMessage(subject: string): string {
  return `${OFFLINE_PREFIX}${subject}. Check this device's connection, then try again.`;
}

/** Why a job's conversation with its rider cannot be shown (`lib/pickupChat.ts`). */
export type PickupChatUnavailable = { title: string; body: string };

/**
 * The conversation is gone or never opened, or null when the failure is
 * something a retry may fix (a dropped connection).
 */
export function pickupChatUnavailable(error: unknown): PickupChatUnavailable | null {
  const code = apiErrorCode(error);
  if (code === "pickup_chat_closed") {
    return {
      title: "These messages were removed",
      body: "Messages with the rider are removed one day after delivery. For anything about this job, message Operations.",
    };
  }
  if (code === "pickup_chat_not_available") {
    return {
      title: "No rider to message yet",
      body: "You can message the rider once one accepts the pickup. GRIDGO tells you when that happens.",
    };
  }
  if (code === "forbidden" || code === "order_not_found") {
    return {
      title: "This conversation is not available",
      body: "Only your shop and the rider collecting this job can read its messages.",
    };
  }
  return null;
}

/**
 * A named support thread this shop cannot open: removed, closed, or not its
 * own (`support_chat_thread_not_found`, `forbidden`). A dropped connection is
 * not this — a retry may fix it.
 */
export function supportThreadUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.status === 404 || error.status === 410);
}

/** Copy for a message to the rider that did not go through. */
export function pickupSendError(error: unknown): string {
  const code = apiErrorCode(error);
  if (code === "pickup_chat_read_only") return "This job has been delivered, so no new messages can be sent.";
  if (code === "too_many_requests") return "You are sending messages too fast. Wait a moment and try again.";
  if (code === "invalid_request") return "Write a message of up to 1,000 characters, or add a photo.";
  if (code === "invalid_chat_image" || code === "invalid_file_type" || code === "file_too_large") {
    return "That photo could not be sent. Choose a JPEG, PNG, or WebP of up to 15 MB.";
  }
  if (code === "file_already_attached") return "That photo was already sent. Choose it again to send it once more.";
  if (error instanceof Error && !(error instanceof ApiError) && error.message.startsWith("That photo")) {
    return error.message;
  }
  return "That did not reach the rider. Check your connection and send it again.";
}

/**
 * Why GRIDGO refused a call request (`lib/orderCall.ts`, gridgo-api
 * `docs/CALLS_API.md`), or null when a retry may fix it (a dropped connection).
 */
export type CallRefusal = "not_available" | "too_many" | "already_active" | "not_active" | "gone";

export function callRefusal(error: unknown): CallRefusal | null {
  const code = apiErrorCode(error);
  if (code === "call_not_available" || code === "forbidden" || code === "order_not_found") return "not_available";
  if (code === "too_many_requests") return "too_many";
  if (code === "call_already_active") return "already_active";
  if (code === "call_not_active" || code === "invalid_call_transition") return "not_active";
  if (code === "call_not_found" || code === "call_history_closed") return "gone";
  return null;
}

/** Why the conversation with the client cannot be shown (`lib/clientChat.ts`), or null when a retry may fix it. */
export function clientChatUnavailable(error: unknown): PickupChatUnavailable | null {
  const code = apiErrorCode(error);
  if (code === "forbidden" || code === "order_not_found" || (error instanceof ApiError && error.status === 404)) {
    return {
      title: "This conversation is not available",
      body: "Only the shop working on this job, the client and GRIDGO can read its messages.",
    };
  }
  return null;
}

/** Copy for a message to the client that did not go through. */
export function clientChatSendError(error: unknown): string {
  const code = apiErrorCode(error);
  const status = error instanceof ApiError ? error.status : 0;
  if (code === "client_shop_chat_read_only") return "This conversation has closed, so no new messages can be sent.";
  if (code === "client_shop_chat_not_available") return "You can message the client once you accept this job.";
  if (code === "too_many_requests") return "You are sending messages too fast. Wait a moment and try again.";
  if (code === "invalid_request") return "Write a message of up to 1,000 characters, or add a file.";
  if (code === "chat_image_sanitization_failed" || status === 422) {
    return "GRIDGO could not prepare that photo. Try another photo, or send it as a PDF.";
  }
  if (status === 413) return "Files can be up to 10 MB.";
  if (code === "invalid_chat_attachment" || status === 415) return "Send a photo (JPEG, PNG or WebP) or a PDF of up to 10 MB.";
  if (code === "file_already_attached") return "That file was already sent. Choose it again to send it once more.";
  if (error instanceof Error && !(error instanceof ApiError) && error.message.startsWith("That file")) {
    return error.message;
  }
  return "That did not reach the client. Check your connection and send it again.";
}

/** Copy for a report that did not go through. */
export function clientChatReportError(error: unknown): string {
  if (apiErrorCode(error) === "too_many_requests") return "Too many reports and messages at once. Wait a moment and try again.";
  return "The report did not reach GRIDGO. Check your connection and try again.";
}

/** Copy for an approval record that could not be read. */
export function approvalProofError(error: unknown): string {
  if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
    return "The client's approval is not available for this job.";
  }
  return "Could not load the client's approval. Check your connection and try again.";
}

/**
 * Discuss price and the agreed-price card (`lib/priceDiscussion.ts`). GRIDGO's
 * own sentence is used only for an unpayable total, where it names the limit.
 */
export function priceDiscussionError(error: unknown, action: "start" | "send" | "lower"): string {
  const code = apiErrorCode(error);
  if (action === "lower") {
    const lower = lowerPriceError(error, code);
    if (lower) return lower;
  }
  switch (code) {
    case "express_fixed_price":
      return "This job uses your listed price. You can't send a price offer.";
    case "express_price_discussion_used":
      return "You already discussed the price on this job.";
    case "express_price_offer_used":
      return "You already sent a price on this job.";
    case "shop_acceptance_expired":
      return "Time's up. The minute to answer has ended.";
    case "express_price_discussion_expired":
    case "express_price_discussion_closed":
      return "Time is up. The 5 minutes are over, so the price can't change now.";
    case "express_price_discussion_unavailable":
      return "This job can't take a different price. Accept or decline it.";
    case "express_price_must_increase":
      return "Make the new price higher than your listed price.";
    case "express_price_unpayable": {
      const body = error instanceof ApiError && error.body && typeof error.body === "object" ? (error.body as { message?: unknown }) : null;
      return typeof body?.message === "string" && body.message.trim()
        ? body.message.trim()
        : "The client can't pay this total right now. Try a lower price.";
    }
    case "express_price_payment_started":
      return "The client has started paying. The price can't change now.";
    case "special_instructions_acknowledgement_required":
      return "Read the client's notes on the job first.";
    case "invalid_express_price_offer":
    case "invalid_request":
      return "Check the price, the reason and the note.";
    case "invalid_money":
      return "Enter the price in pesos and centavos, like 54.00.";
    case "express_extra_discount_requote_required":
      return "The client's discount would not cover this price. Ask them to send the order again, or decline.";
    case "express_price_offer_not_current":
    case "express_price_discussion_active":
      return "This chat changed just now. Check it and try again.";
    case "express_price_choice_expired":
      return "The client's time to choose is over. GRIDGO has moved the job on.";
    default:
      // GRIDGO answered with something this app does not name: not a connection problem.
      if (error instanceof ApiError) {
        return action === "start"
          ? "GRIDGO could not start the price chat. Accept or decline the job."
          : "GRIDGO could not take this price. Check the chat and try again.";
      }
      return action === "start"
        ? "Could not start the price chat. Check your connection and try again."
        : "Could not send the price. Check your connection and try again.";
  }
}

/** GRIDGO's own sentence on a refusal, when it sent one. */
function serverMessage(error: unknown): string | null {
  const body = error instanceof ApiError && error.body && typeof error.body === "object" ? (error.body as { message?: unknown }) : null;
  return typeof body?.message === "string" && body.message.trim() ? body.message.trim() : null;
}

/** The refusals only a lower price meets (`lib/priceLowering.ts`); null for the shared ones. */
function lowerPriceError(error: unknown, code: string): string | null {
  switch (code) {
    case "express_price_payment_started":
      return "The client has started paying. The price is locked now.";
    case "express_price_lower_voucher":
      return serverMessage(error) ?? "This order uses a voucher, so its price cannot be lowered.";
    case "shop_owner_required":
      return "Only the shop Owner can change the price.";
    case "express_price_lower_unavailable":
      return "This order's price can't be lowered.";
    case "express_price_below_minimum":
      return "That price is too low for this order. Try a higher price.";
    case "express_delivery_minimum_not_met":
      return "That is below the delivery minimum for this order. Try a higher price.";
    case "express_payment_expired":
      return "The client's time to pay is over. The price can't change now.";
    case "express_price_discussion_closed":
      // The client agreed, disagreed or cancelled, or the time ran out, while the shop typed.
      return "The price talk is over, so this job is no longer open for a new price.";
    case "express_price_must_increase":
      // The price moved since this phone read it: the job is read again.
      return "The price changed just now. Check it and try again.";
    default:
      return null;
  }
}

/** A refused lower price that means no change can go through on this job again. */
export function locksPrice(error: unknown): boolean {
  const code = apiErrorCode(error);
  // Not the voucher refusal: it depends on the price tried, and a smaller drop may still fit.
  return code === "express_price_payment_started" || code === "shop_owner_required"
    || code === "express_price_lower_unavailable" || code === "express_payment_expired";
}

/**
 * Why an Ask price action did not go through (`lib/askPrice.ts`). `closed`
 * is true when the minute is over and GRIDGO has moved the client on, so the
 * screen says so instead of offering the form again.
 */
export function askPriceError(
  error: unknown,
  action: "load" | "save" | "not_now",
): { message: string; closed: boolean; expired?: boolean } {
  switch (apiErrorCode(error)) {
    case "shop_acceptance_expired":
      return { message: "Time's up. The client will choose another shop.", closed: true, expired: true };
    case "express_ask_price_closed":
      // GRIDGO says closed without saying why: not necessarily the clock.
      return { message: "This request is closed. The client will choose another shop.", closed: true };
    case "express_delivery_minimum_not_met":
      return { message: "This total is below the delivery minimum. Raise your prices, then send again.", closed: false };
    case "express_price_unpayable":
      return { message: "The client can't pay a total this high. Lower your prices, then send again.", closed: false };
    case "shop_owner_required":
      return { message: "Only the shop owner can set prices.", closed: true };
    case "order_not_found":
    case "forbidden":
      return { message: "This job is not open to your shop any more.", closed: true };
    case "invalid_express_ask_prices":
    case "invalid_money":
      return { message: "Enter every price in whole pesos, above ₱0.", closed: false };
    case "special_instructions_acknowledgement_required":
      return { message: "Read the client's notes on the job first.", closed: false };
    case "artwork_file_check_required":
      return { message: "GRIDGO is still checking the client's file. Try again in a moment.", closed: false };
    case "express_listing_unavailable":
      return { message: "Your Express listing for this product is turned off. Turn it on in Products, then try again.", closed: false };
    case "express_shop_unavailable":
      return { message: "Your shop can't take this job right now. Check that your shop is open.", closed: false };
    default:
      if (error instanceof ApiError) {
        return {
          message: action === "load" ? humanizeApiError(error, "GRIDGO could not open the prices.") : "GRIDGO could not take these prices. Check them and try again.",
          closed: false,
        };
      }
      return {
        message:
          action === "load"
            ? offlineMessage("open the prices")
            : action === "save"
              ? offlineMessage("send your prices")
              : offlineMessage("answer this job"),
        closed: false,
      };
  }
}

/** A refusal of the shop's chat extras (`lib/expressExtras.ts`), as a sentence. */
export function expressExtrasError(error: unknown): string {
  switch (apiErrorCode(error)) {
    case "express_extras_stale":
      return "Someone on your team changed the extras just now. Check the list and try again.";
    case "express_fixed_price":
      return "This job uses your listed price. You can't add extras.";
    case "express_extra_agreement_required":
      return "Pick the client's message in chat that agreed to this extra.";
    case "express_extras_not_pending":
    case "shop_acceptance_expired":
      return "This job is no longer waiting for your answer, so its extras cannot change.";
    case "home_printer_order_limit":
      return "That would take the order over the home printing limit.";
    case "express_extra_discount_requote_required":
      return "The client's discount would not cover this. Ask them to send the order again.";
    case "invalid_express_extra_label":
      return "Name the extra without a number or a link.";
    case "invalid_express_extra":
    case "invalid_express_extras":
      return "Check the extra's name, how many and the price.";
    default:
      return "The extra could not be saved. Check your connection and try again.";
  }
}

/**
 * A refused Add products save (gridgo-api `docs/PRODUCT_TEMPLATES_API.md` →
 * "Save every service"): which service and step GRIDGO names, the field, and
 * the sentence to show. GRIDGO's own `message` is written for this flow, so it
 * is the reason shown, except where this app already has its own words.
 * `stale` means a listing moved on since the visit read it. Null for anything
 * that is not a refusal GRIDGO answered (a dead connection, a 5xx).
 */
export type AddProductsRefusal = {
  kind: "stale" | "lines_stale" | "refused";
  serviceIndex: number | null;
  step: "services" | "files" | "ready_time" | "prices";
  /** `services[i].<field>` with the service prefix removed, or `acceptedFormats.<field>`. */
  field: string | null;
  /** The box or renamed row GRIDGO named beside the field (`rowNames` refusals carry one). */
  optionKey: string | null;
  /** GRIDGO's service line configuration changed: the catalogue and lines must be read again. */
  refreshLines: boolean;
  /** GRIDGO's table for the service changed under the visit (`invalid_template_options`): read it again. */
  optionsChanged: boolean;
  message: string;
};

const REFUSAL_STEPS = new Set(["services", "files", "ready_time", "prices"]);

export function addProductsRefusal(error: unknown): AddProductsRefusal | null {
  if (!(error instanceof ApiError) || error.status < 400 || error.status >= 500) return null;
  if (error.status === 401) return null;
  const body = (typeof error.body === "object" && error.body ? error.body : {}) as Record<string, unknown>;
  const code = apiErrorCode(error);
  const rawIndex = body.serviceIndex;
  const serviceIndex = typeof rawIndex === "number" && Number.isSafeInteger(rawIndex) && rawIndex >= 0 ? rawIndex : null;
  const rawField = typeof body.field === "string" ? body.field : "";
  const field = rawField.replace(/^services\[\d+\]\.?/, "") || null;
  const step = typeof body.step === "string" && REFUSAL_STEPS.has(body.step)
    ? (body.step as AddProductsRefusal["step"])
    : "prices";
  const serverMessage = typeof body.message === "string" ? body.message.trim() : "";
  // GRIDGO's own sentence is written for this flow; one that leaks a code or a field name is not shown.
  const message =
    serverMessage && !/[a-z]+_[a-z_]+|\b[a-z]+[A-Z][A-Za-z]*\b/.test(serverMessage)
      ? serverMessage
      : code === "template_service_required"
        ? SERVICE_LINE_MISSING_MESSAGE
        : humanizeApiError(error, "GRIDGO would not save these products, and nothing was changed.");
  const optionKey = typeof body.optionKey === "string" && body.optionKey ? body.optionKey : null;
  const kind =
    code === "catalog_item_stale" || code === "expected_version_required" || code === "add_products_service_already_added"
      ? "stale"
      : code === "supplier_services_stale"
        ? "lines_stale"
        : "refused";
  return {
    kind,
    serviceIndex,
    step,
    field,
    optionKey,
    refreshLines: code === "template_service_required",
    optionsChanged: code === "invalid_template_options",
    message,
  };
}

/**
 * Why a knock answer did not go through (gridgo-api `docs/EXPRESS_API.md#knock-a-closed-shop`).
 * `state` is set when GRIDGO's refusal says what became of the knock, so the
 * screen shows that instead of an error; `message` is a refusal to read.
 */
export function knockAnswerError(
  error: unknown,
  action: "accept" | "decline",
): { state: "accepted" | "declined" | "expired" | "withdrawn" | "closed" | null; message: string | null } {
  const code = apiErrorCode(error);
  const body = error instanceof ApiError && typeof error.body === "object" && error.body ? (error.body as { status?: unknown }) : {};
  switch (code) {
    case "knock_expired":
      return { state: "expired", message: null };
    case "knock_withdrawn":
      return { state: "withdrawn", message: null };
    case "knock_already_answered":
      return { state: body.status === "declined" ? "declined" : "accepted", message: null };
    case "knock_not_found":
    case "not_found":
      return { state: "closed", message: null };
    case "knock_unavailable":
      return { state: null, message: "This job can't be opened any more. The client was told." };
    case "knock_price_changed":
      return { state: null, message: "Your price changed after the client knocked, so this job can't be opened." };
    case "shop_new_jobs_paused":
      return { state: null, message: "Your shop can't take new jobs right now. Open Jobs to see why." };
    case "express_shop_unavailable":
      return { state: null, message: "Your shop can't take this Express job. Check that Express is on in Shop status." };
    case "supplier_not_approved":
      return { state: null, message: "Your shop needs GRIDGO's approval before it can take jobs." };
    default:
      return {
        state: null,
        message: humanizeApiError(error, offlineMessage(action === "accept" ? "open this job" : "answer this knock")),
      };
  }
}

export const REQUEST_CHANGED = "The request changed. Review the latest details before replying.";

/** A new time is actionable only when GRIDGO names the instant. */
export function earliestOfferTime(error: unknown): string | undefined {
  if (apiErrorCode(error) !== "deadline_not_met" || !(error instanceof ApiError)) return;
  const at = (error.body as { earliestReadyAt?: unknown }).earliestReadyAt;
  if (typeof at === "string" && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(at) && Number.isFinite(Date.parse(at))) return at;
}

export function printRequestError(error: unknown, accepting?: "fixed" | "negotiable") {
  switch (apiErrorCode(error)) {
    case "counter_not_current":
    case "offer_not_current":
      return "This counter is no longer current. Review the latest details.";
    case "request_version_conflict": return REQUEST_CHANGED;
    case "request_closed": return "This request has ended.";
    case "file_not_ready":
    case "artwork_file_check_failed": return "A file is unavailable. Refresh to check again.";
    case "file_review_required": return "Check the files before you continue.";
    case "deadline_not_met":
    case "invalid_ready_time":
      if (accepting === "fixed") return "You can no longer meet this time. Decline the request.";
      if (accepting === "negotiable") return "You can no longer meet this date. Offer another price or ready time, or decline.";
      return "Choose a later ready time.";
    case "shop_ineligible":
    case "order_flow_changed": return "The listing or delivery details changed. Ask the client for a new request.";
    case "payment_unavailable": return "Payment is unavailable for this request.";
    case "invalid_shop_price": return "Enter a positive price for one listed unit.";
    case "message_required": return "Write a message before sending.";
    default: return humanizeApiError(error, offlineMessage("update the request"));
  }
}
