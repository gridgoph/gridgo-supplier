import { useEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddProductsProgress } from "@/components/addProducts/AddProductsProgress";
import { CategoryCard } from "@/components/addProducts/CategoryCard";
import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { SkeletonBlock } from "@/components/Skeleton";
import { spacing } from "@/constants/theme";
import { ADD_PRODUCTS_COPY as COPY } from "@/lib/addProducts";
import { loadAddProducts } from "@/lib/addProductsApi";
import { useAddProducts } from "@/store/addProducts";

const OLD_FLOW = "/shop/add" as Href;

type Phase = { kind: "loading" } | { kind: "ready" } | { kind: "failed"; message: string };

/**
 * Add products, step 1: Category (gridgo-supplier#347).
 *
 * Opened only while GRIDGO's `addProducts.enabled` reads true. If the switch
 * reads anything else, or this GRIDGO has no `/me/add-products`, the shop is
 * handed to today's add flow instead, so nobody lands on a dead end. This
 * screen is the bottom of the flow's stack: leaving it ends the visit and
 * clears the ticks.
 */
export default function AddProductsCategoryScreen() {
  const insets = useSafeAreaInsets();
  const catalogue = useAddProducts((state) => state.catalogue);
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  // If the shop entered from an entry point that already confirmed the switch
  // was on, a transient drop offline shows Retry rather than kicking them to
  // the old flow; a cold/direct open where the read fails keeps the old flow.
  const enteredWithSwitchOn = useRef(useAddProducts.getState().switchOn);

  useEffect(() => {
    let active = true;
    void (async () => {
      const check = await useAddProducts.getState().refreshSwitch();
      if (!active) return;
      if (check.status === "off" || (check.status === "failed" && !enteredWithSwitchOn.current)) {
        router.replace(OLD_FLOW);
        return;
      }
      if (check.status === "failed") {
        setPhase({ kind: "failed", message: check.message });
        return;
      }
      enteredWithSwitchOn.current = true;
      const result = await loadAddProducts();
      if (!active) return;
      if (result.status === "not_open_yet") {
        router.replace(OLD_FLOW);
        return;
      }
      if (result.status === "failed") {
        setPhase({ kind: "failed", message: result.message });
        return;
      }
      useAddProducts.getState().setCatalogue(result.value);
      setPhase({ kind: "ready" });
    })();
    return () => {
      active = false;
    };
  }, [attempt]);

  useEffect(() => () => useAddProducts.getState().reset(), []);

  function retry() {
    setPhase({ kind: "loading" });
    setAttempt((n) => n + 1);
  }

  const categories = catalogue?.categories ?? [];

  return (
    <View className="gg-screen">
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.lg }}>
        <View className="gg-page gap-4 pt-4">
          <AddProductsProgress step={1} label={COPY.category.progress} />
          <View className="gap-1.5">
            <Text className="text-h1 text-text-primary">{COPY.category.title}</Text>
            <Text className="text-body text-text-secondary">{COPY.category.lede}</Text>
          </View>

          {phase.kind === "loading" && !catalogue ? (
            <View className="gap-3" testID="add-products-loading">
              {[0, 1, 2, 3].map((key) => (
                <SkeletonBlock key={key} className="h-20 w-full rounded-card" />
              ))}
            </View>
          ) : null}

          {phase.kind === "failed" ? <ErrorNotice message={phase.message} onRetry={retry} /> : null}

          {phase.kind === "ready" && categories.length === 0 ? (
            <EmptyState
              title="Nothing to add here yet"
              body="GRIDGO has not opened any products in this list yet. You can still add a product the usual way."
              secondaryLabel="Add a product"
              onSecondary={() => router.replace(OLD_FLOW)}
            />
          ) : null}

          {categories.length > 0 ? (
            <View className="gap-3">
              {categories.map((category) => (
                <CategoryCard
                  key={category.code}
                  category={category}
                  onPress={
                    category.status === "open"
                      ? () =>
                          router.push({
                            pathname: "/shop/add-products/[category]",
                            params: { category: category.code },
                          } as unknown as Href)
                      : undefined
                  }
                />
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>

      {categories.length > 0 ? (
        <View
          className="items-center border-t border-outline-subtle bg-surface px-4 pt-3.5"
          style={{ paddingBottom: insets.bottom + spacing.md }}
        >
          <Text className="text-body text-text-muted">{COPY.category.footer}</Text>
        </View>
      ) : null}
    </View>
  );
}
