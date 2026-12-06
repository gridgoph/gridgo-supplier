import { useEffect, useRef } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddProductsProgress } from "@/components/addProducts/AddProductsProgress";
import { ExpressReadyChips, ReviewSummaryCard } from "@/components/addProducts/ReviewControls";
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
  staleHeadline,
  summaryRow,
} from "@/lib/addProductsSave";
import { useAddProducts, useAllPicked, useVisitField } from "@/store/addProducts";

const COPY = ADD_PRODUCTS_COPY.review;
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
  const saving = useVisitField((s) => s.saving, false);
  const saveError = useVisitField((s) => s.saveError, null);
  const refusal = useVisitField((s) => s.refusal, null);
  const staleNotice = useVisitField((s) => s.staleNotice, null);
  const setExpressReadyTime = useAddProducts((s) => s.setExpressReadyTime);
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
  const regularRows = rows.filter((row) => !row.express);
  // Drawn only where it is true: GRIDGO approves Document printing and Plans at save.
  const liveAtSave =
    autoApprove && sequence.filter((s) => s.express).every((s) => s.goLive === "auto") ? COPY.liveOnSave : null;
  const staleService = staleNotice ? sequence.find((s) => s.id === staleNotice.serviceId) : null;

  async function save() {
    const outcome = await useAddProducts.getState().saveVisit(liveGen, sequence);
    if (!mounted.current) return;
    if (outcome === "saved") {
      // The finished flow leaves the stack: back from the result goes where the shop came from.
      router.dismissTo("/shop/add-products" as Href);
      router.replace("/shop/add-products/result" as Href);
      return;
    }
    if (outcome !== "refused") return;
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
        <View className="gg-page gap-5 pt-4">
          <AddProductsProgress step={3} label={COPY.progress} />

          {!ready && loadStatus !== "failed" ? (
            <View className="gap-3" testID="add-products-loading">
              <SkeletonBlock className="h-56 w-full rounded-card" />
            </View>
          ) : null}
          {!ready && loadStatus === "failed" && loadError ? <ErrorNotice message={loadError} onRetry={retry} /> : null}

          {ready && express.length ? (
            <View className="gap-1.5">
              <Text className="text-h1 text-text-primary">{COPY.title}</Text>
              <Text className="text-body text-text-secondary">{COPY.lede}</Text>
            </View>
          ) : null}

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
            <View className="gap-2 rounded-field border border-warning bg-surface p-3" testID="review-stale">
              <Text className="text-body font-bold text-text-primary" accessibilityRole="alert">
                {staleHeadline(serviceShortName(staleService))}
              </Text>
              {staleNotice.changes.map((line) => (
                <Text key={line} className="text-body text-text-secondary">
                  {line}
                </Text>
              ))}
            </View>
          ) : null}

          {saveError ? <ErrorNotice message={saveError} announce /> : null}
          {refusal && refusal.serviceId === null && refusal.step !== "files" ? (
            <ErrorNotice message={refusal.message} announce />
          ) : null}

          {ready && expressRows.length ? (
            <ReviewSummaryCard heading={COPY.expressCard} rows={expressRows} checkLine={liveAtSave} testID="review-express" />
          ) : null}
          {ready && regularRows.length ? (
            <ReviewSummaryCard heading={COPY.regularCard} rows={regularRows} checkLine={null} testID="review-regular" />
          ) : null}
        </View>
      </ScrollView>

      {ready && sequence.length ? (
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
