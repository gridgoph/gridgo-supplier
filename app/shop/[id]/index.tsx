import { FinishingLink } from "@/components/listing/FinishingLink";
import { CircleCheck, CircleDashed, Link2 } from "lucide-react-native";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import { useReducedMotion } from "react-native-reanimated";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { templateProductHref } from "@/lib/productTemplates";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BusyOverlay } from "@/components/BusyOverlay";
import { DangerButton } from "@/components/DangerButton";
import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { FormScrollView } from "@/components/FormScrollView";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { AddGroupButton, SpecGroupEditor } from "@/components/SpecGroupEditor";
import { AddPrepStepButton, PrepStepRow } from "@/components/PrepStepEditor";
import { ChipMultiSelect } from "@/components/ChipMultiSelect";
import { FormatPlusField } from "@/components/FormatPlusField";
import { MoneyField } from "@/components/controls/MoneyField";
import { NoteField } from "@/components/controls/NoteField";
import { OptionList } from "@/components/controls/OptionList";
import { DestinationRow } from "@/components/listing/DestinationRow";
import { ListingStandingPanel } from "@/components/listing/ListingStandingPanel";
import { ListingSection as Section } from "@/components/listing/ListingSection";
import { PrinterCapField } from "@/components/listing/PrinterCapField";
import { PrintLayoutField } from "@/components/listing/PrintLayoutField";
import { PagePricingField, pagePricingApplies } from "@/components/listing/PagePricingField";
import { ProductionTimeCheckJump, ProductionTimeSection } from "@/components/listing/ProductionTimeQuestion";
import { SampleOfferField } from "@/components/listing/SampleOfferField";
import { ExpressField } from "@/components/listing/ExpressField";
import {
  EXPRESS_LAYOUT_REQUIRED,
  expressNeedsPrintLayouts,
  offersAnyExpress,
  offersPlanExpress,
  showExpressSwitch,
  showPlanExpressSwitch,
} from "@/lib/express";
import { EXPRESS_PLAN_PRICES_INVALID, pricedPlans } from "@/lib/expressPlanPricing";
import { SampleStrip } from "@/components/listing/SampleStrip";
import { PriceTierEditor } from "@/components/listing/TierEditor";
import { SegmentedControl } from "@/components/controls/SegmentedControl";
import { Stepper } from "@/components/controls/Stepper";
import { TextField } from "@/components/controls/TextField";
import { TourTarget } from "@/components/TourTarget";
import { useTourScreen } from "@/hooks/useTourScreen";
import { useVisibleTourStep } from "@/hooks/useTourStep";
import type { TourStepId } from "@/lib/tour";
import { fileFormatName, linkFormatInvitation } from "@/data/fileFormats";
import { spacing } from "@/constants/theme";
import { CATALOG_COUNT_MAX, minimumOrderProblem, packProblem } from "@/lib/catalogBounds";
import {
  applyDraft,
  colourHold,
  colourOn,
  draftEdits,
  draftFrom,
  draftWithExpress,
  formatsMoved,
  planPricesHold,
  listingSavePatch,
  withProductionWindow,
  measureUnitFor,
  needsMeasure,
  packageQtyFor,
  PACK_STEP,
  rebaseEdits,
  sameDraft,
  sampleHold,
  shownProductionTime,
  type DraftEdits,
  type ListingDraft as Draft,
  unitHint,
  withEdits,
} from "@/lib/listingDraft";
import {
  addOns,
  asksQuantity,
  awaitsFirstApproval,
  boardContextFor,
  boardStanding,
  editorGuidance,
  gridgoNeeds,
  LISTING_CAPS,
  MEASURE_UNITS,
  unitLine,
  measurementKind,
  needsPrinterCap,
  paperChoices,
  PRICING_UNITS,
  priceLine,
  unitChoiceLabel,
  reviewNeeds,
  specs,
  subcategoryName,
  type Listing,
} from "@/lib/listings";
import {
  addGroup,
  addOption,
  addPrepStep,
  ARCHIVED_SENTENCE,
  BOARD_NOT_OPEN_YET,
  listingRefreshFailed,
  PREP_STEPS_NOT_OPEN_YET,
  removeGroup,
  removeListing,
  removeOption,
  removePhoto,
  removePrepStep,
  reorderPrepSteps,
  saveGroup,
  saveListing,
  setExpress,
  setFileFormats,
  submitForReview,
  type BoardOutcome,
} from "@/lib/listingsApi";
import { listingFoot, SUBMITTED_NOTICE } from "@/lib/listingReview";
import { SAMPLE_SECTION_HINT } from "@/lib/sampleFirst";
import { PRINT_LAYOUTS_HINT, printLayoutsNote, samePrintLayouts } from "@/lib/printLayout";
import { productionTimeBody } from "@/lib/productionDays";
import { linkFileOptions, uploadedFileOptions } from "@/lib/fileFormatResolve";
import { parseMoney } from "@/lib/money";
import { resolveCategoryCode } from "@/lib/taxonomy";
import { useAcceptedFileFormats } from "@/hooks/useAcceptedFileFormats";
import { routeId, useListing } from "@/hooks/useBoard";
import { useReadiness } from "@/hooks/useReadiness";
import { useSampleHoldDays } from "@/hooks/useSampleHoldDays";
import { listingReadinessFor, stepTarget } from "@/lib/readiness";
import { useThemeColors } from "@/hooks/useTheme";
import { useListingWizard } from "@/store/listingWizard";
import { endPhotoPolicySubmission, ensurePhotoPolicy } from "@/store/photoPolicy";
import { askConfirm } from "@/store/sheets";
import { isMatchable, useSession } from "@/store/session";

/**
 * One listing, in sections.
 *
 * Everything a shop changes about a listing is here rather than behind a
 * twelve-step wizard: a price change is one tap in, not a flow. Only the
 * samples and the client's-eye view get their own screens, because one is a
 * camera roll and the other is a different point of view.
 *
 * Two kinds of change live here and the copy says which is which. The words,
 * the price and the times are held until the foot is pressed — a half-typed
 * name must never be saved — and they are also saved on the way out, because
 * opening the preview to check a price that had never left the phone is exactly
 * how a shop concludes GRIDGO lost it. Steps, add-ons and their choices are
 * their own records on GRIDGO and save as they are added.
 */
export default function ListingScreen() {
  const params = useLocalSearchParams<{ id?: string | string[]; full?: string; focus?: string }>();
  const id = routeId(params.id);
  /** Asked for the full builder on purpose (extras on a GRIDGO template product). */
  const full = params.full === "1";
  const insets = useSafeAreaInsets();
  const approved = isMatchable(useSession((s) => s.user));
  const formats = useAcceptedFileFormats();
  const sampleHoldDays = useSampleHoldDays();

  const [edits, storeEdits] = useState<DraftEdits | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expressPending, setExpressPending] = useState<boolean | null>(null);
  const [expressError, setExpressError] = useState<string | null>(null);

  // The reload guard and the leaving-the-screen save both need to know whether
  // there are unsaved words, from callbacks that must not re-subscribe on every
  // keystroke — hence a ref beside the state rather than a second source.
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);

  const {
    listing,
    catalog,
    services,
    prepSteps,
    prepStepsOpen,
    loading,
    notOpenYet,
    error,
    reload,
  } = useListing(id, useCallback(() => dirtyRef.current, []));

  // A GRIDGO template product is edited as its price table (gridgo-supplier#268).
  // The board list does not say which products are, so this is where it is known.
  const handingOver =
    listing != null && !full && listing.template != null && (listing.template.managed || listing.template.needsPrice);
  useEffect(() => {
    if (listing && handingOver) router.replace(templateProductHref(listing.id));
  }, [handingOver, listing]);

  // Never null while a listing is loaded. Deriving it here rather than waiting
  // for an effect is what stops the screen rendering its "not reachable" state
  // for the frame between the listing arriving and the draft being seeded.
  const baseline = listing;
  // Only the fields the shop changed are held; every other field is what
  // GRIDGO holds now, so a newer version never carries an old price back.
  const working = listing ? withEdits(listing, edits) : null;
  const planHold = working ? planPricesHold(working) : null;
  const expressBlocked = working != null && (expressNeedsPrintLayouts(working) || planHold != null);

  const dirty = Boolean(baseline && working && !sameDraft(working, draftFrom(baseline)));
  useLayoutEffect(() => { dirtyRef.current = dirty; });

  /*
    The tour's last two steps light Price and what a client picks. Both sit
    below the fold on a phone, so each is scrolled into view before the light
    lands on it — from the effect when the step changes, and from the
    section's own layout when the step was already showing as it arrived.
  */
  useTourScreen("listing", Boolean(listing));
  const tourStep = useVisibleTourStep().step?.id ?? null;
  const reduceMotion = useReducedMotion();
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const sectionY = useRef<Partial<Record<TourStepId, number>>>({});
  const productionY = useRef(0);
  const focusedExpress = useRef(false);
  const showSection = useCallback(
    (step: TourStepId | null) => {
      if (step !== "listing.price" && step !== "listing.options") return;
      const y = sectionY.current[step];
      if (y == null) return;
      scrollRef.current?.scrollTo({ y: Math.max(0, y - spacing.xl), animated: !reduceMotion });
    },
    [reduceMotion],
  );
  useEffect(() => showSection(tourStep), [showSection, tourStep]);
  const placeSection = useCallback(
    (step: TourStepId, y: number) => {
      sectionY.current[step] = y;
      if (tourStep === step) showSection(step);
    },
    [showSection, tourStep],
  );

  function setDraft(value: Draft | null) {
    const next = value && baseline ? draftEdits(value, draftFrom(baseline)) : null;
    dirtyRef.current = next != null;
    storeEdits(next);
  }

  const merged = useMemo(
    () => (listing && working ? applyDraft(listing, working) : listing),
    [listing, working],
  );
  const context = useMemo(
    () => (merged ? boardContextFor(merged, services) : null),
    [merged, services],
  );
  // A listing waiting for its first approval also needs a required spec.
  const blockers =
    merged && context
      ? awaitsFirstApproval(merged)
        ? reviewNeeds(merged, context)
        : gridgoNeeds(merged, context)
      : [];
  const extras = merged && context ? editorGuidance(merged, context) : [];
  // GRIDGO's matching verdict for the saved listing, when this API sends one.
  const { readiness } = useReadiness();
  const verdict = id ? listingReadinessFor(readiness, id) : null;
  const standing = merged && context ? boardStanding(merged, context, approved, verdict) : null;
  const foot = merged && context ? listingFoot(merged, context) : null;
  // Taking a listing down is a choice made rarely and on purpose, so it sits
  // with Remove at the end of the form, not beside Save (UX review S-09).
  const takeOffOffered =
    foot?.kind === "on_board" || (foot?.kind === "submit" && foot.onTheBoard && !foot.firstApproval);
  // Hidden is the foot's "Put on the board"; every other step is listed.
  const verdictSteps =
    verdict && !verdict.ready
      ? verdict.missing.filter(
          (step) =>
            step.code !== "item_inactive" &&
            step.code !== "listing_not_approved" &&
            step.code !== "listing_suspended",
        )
      : [];

  /** Keep the immediate switch when the listing already offers a layout. */
  async function saveExpress(next: boolean) {
    if (!listing || !working || busy) return;
    setExpressError(null);
    if (
      working.express !== (listing.express === true) ||
      (next &&
        (!offersAnyExpress(listing) ||
          !listing.printLayouts.length ||
          !working.printLayouts.length ||
          (offersPlanExpress(listing) && !pricedPlans(listing.expressPricing?.plans).length)))
    ) {
      setDraft(draftWithExpress(working, next));
      return;
    }
    setBusy(true);
    setExpressPending(next);
    const saved = await setExpress(listing, next);
    await reload();
    if (saved.status !== "ok") setExpressError(saved.status === "not_open_yet" ? BOARD_NOT_OPEN_YET : saved.message);
    setExpressPending(null);
    setBusy(false);
  }

  /** Every write goes through here, so one failure sentence has one home. */
  const run = useCallback(
    async <T,>(work: () => Promise<BoardOutcome<T>>, absent = BOARD_NOT_OPEN_YET) => {
      setBusy(true);
      setActionError(null);
      const result = await work();
      if (result.status === "ok") {
        await reload();
        setBusy(false);
        return true;
      }
      setActionError(result.status === "not_open_yet" ? absent : result.message);
      setBusy(false);
      return false;
    },
    [reload],
  );

  /**
   * Send the words, the price and the times.
   *
   * `onTheBoard` is passed only when the shop asked to change it; the formats
   * are their own route and only move when they moved.
   */
  const persist = useCallback(
    async (onTheBoard?: boolean): Promise<boolean> => {
      if (!baseline || !working || expressBlocked) return false;
      const money = parseMoney(working.price);
      if (!money.ok) {
        setActionError(money.error);
        return false;
      }
      const held = colourHold(working) ?? sampleHold(working);
      if (held) {
        setActionError(held);
        return false;
      }
      const counted =
        packProblem(working.pricingUnit, working.packageQty) ??
        minimumOrderProblem(
          working.pricingUnit,
          working.minimumOrderQuantity,
          asksQuantity(working.pricingUnit),
        );
      if (counted) {
        setActionError(counted);
        return false;
      }

      savingRef.current = true;
      setBusy(true);
      setActionError(null);
      setExpressError(null);
      try {
        const patch = listingSavePatch(working, money.minor ?? 0, onTheBoard, baseline);
        const saved = await saveListing(baseline, patch);
        if (saved.status !== "ok") {
          if (patch.productionTime) {
            // A retry still needs the intended opt-in if the time saved first.
            if (working.express) storeEdits((current) => ({ ...current, express: true }));
            await reload();
          }
          if (
            saved.status === "failed" &&
            (saved.message === EXPRESS_LAYOUT_REQUIRED || saved.message === EXPRESS_PLAN_PRICES_INVALID)
          ) {
            setExpressError(saved.message);
          } else {
            setActionError(saved.status === "not_open_yet" ? BOARD_NOT_OPEN_YET : saved.message);
          }
          return false;
        }
        dirtyRef.current = false;
        storeEdits(null);

        if (formatsMoved(working, baseline)) {
          const formatsSaved = await setFileFormats(
            saved.value,
            working.fileFormatMode,
            working.formatCodes,
          );
          if (formatsSaved.status !== "ok") {
            await reload();
            setActionError(
              formatsSaved.status === "not_open_yet" ? BOARD_NOT_OPEN_YET : formatsSaved.message,
            );
            return false;
          }
        }
        await reload();
        return true;
      } finally {
        savingRef.current = false;
        setBusy(false);
      }
    },
    [baseline, expressBlocked, reload, working],
  );

  /**
   * Leaving with unsaved words saves them.
   *
   * A shop that types a price and taps through to the preview is not asking to
   * throw the price away, and finding ₱0.00 on the other side reads as GRIDGO
   * losing it. Every route out of this screen goes through here first.
   */
  const persistThen = useCallback(
    async (go: () => void) => {
      if (dirtyRef.current && !savingRef.current) {
        if (!(await persist())) return;
      }
      go();
    },
    [persist],
  );

  /** Put it up, after the photo policies if this submission has not passed them. */
  async function putOnBoard() {
    if (!listing) return;
    const policy = await ensurePhotoPolicy(listing, "submit");
    if (policy === "check_photos") {
      void persistThen(() => router.push({ pathname: "/shop/[id]/photos", params: { id: listing.id } }));
      return;
    }
    if (policy !== "confirmed") return;
    if (await persist(true)) endPhotoPolicySubmission(listing.id);
  }

  /**
   * Save, then send it to Operations.
   *
   * A listing no client has seen is put up in the same save — submitting is
   * the shop asking for it to be seen, and Operations' approval is what then
   * shows it. An approved listing's own switch is left where it is.
   */
  async function submit(firstApproval: boolean) {
    if (!listing) return;
    const policy = await ensurePhotoPolicy(listing, "submit");
    if (policy === "check_photos") {
      void persistThen(() => router.push({ pathname: "/shop/[id]/photos", params: { id: listing.id } }));
      return;
    }
    if (policy !== "confirmed") return;
    setNotice(null);
    if (!(await persist(firstApproval ? true : undefined))) return;
    setBusy(true);
    const sent = await submitForReview(listing);
    await reload();
    setBusy(false);
    if (sent.status !== "ok") {
      setActionError(sent.status === "not_open_yet" ? BOARD_NOT_OPEN_YET : sent.message);
      return;
    }
    endPhotoPolicySubmission(listing.id);
    setNotice(SUBMITTED_NOTICE);
  }

  async function takeOff() {
    if (!listing) return;
    const confirmed = await askConfirm(
      {
        question: `Take “${listing.name}” off the board?`,
        consequence:
          "Clients stop seeing it straight away. Nothing you have written is lost, and you can put it back up any time.",
        confirmLabel: "Take it off",
        cancelLabel: "Leave it up",
        destructive: true,
      },
      "/shop/confirm",
    );
    if (confirmed) await persist(false);
  }

  async function remove() {
    if (!listing) return;
    const confirmed = await askConfirm(
      {
        question: `Remove “${listing.name}” from your shop?`,
        consequence:
          "It comes off your board and its samples, steps and prices go with it. A listing a client has already ordered from is kept for that job's history instead.",
        confirmLabel: "Remove it",
        cancelLabel: "Keep it",
        destructive: true,
      },
      "/shop/confirm",
    );
    if (!confirmed) return;

    setBusy(true);
    setActionError(null);
    setNotice(null);
    const result = await removeListing(listing);

    if (result.status === "ok") {
      dirtyRef.current = false;
      useListingWizard.getState().forget(listing.id);
      if (result.value === "deleted") {
        // Leave the wait up until this screen is gone. Clearing it and
        // popping in the same moment crashed the project on Android.
        router.back();
        return;
      }
      // GRIDGO kept it because a job already used it. Saying "removed" and
      // sending the shop back to a board it is still on would be the lie.
      setNotice(ARCHIVED_SENTENCE);
      await reload();
      setBusy(false);
      return;
    }
    setBusy(false);
    setActionError(
      result.status === "not_open_yet" ? BOARD_NOT_OPEN_YET : result.message,
    );
  }

  if (!id) {
    return (
      <View className="gg-screen gg-page justify-center">
        <EmptyState
          title="This listing could not be opened"
          body="GRIDGO was not told which listing to open. Go back to your board and tap it again."
          actionLabel="Back to your board"
          onAction={() => router.back()}
        />
      </View>
    );
  }

  // A screen on its way out keeps its header as it is: retitling it in the same turn as the
  // replace crashed Android (react-native-screens asserts on a header whose screen has already
  // left the stack; production switch-on, 11 Dec 2026). So the hand-over draws the placeholder.
  if ((loading && !listing) || handingOver) {
    return (
      <View
        className="gg-screen gg-page pt-4"
        accessibilityRole="progressbar"
        accessibilityLabel="Loading this listing"
      >
        <SkeletonBlock className="h-7 w-2/3" />
        <View className="mt-6 gap-4">
          <SkeletonBlock className="h-40 w-full rounded-card" />
          <SkeletonBlock className="h-12 w-full rounded-field" />
          <SkeletonBlock className="h-24 w-full rounded-field" />
        </View>
      </View>
    );
  }

  if (notOpenYet) {
    return (
      <View className="gg-screen gg-page justify-center">
        <EmptyState
          title="Your board is not open yet"
          body={BOARD_NOT_OPEN_YET}
          actionLabel="Check again"
          onAction={() => void reload()}
        />
      </View>
    );
  }

  if (!listing || !working || !merged || !context || !standing || !foot) {
    return (
      <View className="gg-screen gg-page justify-center">
        <EmptyState
          title="This listing did not load"
          body={
            error ??
            "GRIDGO did not answer for this listing. Check this phone's connection and try again."
          }
          actionLabel="Try again"
          onAction={() => void reload()}
        />
      </View>
    );
  }

  const category = catalog
    ? (catalog.categories.find((entry) =>
        entry.covers.some((cover) => cover.code === listing.subcategoryCode),
      ) ??
      catalog.categories.find(
        (entry) =>
          entry.code ===
          resolveCategoryCode(
            catalog,
            services.find((line) => line.id === listing.serviceLineId)?.categoryCode ?? "",
          ),
      ) ??
      null)
    : null;
  const productionTime = shownProductionTime(listing, working, context.inheritedTurnaround);
  const priceField = (
    <MoneyField
      value={working.price}
      onChange={(value) => setDraft({ ...working, price: value })}
      accessibilityLabel="Your price"
    />
  );

  return (
    <View className="gg-screen">
      {/*
        The listing's own name in the header. "Listing" told a shop with eleven
        of them nothing at all, and the name is already the first thing it
        looked for. Nothing else is drawn up there — the platform's own controls
        share that bar.
      */}
      <Stack.Screen options={{ title: merged.name || "Untitled listing" }} />

      <FormScrollView
        contentClassName="gg-page pb-10 pt-4"
        bottomOffset={spacing.xxl}
        scrollRef={scrollRef}
      >
        <View className="gap-2">
          <Text className="text-body-lg font-medium text-text-primary">{priceLine(merged)}</Text>
          <ListingStandingPanel standing={standing} />
          {notice ? (
            <View className="gg-panel">
              <Text className="text-body text-text-secondary">{notice}</Text>
            </View>
          ) : null}
          {error ? <ErrorNotice message={listingRefreshFailed(error)} onRetry={() => void reload()} /> : null}
          <ProductionTimeCheckJump
            listing={listing}
            onCheck={() =>
              scrollRef.current?.scrollTo({
                y: Math.max(0, productionY.current - spacing.xl),
                animated: !reduceMotion,
              })
            }
          />
        </View>

        {/* 1. Samples */}
        <Section
          title="SAMPLE PHOTOS"
          hint={
            listing.photos.length
              ? "The first one is what clients see on your board."
              : "A listing cannot go on the board without one."
          }
        >
          <SampleStrip
            listing={listing}
            onRemove={(fileId) => {
              void (async () => {
                const confirmed = await askConfirm(
                  {
                    question: `Take this sample off “${listing.name || "this listing"}”?`,
                    consequence:
                      "It will no longer appear on this listing. You can add another sample afterwards.",
                    confirmLabel: "Remove",
                    cancelLabel: "Keep it",
                    destructive: true,
                  },
                  "/shop/confirm",
                );
                if (!confirmed) return;
                await run(async () => removePhoto(listing, fileId));
              })();
            }}
          />
          <DestinationRow
            title={listing.photos.length ? "Edit photos" : "Add a sample photo"}
            detail={`${listing.photos.length} of ${LISTING_CAPS.photos} used.`}
            onPress={() =>
              void persistThen(() =>
                router.push({ pathname: "/shop/[id]/photos", params: { id } }),
              )
            }
          />
        </Section>

        {/* 2. What it is */}
        <Section title="WHAT IT IS">
          <TextField
            value={working.name}
            onChange={(value) =>
              setDraft({ ...working, name: value.slice(0, LISTING_CAPS.nameChars) })
            }
            placeholder="Tarpaulin, 13oz"
            accessibilityLabel="Listing name"
            kind="text"
          />
          <NoteField
            value={working.description}
            onChange={(value) => setDraft({ ...working, description: value })}
            placeholder="What a client gets, in your own words."
            accessibilityLabel="What this listing is"
            maxLength={LISTING_CAPS.descriptionChars}
          />
          {category && category.covers.length > 1 ? (
            <View className="gap-2">
              <Text className="text-caption text-text-muted">
                Filed under {category.name}. You can move it within that category, not out of it.
              </Text>
              <OptionList
                options={category.covers.map((cover) => ({
                  value: cover.code,
                  label: cover.name,
                  detail: cover.examples,
                }))}
                value={working.subcategoryCode}
                onChange={(value) =>
                  setDraft({
                    ...working,
                    subcategoryCode: value,
                    printerMaxWidthFeet: needsPrinterCap(value)
                      ? working.printerMaxWidthFeet
                      : null,
                  })
                }
                accessibilityLabel="What kind of work this listing is"
              />
            </View>
          ) : (
            <Text className="text-caption text-text-muted">
              {subcategoryName(catalog, merged.subcategoryCode)}
            </Text>
          )}
          {needsPrinterCap(working.subcategoryCode) ? (
            <PrinterCapField
              value={working.printerMaxWidthFeet}
              onChange={(value) => setDraft({ ...working, printerMaxWidthFeet: value })}
            />
          ) : null}
        </Section>

        {/* 3. Price */}
        <TourTarget step="listing.price" onLayout={(y) => placeSection("listing.price", y)} className="mt-8">
          <Section
            spaced={false}
            title="PRICE"
            hint="Your own asking price. What GRIDGO charges the client on top is not yours to set."
          >
            {/*
              Six ways to sell something, as a list rather than a segmented row:
              the labels are too long to sit side by side, and the choice decides
              which questions a client is asked, so it is worth reading properly.
            */}
            <OptionList
              options={PRICING_UNITS.map((unit) => ({
                value: unit,
                label: unitChoiceLabel(unit),
                hint: unitHint(unit),
              }))}
              value={working.pricingUnit}
              onChange={(value) =>
                setDraft({
                  ...working,
                  pricingUnit: value,
                  measureUnit: measureUnitFor(value, working.measureUnit),
                  packageQty: packageQtyFor(value, working.packageQty),
                })
              }
              accessibilityLabel="How this listing is priced"
            />
            {/*
              A per-page listing is priced the same every page or by colour;
              by colour, the one price field gives way to the tier table.
            */}
            {pagePricingApplies(working) ? (
              <PagePricingField
                working={working}
                onChange={setDraft}
                sizeLabels={paperChoices(listing)}
                askLayouts={!listing.printLayouts.length}
                layoutsNote={printLayoutsNote({
                  layouts: working.printLayouts,
                  changed: !samePrintLayouts(working.printLayouts, listing.printLayouts),
                  hasApprovedVersion: !awaitsFirstApproval(listing),
                  pendingReview: listing.reviewStatus === "pending",
                })}
                priceField={priceField}
                disabled={busy}
              />
            ) : (
              priceField
            )}

            {working.pricingUnit === "per_package" ? (
              <View className="gap-2">
                <Text className="text-caption text-text-muted">How many pieces in a pack</Text>
                <Stepper
                  value={working.packageQty ?? 100}
                  onChange={(value) => setDraft({ ...working, packageQty: value })}
                  min={2}
                  max={CATALOG_COUNT_MAX}
                  step={PACK_STEP}
                  unit="pieces"
                  accessibilityLabel="Pieces in a pack"
                />
              </View>
            ) : null}

            {needsMeasure(working.pricingUnit) ? (
              <View className="gap-2">
                <Text className="text-caption text-text-muted">What you measure in</Text>
                <SegmentedControl
                  options={MEASURE_UNITS.map((unit) => ({ value: unit, label: unit }))}
                  value={working.measureUnit ?? "ft"}
                  onChange={(value) => setDraft({ ...working, measureUnit: value })}
                  accessibilityLabel="Measurement unit"
                />
              </View>
            ) : null}

            {/*
              The smallest job worth setting up. Waste is the same on a small one,
              and without this a shop is underpaid on every one of them.
            */}
            {measurementKind(working.pricingUnit) === "area" ? (
              <View className="gap-2">
                <Text className="text-caption text-text-muted">
                  Smallest size you charge for — optional
                </Text>
                <View className="flex-row gap-3">
                  <View className="flex-1">
                    <Stepper
                      value={working.minimumWidth ?? 0}
                      onChange={(value) => setDraft({ ...working, minimumWidth: value || null })}
                      min={0}
                      max={100}
                      step={1}
                      unit={`${working.measureUnit ?? "ft"} wide`}
                      accessibilityLabel="Smallest billable width"
                    />
                  </View>
                  <View className="flex-1">
                    <Stepper
                      value={working.minimumHeight ?? 0}
                      onChange={(value) => setDraft({ ...working, minimumHeight: value || null })}
                      min={0}
                      max={100}
                      step={1}
                      unit={`${working.measureUnit ?? "ft"} tall`}
                      accessibilityLabel="Smallest billable height"
                    />
                  </View>
                </View>
              </View>
            ) : null}

            {measurementKind(working.pricingUnit) === "length" ? (
              <View className="gap-2">
                <Text className="text-caption text-text-muted">
                  Shortest you charge for — optional
                </Text>
                <Stepper
                  value={working.minimumLength ?? 0}
                  onChange={(value) => setDraft({ ...working, minimumLength: value || null })}
                  min={0}
                  max={100}
                  step={1}
                  unit={working.measureUnit ?? "ft"}
                  accessibilityLabel="Shortest billable length"
                />
              </View>
            ) : null}

            {/* A colour price is the whole sheet rate: bulk breaks are not applied on top. */}
            {asksQuantity(working.pricingUnit) && !colourOn(working) ? (
              <PriceTierEditor
                tiers={working.priceTiers}
                unitLabel={unitLine(merged)}
                onChange={(next) => setDraft({ ...working, priceTiers: next })}
              />
            ) : null}

            {asksQuantity(working.pricingUnit) ? (
              <View className="gap-2">
                <Text className="text-caption text-text-muted">
                  Least you will run — optional
                </Text>
                <Stepper
                  value={working.minimumOrderQuantity ?? 0}
                  onChange={(value) => setDraft({ ...working, minimumOrderQuantity: value || null })}
                  min={0}
                  max={CATALOG_COUNT_MAX}
                  step={1}
                  unit={working.minimumOrderQuantity ? "minimum" : "no minimum"}
                  accessibilityLabel="Smallest order you will take"
                />
              </View>
            ) : null}
          </Section>
        </TourTarget>

        {/*
          A paid sample before the full run. Saved with the listing, but live
          at once — GRIDGO does not review it — so it says so. Absent from a
          GRIDGO without Sample First.
        */}
        {working.sampleAvailable != null ? (
          <Section title="PAID SAMPLE" hint={SAMPLE_SECTION_HINT}>
            <SampleOfferField
              working={working}
              onChange={setDraft}
              holdDays={sampleHoldDays}
              disabled={busy}
            />
          </Section>
        ) : null}

        {showExpressSwitch(working) || showPlanExpressSwitch({ ...working, pricedByColour: colourOn(working) }) ? (
          <View
            onLayout={(event) => {
              if (params.focus !== "express" || focusedExpress.current) return;
              focusedExpress.current = true;
              scrollRef.current?.scrollTo({ y: event.nativeEvent.layout.y, animated: false });
            }}
          >
            <Section title="EXPRESS">
              <ExpressField
                listing={listing}
                working={working}
                pending={expressPending}
                disabled={busy}
                error={expressError}
                onChange={(next) => void saveExpress(next)}
                onLayoutsChange={(printLayouts) => {
                  setExpressError(null);
                  setDraft({ ...working, printLayouts });
                }}
                planProblem={planHold}
                onPlanPricesChange={(expressPlanPrices) => {
                  setExpressError(null);
                  setDraft({ ...working, expressPlanPrices });
                }}
              />
            </Section>
          </View>
        ) : null}

        {/* 4. Production time */}
        <View onLayout={(event) => (productionY.current = event.nativeEvent.layout.y)}>
          <FinishingLink listing={listing} disabled={busy} dirty={dirty} />
          <Section
            title="PRODUCTION TIME"
            hint="Counted on your shop's open hours. Changing it moves only the dates of new orders."
          >
            <ProductionTimeSection
              listing={listing}
              unitLabel={unitLine(merged)}
              held={shownProductionTime(listing, { productionTime: null }, context.inheritedTurnaround)}
              choice={productionTime}
              touched={working.productionTime != null}
              onChange={(choice) => setDraft(withProductionWindow(working, choice))}
              // "Keep 1 working day" saves the time GRIDGO holds, which clears
              // the reminder; only while nothing else is waiting to save.
              onKeep={
                dirty || !baseline
                  ? undefined
                  : async (held) => {
                      await run(() => saveListing(baseline, { productionTime: productionTimeBody(held) }));
                    }
              }
              speedTiers={working.speedTiers}
              onSpeedTiersChange={(next) => setDraft({ ...working, speedTiers: next })}
              disabled={busy}
              // "Use for all my listings" saves this screen's own changes first,
              // so the listing's version is current when every listing is sent.
              beforeApply={async () => (dirtyRef.current && !savingRef.current ? persist() : true)}
              // Edits made while every listing was being changed stay; whatever
              // GRIDGO changed under them (a newer price) is taken as it is.
              afterApply={async () => {
                const fresh = await reload();
                if (fresh) storeEdits((current) => rebaseEdits(current, fresh));
              }}
            />
          </Section>
        </View>

        {/* 5. Steps */}
        <TourTarget step="listing.options" onLayout={(y) => placeSection("listing.options", y)} className="mt-8">
          <Section
            spaced={false}
            title="WHAT A CLIENT PICKS"
            hint="In this order, the way they will see it. Each one saves as you add it."
          >
            {specs(merged).map((group, index) => (
              <SpecGroupEditor
                key={group.id}
                group={group}
                step={index + 1}
                busy={busy}
                onSetRequired={(required) => {
                  void run(async () => saveGroup(listing, group, { required }));
                }}
                onAddOption={(label, minor, multiplier) =>
                  run(async () =>
                    addOption(group, {
                      label,
                      priceModifierMinor: minor,
                      priceMultiplierBps: multiplier,
                    }),
                  )
                }
                onRemoveOption={(optionId) => {
                  void run(async () => removeOption(group, optionId));
                }}
                onRemoveGroup={() => {
                  void run(async () => removeGroup(listing, group));
                }}
              />
            ))}
            {merged.groups.length < LISTING_CAPS.specGroups ? (
              <AddGroupButton
                kind="spec"
                busy={busy}
                onAdd={(input) =>
                  run(async () =>
                    addGroup(listing, {
                      name: input.name,
                      kind: "spec",
                      required: true,
                      firstOption: input.firstOption,
                    }),
                  )
                }
              />
            ) : (
              <Text className="text-caption text-text-muted">
                That is all six steps and add-ons. Remove one before adding another.
              </Text>
            )}
          </Section>
        </TourTarget>

        {/* 6. Add-ons */}
        <Section
          title="ADD-ONS"
          hint="Priced extras a client can add. Rush, grommets, lamination."
        >
          {addOns(merged).map((group) => (
            <SpecGroupEditor
              key={group.id}
              group={group}
              step={null}
              busy={busy}
              onSetRequired={() => undefined}
              onAddOption={(label, minor, multiplier) =>
                run(async () =>
                  addOption(group, {
                    label,
                    priceModifierMinor: minor,
                    priceMultiplierBps: multiplier,
                  }),
                )
              }
              onRemoveOption={(optionId) => {
                void run(async () => removeOption(group, optionId));
              }}
              onRemoveGroup={() => {
                void run(async () => removeGroup(listing, group));
              }}
            />
          ))}
          {merged.groups.length < LISTING_CAPS.specGroups ? (
            <AddGroupButton
              kind="addon"
              busy={busy}
              onAdd={(input) =>
                run(async () =>
                  addGroup(listing, {
                    name: input.name,
                    kind: "addon",
                    required: false,
                    firstOption: input.firstOption,
                  }),
                )
              }
            />
          ) : null}
        </Section>

        {/* 7. Before they order */}
        <Section
          title="BEFORE THEY ORDER"
          hint="What a client should do before sending work. Numbered — they read it in order."
        >
          {!prepStepsOpen ? (
            <View className="gg-panel gap-2">
              <Text className="text-body text-text-secondary">{PREP_STEPS_NOT_OPEN_YET}</Text>
              <SecondaryButton label="Check again" onPress={() => void reload()} />
            </View>
          ) : (
            <>
              {prepSteps.map((step, index) => (
                <PrepStepRow
                  key={step.id}
                  step={step}
                  position={index + 1}
                  busy={busy}
                  onRemove={() => {
                    void run(async () => removePrepStep(listing, step.id));
                  }}
                  onMoveUp={
                    index === 0
                      ? undefined
                      : () => {
                          void run(
                            async () => reorderPrepSteps(listing, swap(prepSteps, index, index - 1)),
                            PREP_STEPS_NOT_OPEN_YET,
                          );
                        }
                  }
                  onMoveDown={
                    index === prepSteps.length - 1
                      ? undefined
                      : () => {
                          void run(
                            async () => reorderPrepSteps(listing, swap(prepSteps, index, index + 1)),
                            PREP_STEPS_NOT_OPEN_YET,
                          );
                        }
                  }
                />
              ))}
              {prepSteps.length === 0 ? (
                <Text className="text-body text-text-secondary">
                  Nothing yet. On specialised work this is where a job is won or lost — flatten
                  the art, outline the fonts, export the 3MF at the right scale.
                </Text>
              ) : null}
              {prepSteps.length < LISTING_CAPS.prepSteps ? (
                <AddPrepStepButton
                  busy={busy}
                  onAdd={(input) =>
                    run(
                      async () => addPrepStep(listing, prepSteps, input),
                      PREP_STEPS_NOT_OPEN_YET,
                    )
                  }
                />
              ) : (
                <Text className="text-caption text-text-muted">
                  That is all eight steps. Remove one before adding another.
                </Text>
              )}
            </>
          )}
        </Section>

        {/* 8. Artwork */}
        <Section
          title="ARTWORK YOU ACCEPT"
          hint="What a client may send you for this listing."
        >
          <SegmentedControl
            options={[
              { value: "inherit", label: "Same as your category" },
              { value: "override", label: "Just this listing" },
            ]}
            value={working.fileFormatMode}
            onChange={(value) => setDraft({ ...working, fileFormatMode: value })}
            accessibilityLabel="Which artwork this listing accepts"
          />
          {working.fileFormatMode === "override" ? (
            <View className="gap-5">
              <View className="gap-2">
                <Text className="text-caption text-text-muted">Files they upload</Text>
                <ChipMultiSelect
                  options={uploadedFileOptions(formats, working.formatCodes).map((format) => ({
                    value: format.code,
                    label: format.name,
                  }))}
                  selected={working.formatCodes}
                  onToggle={(code) => setDraft({ ...working, formatCodes: toggle(working.formatCodes, code) })}
                  accessibilityLabel="Files this listing accepts"
                  trailing={
                    <FormatPlusField
                      formats={formats}
                      selected={working.formatCodes}
                      onSelect={(code) =>
                        setDraft({
                          ...working,
                          formatCodes: working.formatCodes.includes(code)
                            ? working.formatCodes
                            : [...working.formatCodes, code],
                        })
                      }
                      disabled={busy}
                    />
                  }
                />
              </View>
              <View className="gap-2">
                <View className="flex-row items-center gap-2">
                  <LinkGlyph />
                  <Text className="text-caption text-text-muted">Links you accept</Text>
                </View>
                <ChipMultiSelect
                  options={linkFileOptions(formats).map((format) => ({
                    value: format.code,
                    label: format.name,
                    accessibilityLabel: linkFormatInvitation(format.code, formats),
                  }))}
                  selected={working.formatCodes}
                  onToggle={(code) => setDraft({ ...working, formatCodes: toggle(working.formatCodes, code) })}
                  accessibilityLabel="Links this listing accepts"
                />
                <Text className="text-caption text-text-muted">
                  Tick Canva and a client can paste a Canva link on this listing instead of
                  exporting a file.
                </Text>
              </View>
            </View>
          ) : (
            <Text className="text-caption text-text-muted">
              {context.inheritedFormatCodes.length
                ? context.inheritedFormatCodes.map((code) => fileFormatName(code, formats)).join(", ")
                : "Your category has no artwork set yet. Choose it here, or set it once in Services you offer."}
            </Text>
          )}
        </Section>

        {/* 9. Print layouts */}
        <Section title="PRINT LAYOUTS" hint={PRINT_LAYOUTS_HINT}>
          <PrintLayoutField
            value={working.printLayouts}
            onChange={(next) => setDraft({ ...working, printLayouts: next })}
            note={printLayoutsNote({
              layouts: working.printLayouts,
              changed: !samePrintLayouts(working.printLayouts, listing.printLayouts),
              hasApprovedVersion: !awaitsFirstApproval(listing),
              pendingReview: listing.reviewStatus === "pending",
            })}
            disabled={busy}
          />
        </Section>

        {/* 10. On the board */}
        <Section title="ON THE BOARD">
          <Text className="text-body text-text-secondary">
            {boardSentence(merged, standing.kind === "suspended", verdict, approved)}
          </Text>
          {verdictSteps.length ? (
            /*
              GRIDGO's own list, in its words, for the listing as saved. A step
              fixed on this screen gets no button — the field is right above —
              and one fixed elsewhere (photos, a service line, approval) opens it.
            */
            <View className="gg-panel gap-3">
              <Text className="text-body font-medium text-text-primary">
                {verdictSteps.length === 1
                  ? "One step before clients can be matched with it"
                  : `${verdictSteps.length} steps before clients can be matched with it`}
              </Text>
              {verdictSteps.map((step, index) => {
                const target = stepTarget(step, { catalogItemId: id ?? undefined });
                const elsewhere =
                  target &&
                  !(typeof target.href === "object" && target.href.pathname === "/shop/[id]");
                return (
                  <View key={`${step.code}-${index}`} className="gap-2">
                    <Text className="text-body text-text-secondary">{step.message}</Text>
                    {elsewhere ? (
                      <View className="flex-row">
                        <SecondaryButton
                          label={target.label}
                          onPress={() => void persistThen(() => router.push(target.href))}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : null}
          {!verdict && blockers.length ? (
            <View className="gg-panel gap-2">
              <Text className="text-body font-medium text-text-primary">
                {blockers.length === 1
                  ? "One thing left before it can go up"
                  : `${blockers.length} things left before it can go up`}
              </Text>
              {blockers.map((blocker) => (
                <Text key={blocker} className="text-body text-text-secondary">
                  {blocker}
                </Text>
              ))}
            </View>
          ) : null}
          {extras.length ? (
            <View className="gg-panel gap-2">
              <Text className="text-body font-medium text-text-primary">
                Worth filling in
              </Text>
              {extras.map((line) => (
                <Text key={line} className="text-body text-text-secondary">
                  {line}
                </Text>
              ))}
            </View>
          ) : null}
          <DestinationRow
            title="See what clients see"
            detail="Your listing the way it reads on a client's phone"
            onPress={() =>
              void persistThen(() =>
                router.push({ pathname: "/shop/[id]/preview", params: { id } }),
              )
            }
          />
        </Section>

        {actionError ? (
          <View className="mt-6">
            <ErrorNotice message={actionError} />
          </View>
        ) : null}

        <View className="mt-10 gap-4">
          {takeOffOffered ? (
            <Pressable
              onPress={() => void takeOff()}
              disabled={busy}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
              hitSlop={8}
              className="min-h-11 justify-center self-start"
            >
              <Text className="text-button text-error">Take it off the board</Text>
            </Pressable>
          ) : null}
          <DangerButton label="Remove this listing" disabled={busy} onPress={() => void remove()} />
        </View>
      </FormScrollView>

      {/*
        The foot stays put because the two things a shop does here — keep
        working, or put it up — must be reachable from any section without
        scrolling to the end of a long form. The inset is the platform's
        keep-out zone and the padding is breathing room, so they stack.
      */}
      <View
        className="gg-page border-t border-outline bg-surface pt-3"
        style={{ paddingBottom: insets.bottom + spacing.md }}
      >
        {foot.kind === "taken_down" ? (
          <View className="gap-3">
            <Text className="text-caption text-text-muted">
              Your changes still save while GRIDGO has it taken down.
            </Text>
            {dirty || busy ? (
              <SecondaryButton
                label={busy ? "Saving…" : "Save changes"}
                disabled={busy || expressBlocked}
                onPress={() => void persist()}
              />
            ) : (
              <SavedNote />
            )}
          </View>
        ) : foot.kind === "submit" ? (
          <View className="gap-3">
            <PrimaryButton
              label={busy ? "Sending…" : "Submit for review"}
              disabled={busy || foot.blocker != null || expressBlocked}
              onPress={() => void submit(foot.firstApproval)}
            />
            {foot.blocker ? (
              <Text className="text-caption text-text-muted">{foot.blocker}</Text>
            ) : null}
            {foot.onTheBoard && !foot.firstApproval ? null : dirty || busy ? (
              <SecondaryButton
                label={busy ? "Saving…" : "Save draft"}
                disabled={busy || expressBlocked}
                onPress={() => void persist()}
              />
            ) : (
              <SavedNote />
            )}
          </View>
        ) : foot.kind === "in_review" || foot.kind === "on_board" ? (
          dirty || busy ? (
            <PrimaryButton
              label={busy ? "Saving…" : "Save changes"}
              disabled={busy || expressBlocked}
              onPress={() => void persist()}
            />
          ) : (
            <SavedNote />
          )
        ) : (
          <View className="gap-3">
            {blockers.length ? (
              <StepBeforeBoard step={blockers[0]} />
            ) : (
              <PrimaryButton
                label={busy ? "Saving…" : "Put on the board"}
                disabled={busy || expressBlocked}
                onPress={() => void putOnBoard()}
              />
            )}
            {dirty || busy ? (
              <SecondaryButton
                label={busy ? "Saving…" : "Save draft"}
                disabled={busy || expressBlocked}
                onPress={() => void persist()}
              />
            ) : (
              <SavedNote />
            )}
          </View>
        )}
      </View>

      <BusyOverlay visible={busy} label="Saving your listing…" />
    </View>
  );
}

export { sameDraft } from "@/lib/listingDraft";

/** The ON THE BOARD section's first line: who can see this listing, right now. */
function boardSentence(
  listing: Listing,
  takenDown: boolean,
  verdict: { ready: boolean } | null,
  shopApproved: boolean,
): string {
  if (takenDown) return "Taken down by GRIDGO. Clients cannot see it, and only GRIDGO can put it back.";
  if (awaitsFirstApproval(listing)) {
    return "No client has seen it yet. It reaches clients once Operations approves it.";
  }
  if (verdict?.ready) return "Clients can be matched with this listing now.";
  if (!listing.onTheBoard) return "Hidden by you. Only your shop can see it.";
  if (verdict) return "It is up, but clients cannot be matched with it yet.";
  return shopApproved
    ? "Clients can see this listing now."
    : "It is up. Clients see it as soon as Operations approves your shop.";
}

function LinkGlyph() {
  const colors = useThemeColors();
  return <Link2 size={13} color={colors.textMuted} strokeWidth={2} />;
}

function toggle(codes: string[], code: string): string[] {
  return codes.includes(code) ? codes.filter((entry) => entry !== code) : [...codes, code];
}

/** Two entries traded, leaving the array they came from alone. */
function swap<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/**
 * Nothing to save, said as a fact rather than drawn as a button that cannot be
 * pressed (UX review S-09). It keeps a button's height so the foot does not
 * jump when an edit brings Save back.
 */
function SavedNote() {
  const colors = useThemeColors();
  return (
    <View className="h-11 flex-row items-center justify-center gap-2" accessibilityLiveRegion="polite">
      <CircleCheck size={18} color={colors.success} strokeWidth={2} aria-hidden />
      <Text className="text-body text-text-secondary">All changes saved</Text>
    </View>
  );
}

/**
 * What still stands between a hidden listing and the board, in place of a
 * yellow "Put on the board" that cannot be pressed: a disabled yellow button
 * is not a state, and it read as a muddy block. The action comes back as soon
 * as the step is done.
 */
function StepBeforeBoard({ step }: { step: string }) {
  const colors = useThemeColors();
  return (
    <View className="min-h-11 flex-row items-center gap-3" testID="step-before-board">
      <CircleDashed size={20} color={colors.textSecondary} strokeWidth={2} aria-hidden />
      <Text className="min-w-0 flex-1 text-body text-text-primary">{step}</Text>
    </View>
  );
}
