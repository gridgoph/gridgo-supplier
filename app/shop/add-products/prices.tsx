import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";

import { AddProductsProgress } from "@/components/addProducts/AddProductsProgress";
import { ErrorNotice } from "@/components/ErrorNotice";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { spacing } from "@/constants/theme";
import { selectedServicesFor } from "@/lib/addProducts";
import { liveGeneration } from "@/lib/live";
import { useAddProducts, useAddProductsVisit, usePicked } from "@/store/addProducts";

const OLD_FLOW = "/shop/add" as Href;
const CATEGORY_START = "/shop/add-products" as Href;

/**
 * Add products, step 3: Prices — a placeholder until the price tables land
 * (the next release of gridgo-supplier#347). It reads the ticks from
 * `store/addProducts.ts`, the same place the price step will, and says plainly
 * that nothing is saved yet.
 *
 * A cold direct deep link (no active visit catalogue) or an acting-context
 * change resolves through the visit loader first, handing off to today's flow
 * on switch-off / failed settings / 404 / 405 or to Category when the flow is
 * open, without ever rendering the placeholder for an unverified visit.
 */
export default function AddProductsPricesPlaceholder() {
  const { category: param } = useLocalSearchParams<{ category?: string }>();
  const code = typeof param === "string" ? param : "";
  const [verifiedVisitGen] = useState<number | null>(() => {
    const current = useAddProducts.getState();
    const gen = liveGeneration();
    return current.activeScreens > 0 && current.catalogue && current.generation === gen ? gen : null;
  });
  const { liveGen, catalogue, loadStatus, loadError } = useAddProductsVisit();
  const picked = usePicked(code);
  const [attempt, setAttempt] = useState(0);
  const readyForPlaceholder = verifiedVisitGen !== null && verifiedVisitGen === liveGen && catalogue !== null;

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

  const selected = selectedServicesFor(catalogue, code, picked);
  const names = selected.map((service) => service.name);

  return (
    <View className="gg-screen">
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xl }}>
        <View className="gg-page gap-4 pt-4">
          <AddProductsProgress step={3} label="Step 3 of 3 · Price" />
          {!readyForPlaceholder && loadStatus !== "failed" ? (
            <View className="gap-3" testID="add-products-loading">
              <SkeletonBlock className="h-36 w-full rounded-card" />
            </View>
          ) : null}
          {!readyForPlaceholder && loadStatus === "failed" && loadError ? (
            <ErrorNotice message={loadError} onRetry={() => setAttempt((n) => n + 1)} />
          ) : null}
          {readyForPlaceholder ? (
            <View className="gg-card gap-3" testID="add-products-prices-placeholder">
              <Text className="text-overline text-text-muted">COMING NEXT</Text>
              <Text className="text-h3 text-text-primary">Prices are not open yet</Text>
              <Text className="text-body text-text-secondary">
                Setting your prices here comes in the next GRIDGO update. Nothing has been saved. Your ticks are kept, so you
                can go back and change them.
              </Text>
              {names.length ? (
                <Text className="text-body font-bold text-text-primary" testID="add-products-prices-picked">
                  {names.join(", ")}
                </Text>
              ) : null}
              <SecondaryButton label="Back to services" onPress={() => router.back()} />
            </View>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}
