import { useEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, useNavigation, type Href } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddProductsProgress } from "@/components/addProducts/AddProductsProgress";
import { CategoryCard } from "@/components/addProducts/CategoryCard";
import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { SkeletonBlock } from "@/components/Skeleton";
import { spacing } from "@/constants/theme";
import { ADD_PRODUCTS_COPY as COPY } from "@/lib/addProducts";
import { liveGeneration } from "@/lib/live";
import { askConfirm } from "@/store/sheets";
import { useAddProducts, useAddProductsVisit, useVisitField, visitHasEntries } from "@/store/addProducts";

const OLD_FLOW = "/shop/add" as Href;
const RESULT = "/shop/add-products/result" as Href;

/**
 * Add products, step 1: Category (gridgo-supplier#347).
 *
 * Re-proves GRIDGO's `addProducts.enabled` switch on every visit through the
 * single visit loader in `store/addProducts.ts`. If the switch is off, absent,
 * fails to read, or this GRIDGO has no `/me/add-products`, the shop is handed
 * to today's add flow instead.
 */
export default function AddProductsCategoryScreen() {
  const insets = useSafeAreaInsets();
  const { liveGen, catalogue, loadStatus, loadError } = useAddProductsVisit();
  const [attempt, setAttempt] = useState(0);
  const navigation = useNavigation();
  const hasEntries = useVisitField((state) => visitHasEntries(state), false);
  const completed = useVisitField((state) => state.completed, false);
  const asking = useRef(false);
  const [leaveAction, setLeaveAction] = useState<Parameters<typeof navigation.dispatch>[0] | null>(null);

  // Leaving the flow (this is its first screen) asks once before ticks and
  // typed prices are dropped. The supported prevention hook covers hardware
  // back, the header chevron and the swipe alike; one question at a time.
  usePreventRemove(hasEntries && !completed && !leaveAction, ({ data }) => {
    if (asking.current) return;
    asking.current = true;
    void askConfirm(
      {
        question: COPY.leave.question,
        consequence: COPY.leave.consequence,
        confirmLabel: COPY.leave.confirm,
        cancelLabel: COPY.leave.cancel,
        destructive: true,
      },
      "/shop/confirm" as Href,
    )
      .then((leave) => {
        // Stand the guard down first; the same removal goes through on the next render.
        if (leave) setLeaveAction(data.action);
      })
      .finally(() => {
        asking.current = false;
      });
  });

  useEffect(() => {
    if (leaveAction) navigation.dispatch(leaveAction);
  }, [leaveAction, navigation]);

  // A confirmed save ends the flow wherever the shop is in it: the steps come
  // off the stack and the result takes this screen's place, so back from the
  // result goes where the shop came from (review B3).
  useEffect(() => {
    if (!completed) return;
    router.dismissTo("/shop/add-products" as Href);
    router.replace(RESULT);
  }, [completed]);

  useEffect(() => {
    let active = true;
    void useAddProducts
      .getState()
      .loadForVisit(liveGen)
      .then((outcome) => {
        if (!active || liveGeneration() !== liveGen) return;
        if (outcome === "not_open_yet") router.replace(OLD_FLOW);
      });
    return () => {
      active = false;
    };
  }, [attempt, liveGen]);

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

          {loadStatus !== "failed" && !catalogue ? (
            <View className="gap-3" testID="add-products-loading">
              {[0, 1, 2, 3].map((key) => (
                <SkeletonBlock key={key} className="h-20 w-full rounded-card" />
              ))}
            </View>
          ) : null}

          {loadStatus === "failed" && loadError ? (
            <ErrorNotice message={loadError} onRetry={() => setAttempt((n) => n + 1)} />
          ) : null}

          {loadStatus === "ready" && catalogue && categories.length === 0 ? (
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
