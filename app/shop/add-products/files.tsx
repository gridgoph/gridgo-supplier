import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";

import { AddProductsProgress } from "@/components/addProducts/AddProductsProgress";
import { ErrorNotice } from "@/components/ErrorNotice";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { spacing } from "@/constants/theme";
import { resolvePriceSequence } from "@/lib/addProducts";
import { defaultServiceDraft, unitPhrase } from "@/lib/addProductsPricing";
import { liveGeneration } from "@/lib/live";
import { useAddProducts, useAddProductsVisit, useAllPicked } from "@/store/addProducts";

const OLD_FLOW = "/shop/add" as Href;
const CATEGORY_START = "/shop/add-products" as Href;

/**
 * Add products placeholder for the next release (PR A3): Files you accept and
 * Review and go live. Keeps every price entry in `store/addProducts.ts` and
 * saves nothing to the server yet.
 */
export default function AddProductsFilesPlaceholder() {
  const params = useLocalSearchParams<{ category?: string; services?: string }>();
  const categoryParam = typeof params.category === "string" ? params.category : undefined;
  const servicesParam = typeof params.services === "string" ? params.services : undefined;

  const [verifiedVisitGen] = useState<number | null>(() => {
    const current = useAddProducts.getState();
    const gen = liveGeneration();
    return current.activeScreens > 0 && current.catalogue && current.generation === gen ? gen : null;
  });
  const { liveGen, catalogue, loadStatus, loadError } = useAddProductsVisit();
  const allPicked = useAllPicked();
  const drafts = useAddProducts((s) => s.drafts);
  const [attempt, setAttempt] = useState(0);
  const ready = verifiedVisitGen !== null && verifiedVisitGen === liveGen && catalogue !== null;

  useEffect(() => {
    if (verifiedVisitGen !== null && verifiedVisitGen === liveGen) return;
    let active = true;
    void useAddProducts
      .getState()
      .loadForVisit(liveGen)
      .then((outcome) => {
        if (!active || liveGeneration() !== liveGen) return;
        if (outcome === "not_open_yet") router.replace(OLD_FLOW);
        else if (outcome === "ready") router.replace(CATEGORY_START);
      });
    return () => {
      active = false;
    };
  }, [attempt, liveGen, verifiedVisitGen]);

  const sequence = ready
    ? resolvePriceSequence(catalogue, { category: categoryParam, services: servicesParam }, allPicked)
    : [];

  return (
    <View className="gg-screen">
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xl }}>
        <View className="gg-page gap-4 pt-4">
          <AddProductsProgress step={3} label="Step 3 of 3 · Files" />
          {!ready && loadStatus !== "failed" ? (
            <View className="gap-3" testID="add-products-loading">
              <SkeletonBlock className="h-36 w-full rounded-card" />
            </View>
          ) : null}
          {!ready && loadStatus === "failed" && loadError ? (
            <ErrorNotice message={loadError} onRetry={() => setAttempt((n) => n + 1)} />
          ) : null}
          {ready ? (
            <View className="gg-card gap-3" testID="add-products-files-placeholder">
              <Text className="text-overline text-text-muted">COMING NEXT</Text>
              <Text className="text-h3 text-text-primary">Files you accept and Review</Text>
              <Text className="text-body text-text-secondary">
                Choosing accepted files, Express ready times and saving to GRIDGO come in the next update. Nothing has been
                saved yet. Your entered prices are kept if you go back.
              </Text>
              {sequence.length ? (
                <View className="gap-2 border-t border-outline-subtle pt-3">
                  {sequence.map((service) => {
                    const draft = drafts[service.id] ?? defaultServiceDraft(service);
                    const count = draft.prices.length;
                    const priceSummary =
                      count === 0 ? "No prices entered" : count === 1 ? "1 price" : `${count} prices`;
                    return (
                      <View key={service.id} className="flex-row items-center justify-between gap-2">
                        <Text className="text-body font-bold text-text-primary">{service.name}</Text>
                        <Text className="text-caption text-text-secondary">
                          {`${priceSummary} · ${unitPhrase(draft.unit)}`}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ) : null}
              <SecondaryButton label="Back to prices" onPress={() => router.back()} />
            </View>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}
