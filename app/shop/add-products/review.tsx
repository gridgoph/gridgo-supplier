import { useEffect, useRef } from "react";
import { usePreventRemove } from "expo-router/react-navigation";
import { ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddProductsProgress } from "@/components/addProducts/AddProductsProgress";
import { ExpressReadyChips, ReviewSummaryCard, StaleListingPanel } from "@/components/addProducts/ReviewControls";
import { ErrorNotice } from "@/components/ErrorNotice";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { spacing } from "@/constants/theme";
import { useAddProductsStep } from "@/hooks/useAddProductsStep";
import { ADD_PRODUCTS_COPY, resolvePriceSequence } from "@/lib/addProducts";
import { defaultServiceDraft, serviceShortName } from "@/lib/addProductsPricing";
import {
  chosenExpressReady,
  expressReadyChoices,
  refusalDismissCount,
  regularCards,
  reviewGoLiveLine,
  savableSequence,
  servicesWithoutPrices,
  staleHeadline,
  summaryRow,
  unshownPricesLine,
  visitGoesLiveAtSave,
} from "@/lib/addProductsSave";
import {
  askLeaveVisit,
  staleNoticeOpen,
  useAddProducts,
  useAllPicked,
  useShownFiles,
  useVisitField,
} from "@/store/addProducts";
import { useHomePrinter } from "@/store/homePrinter";

const COPY = ADD_PRODUCTS_COPY.review;
const STALE = ADD_PRODUCTS_COPY.stale;
const NO_DRAFTS = {};
const NO_NOTICES: never[] = [];

/**
 * Add products: "Review and go live" (gridgo-supplier#347, PR A3; reference
 * image 5). Express ready times for Document printing and Plans, what will go
 * live counted from exactly what is sent, and the visit's one save. A refusal
 * takes the shop to the step GRIDGO names; a listing that moved on is re-read
 * and what changed is shown here, with every entry kept.
 */
export default function AddProductsReviewScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ category?: string; services?: string }>();
  const { ready, liveGen, catalogue, loadStatus, loadError, retry } = useAddProductsStep();
  const allPicked = useAllPicked();
  const editSaved = useVisitField((s) => s.editSaved, false);
  const drafts = useVisitField((s) => s.drafts, NO_DRAFTS);
  const autoApprove = useVisitField((s) => s.autoApprove, false);
  const lines = useVisitField((s) => s.lines, null);
  const saving = useVisitField((s) => s.saving, false);
  const saveError = useVisitField((s) => s.saveError, null);
  const refusal = useVisitField((s) => s.refusal, null);
  const staleNotices = useVisitField((s) => s.staleNotices, NO_NOTICES);
  const uncertain = useVisitField((s) => s.uncertain !== null, false);
  const checking = useVisitField((s) => s.checking, false);
  const setExpressReadyTime = useAddProducts((s) => s.setExpressReadyTime);
  const leaving = useVisitField((s) => s.leaving, null);
  const home = useHomePrinter((s) => s.home);
  // Read only once the switch is proved on: entered cold with it off, Review reads nothing.
  useEffect(() => {
    if (ready && home === null) void useHomePrinter.getState().load();
  }, [ready, home]);
  // Nothing leaves Review while the save is out. While its outcome is unknown the visit is
  // frozen: back would open screens that can change the draft, so it is the whole flow that
  // goes, through the visit's one leave question (review C1/B3).
  usePreventRemove((saving || checking || uncertain) && !leaving, () => {
    if (saving || checking) return;
    void askLeaveVisit("flow");
  });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const sequence = ready
    ? resolvePriceSequence(
        catalogue,
        {
          category: typeof params.category === "string" ? params.category : undefined,
          services: typeof params.services === "string" ? params.services : undefined,
        },
        allPicked,
        editSaved,
      )
    : [];
  const files = useShownFiles(sequence);
  const draftOf = (id: string) => {
    const service = sequence.find((s) => s.id === id)!;
    return (drafts as Record<string, ReturnType<typeof defaultServiceDraft>>)[id] ?? defaultServiceDraft(service);
  };
  const express = sequence.filter((service) => service.express && expressReadyChoices(service).length);
  const rows = sequence.map((service) => summaryRow(service, draftOf(service.id), catalogue?.readyTimes ?? []));
  const expressRows = rows.filter((row) => row.express);
  const cards = catalogue ? regularCards(sequence, catalogue, rows) : [];
  // The drawn promise only when every listing in the visit goes live at save; otherwise
  // "GRIDGO checks this before clients can order." (CEO answer of 7 December 2026, Q4).
  const goLiveLine = reviewGoLiveLine(
    Boolean(
      catalogue &&
        visitGoesLiveAtSave({
          sequence,
          catalogue,
          lines,
          autoApprove,
          drafts: drafts as Record<string, ReturnType<typeof defaultServiceDraft>>,
          homePrinter: home === null ? null : home !== false,
          files,
        }),
    ),
  );
  const liveAtSave = goLiveLine === COPY.liveOnSave;
  // Only listings in this route speak or hold the save; an unticked one's notice waits for it (review C2).
  // Saved prices the table can no longer show: that service waits for GRIDGO support, the rest still save (review of #364, 3).
  // Save is decided from the services that will be sent, so one held out never hides it for the others.
  const savable = savableSequence(sequence, drafts as Record<string, ReturnType<typeof defaultServiceDraft>>);
  const notices = staleNotices.filter((notice) => savable.some((s) => s.id === notice.serviceId));
  const unpriced = servicesWithoutPrices(savable, drafts as Record<string, ReturnType<typeof defaultServiceDraft>>);
  const unshown = sequence.flatMap((service) => {
    const line = unshownPricesLine(service, draftOf(service.id));
    return line ? [{ id: service.id, line }] : [];
  });
  const blocked = staleNoticeOpen(staleNotices, savable) || unpriced.length > 0 || uncertain || !savable.length;

  /** Back to one service's own prices page. */
  function openPrices(serviceId: string) {
    const index = sequence.findIndex((s) => s.id === serviceId);
    const count = refusalDismissCount({
      step: "prices",
      serviceIndex: index >= 0 ? index : null,
      routeLength: sequence.length,
      express: Boolean(index >= 0 && sequence[index].express),
    });
    if (count > 0) router.dismiss(count);
  }

  async function save() {
    // A confirmed save is routed by the flow's first screen, whether or not Review is still up (review B3).
    const outcome = await useAddProducts.getState().saveVisit(liveGen, sequence);
    if (!mounted.current || outcome !== "refused") return;
    const named = useAddProducts.getState().refusal;
    if (!named) return;
    const index = named.serviceId ? sequence.findIndex((s) => s.id === named.serviceId) : -1;
    const count = refusalDismissCount({
      step: named.step,
      serviceIndex: index >= 0 ? index : null,
      routeLength: sequence.length,
      express: Boolean(index >= 0 && sequence[index].express),
    });
    if (count > 0) router.dismiss(count);
  }

  return (
    <View className="gg-screen">
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.lg }}>
        <View className="gg-page gap-4 pt-4">
          <View className="gap-2">
            <AddProductsProgress step={3} label={COPY.progress} />
            {ready && express.length ? (
              <View className="gap-1">
                <Text className="text-h1 text-text-primary">{COPY.title}</Text>
                <Text className="text-body text-text-secondary">{COPY.lede}</Text>
              </View>
            ) : null}
          </View>

          {!ready && loadStatus !== "failed" ? (
            <View className="gap-3" testID="add-products-loading">
              <SkeletonBlock className="h-56 w-full rounded-card" />
            </View>
          ) : null}
          {!ready && loadStatus === "failed" && loadError ? <ErrorNotice message={loadError} onRetry={retry} /> : null}

          {express.map((service) => (
            <ExpressReadyChips
              key={service.id}
              serviceId={service.id}
              name={serviceShortName(service)}
              choices={expressReadyChoices(service)}
              selected={chosenExpressReady(service, draftOf(service.id))}
              error={
                refusal?.step === "ready_time" && refusal.serviceId === service.id
                  ? refusal.message
                  : draftOf(service.id).readyNeedsChoice
                    ? COPY.chooseReady
                    : null
              }
              onSelect={(value) => setExpressReadyTime(service, value)}
            />
          ))}

          {notices.map((notice) => {
            const service = sequence.find((s) => s.id === notice.serviceId)!;
            return (
              <StaleListingPanel
                key={notice.serviceId}
                headline={staleHeadline(serviceShortName(service))}
                taken={notice.taken}
                listingLine={notice.listing === "gone" ? STALE.gone : notice.listing === "replaced" ? STALE.replaced : null}
                acknowledged={notice.acknowledged}
                acknowledgeLabel={STALE.acknowledge}
                onAcknowledge={() => useAddProducts.getState().acknowledgeListingChange(notice.serviceId)}
                conflictsLead={STALE.conflictsLead}
                conflicts={notice.conflicts}
                choices={notice.choices}
                keepLabel={STALE.keepMine}
                takeLabel={STALE.takeTheirs}
                onChoose={(id, choice) => useAddProducts.getState().resolveConflict(service, id, choice)}
              />
            );
          })}

          {unpriced.map((service) => (
            <View key={service.id} testID={`review-unpriced-${service.id}`}>
              <ErrorNotice
                message={`${serviceShortName(service)}: ${COPY.noPrices}`}
                onRetry={() => openPrices(service.id)}
                retryLabel={COPY.addPrices}
              />
            </View>
          ))}

          {unshown.map((entry) => (
            <View key={entry.id} testID={`review-unshown-${entry.id}`}>
              <ErrorNotice message={entry.line} />
            </View>
          ))}

          {/* A save whose outcome is unknown: the one action reads GRIDGO again and never sends (review C1). */}
          {saveError ? (
            <ErrorNotice
              message={saveError}
              announce
              onRetry={uncertain && !checking ? () => void useAddProducts.getState().recheckSave(liveGen, sequence) : undefined}
              retryLabel={COPY.checkSaveAgain}
            />
          ) : null}
          {refusal && refusal.serviceId === null && refusal.step !== "files" ? (
            <ErrorNotice message={refusal.message} announce />
          ) : null}

          {ready && expressRows.length ? (
            <ReviewSummaryCard
              heading={COPY.expressCard}
              rows={expressRows}
              promise={goLiveLine}
              promiseKept={liveAtSave}
              footnote={COPY.editLater}
              testID="review-express"
            />
          ) : null}
          {ready
            ? cards.map((card, index) => (
                <ReviewSummaryCard
                  key={card.categoryCode}
                  heading={card.heading}
                  rows={card.rows}
                  // Said once for the visit: under the Express card, else under the first card.
                  promise={!expressRows.length && index === 0 ? goLiveLine : null}
                  promiseKept={liveAtSave}
                  // The CEO kept "Change prices or times anytime from Home." with the promise, wherever it is said.
                  footnote={!expressRows.length && index === 0 ? COPY.editLater : null}
                  testID={`review-regular-${card.categoryCode}`}
                />
              ))
            : null}
        </View>
      </ScrollView>

      {/* Settle what changed on GRIDGO first: there is no save to draw until then. */}
      {ready && sequence.length && !blocked ? (
        <View
          className="border-t border-outline-subtle bg-surface px-4 pt-3"
          style={{ paddingBottom: insets.bottom + spacing.md }}
        >
          <PrimaryButton
            label={COPY.save}
            hint={COPY.saveLocal}
            disabled={saving}
            testID="review-save"
            onPress={() => void save()}
          />
        </View>
      ) : null}
    </View>
  );
}
