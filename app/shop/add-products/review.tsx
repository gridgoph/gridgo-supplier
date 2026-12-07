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
  expressGoesLiveAtSave,
  expressReadyChoices,
  refusalDismissCount,
  regularCards,
  staleHeadline,
  summaryRow,
} from "@/lib/addProductsSave";
import { staleNoticeOpen, useAddProducts, useAllPicked, useVisitField } from "@/store/addProducts";

const COPY = ADD_PRODUCTS_COPY.review;
const STALE = ADD_PRODUCTS_COPY.stale;
const NO_DRAFTS = {};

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
  const drafts = useVisitField((s) => s.drafts, NO_DRAFTS);
  const autoApprove = useVisitField((s) => s.autoApprove, false);
  const lines = useVisitField((s) => s.lines, null);
  const saving = useVisitField((s) => s.saving, false);
  const saveError = useVisitField((s) => s.saveError, null);
  const refusal = useVisitField((s) => s.refusal, null);
  const staleNotice = useVisitField((s) => s.staleNotice, null);
  const setExpressReadyTime = useAddProducts((s) => s.setExpressReadyTime);
  // Nothing leaves Review while the save is out: its answer routes from here.
  usePreventRemove(saving, () => undefined);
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
      )
    : [];
  const draftOf = (id: string) => {
    const service = sequence.find((s) => s.id === id)!;
    return (drafts as Record<string, ReturnType<typeof defaultServiceDraft>>)[id] ?? defaultServiceDraft(service);
  };
  const express = sequence.filter((service) => service.express && expressReadyChoices(service).length);
  const rows = sequence.map((service) => summaryRow(service, draftOf(service.id), catalogue?.readyTimes ?? []));
  const expressRows = rows.filter((row) => row.express);
  const cards = catalogue ? regularCards(sequence, catalogue, rows) : [];
  // The drawn promise, only where GRIDGO's own state supports it for every Express service (review B5).
  const liveAtSave =
    catalogue && expressGoesLiveAtSave({ sequence, catalogue, lines, autoApprove }) ? COPY.liveOnSave : null;
  const staleService = staleNotice ? sequence.find((s) => s.id === staleNotice.serviceId) : null;
  const blocked = staleNoticeOpen(staleNotice);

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
              error={refusal?.step === "ready_time" && refusal.serviceId === service.id ? refusal.message : null}
              onSelect={(value) => setExpressReadyTime(service, value)}
            />
          ))}

          {staleNotice && staleService ? (
            <StaleListingPanel
              headline={staleHeadline(serviceShortName(staleService))}
              taken={staleNotice.taken}
              listingLine={
                staleNotice.listing === "gone" ? STALE.gone : staleNotice.listing === "replaced" ? STALE.replaced : null
              }
              acknowledged={staleNotice.acknowledged}
              acknowledgeLabel={STALE.acknowledge}
              onAcknowledge={() => useAddProducts.getState().acknowledgeListingChange()}
              conflictsLead={STALE.conflictsLead}
              conflicts={staleNotice.conflicts}
              choices={staleNotice.choices}
              keepLabel={STALE.keepMine}
              takeLabel={STALE.takeTheirs}
              onChoose={(id, choice) => useAddProducts.getState().resolveConflict(staleService, id, choice)}
            />
          ) : null}

          {saveError ? <ErrorNotice message={saveError} announce /> : null}
          {refusal && refusal.serviceId === null && refusal.step !== "files" ? (
            <ErrorNotice message={refusal.message} announce />
          ) : null}

          {ready && expressRows.length ? (
            <ReviewSummaryCard
              heading={COPY.expressCard}
              rows={expressRows}
              promise={liveAtSave}
              footnote={COPY.editLater}
              testID="review-express"
            />
          ) : null}
          {ready
            ? cards.map((card) => (
                <ReviewSummaryCard
                  key={card.categoryCode}
                  heading={card.heading}
                  rows={card.rows}
                  promise={null}
                  footnote={null}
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
