import { useEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams, useNavigation, type Href } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddProductsProgress } from "@/components/addProducts/AddProductsProgress";
import { CategoryCard } from "@/components/addProducts/CategoryCard";
import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { SkeletonBlock } from "@/components/Skeleton";
import { spacing } from "@/constants/theme";
import { ADD_PRODUCTS_COPY as COPY, canTick } from "@/lib/addProducts";
import { visitExit, type StackStateLike } from "@/lib/addProductsLeave";
import { liveGeneration } from "@/lib/live";
import { askLeaveVisit, useAddProducts, useAddProductsVisit, useVisitField, visitHasEntries } from "@/store/addProducts";

const OLD_FLOW = "/shop/add" as Href;
const RESULT = "/shop/add-products/result" as Href;

/**
 * Add products, step 1: Category (gridgo-supplier#347).
 *
 * Re-proves GRIDGO's `addProducts.shopFlowEnabled` switch on every visit through the
 * single visit loader in `store/addProducts.ts`. If the switch is off, absent,
 * fails to read, or this GRIDGO has no `/me/add-products`, the shop is handed
 * to today's add flow instead.
 */
export default function AddProductsCategoryScreen() {
  const insets = useSafeAreaInsets();
  const { liveGen, catalogue, loadStatus, loadError } = useAddProductsVisit();
  const { from, service } = useLocalSearchParams<{ from?: string; service?: string }>();
  const fromHome = from === "home";
  const fromProduct = from === "product";
  const serviceParam = typeof service === "string" && service.trim() ? service.trim() : null;
  const openedServiceRef = useRef<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Home's "Change prices or times" (CEO answer of 7 December 2026, Q5) and a
  // product page's "Edit prices and ready time": saved services tick again on
  // this visit and open with their saved prices, ready times and files.
  useEffect(() => {
    if (fromHome || fromProduct) useAddProducts.getState().startEditSaved();
  }, [fromHome, fromProduct, liveGen]);
  const navigation = useNavigation();
  const hasEntries = useVisitField((state) => visitHasEntries(state), false);
  const completed = useVisitField((state) => state.completed, false);
  const leaving = useVisitField((state) => state.leaving, null);
  const [leaveAction, setLeaveAction] = useState<Parameters<typeof navigation.dispatch>[0] | null>(null);

  // The visit's one leave guard (review B3): leaving the flow (this is its first screen) asks
  // once before ticks and typed prices are dropped. The supported prevention hook covers
  // hardware back, the header chevron and the swipe alike; the question is shared, so a
  // second removal while it is open does not ask again.
  usePreventRemove(hasEntries && !completed && !leaving, ({ data }) => {
    void askLeaveVisit("self").then((leave) => {
      // Stand the guard down first; the same removal goes through on a later turn.
      if (leave) setLeaveAction(data.action);
    });
  });

  // Every way out of the flow (Leave here, Leave from a later step, a confirmed save) waits a
  // turn: standing a leave guard down changes its screen's header, and removing the screen in
  // the same turn put that change after the removal in one native batch, which crashed Android
  // (react-native-screens asserts on a header whose screen has left the stack; production
  // switch-on, 11 Dec 2026).
  useEffect(() => {
    if (!leaveAction) return;
    const leave = setTimeout(() => navigation.dispatch(leaveAction), 0);
    return () => clearTimeout(leave);
  }, [leaveAction, navigation]);

  // A later step asked and the shop said Leave: one targeted pop takes this screen and every step
  // above it off, landing on the screen the shop started from (review B3).
  useEffect(() => {
    if (leaving !== "flow") return;
    const leave = setTimeout(() => {
      const parent = navigation.getParent();
      const exit = visitExit(navigation.getState() as StackStateLike, parent?.getState() as StackStateLike | undefined);
      if (!exit) return;
      (exit.on === "parent" && parent ? parent : navigation).dispatch(exit.action);
    }, 0);
    return () => clearTimeout(leave);
  }, [leaving, navigation]);

  // A confirmed save ends the flow wherever the shop is in it: the steps come
  // off the stack and the result takes this screen's place, so back from the
  // result goes where the shop came from (review B3). On the next turn, like Leave above:
  // `completed` stands down this screen's and Review's guards.
  useEffect(() => {
    if (!completed) return;
    const leave = setTimeout(() => {
      router.dismissTo("/shop/add-products" as Href);
      router.replace(RESULT);
    }, 0);
    return () => clearTimeout(leave);
  }, [completed]);

  useEffect(() => {
    let active = true;
    void useAddProducts
      .getState()
      .loadForVisit(liveGen)
      .then((outcome) => {
        if (!active || liveGeneration() !== liveGen) return;
        if (outcome === "not_open_yet") {
          if (fromProduct) router.back();
          else router.replace(OLD_FLOW);
          return;
        }
        if (outcome === "ready" && serviceParam && openedServiceRef.current !== serviceParam) {
          const target = useAddProducts
            .getState()
            .catalogue?.services.find((candidate) => candidate.id === serviceParam);
          if (target && canTick(target, true)) {
            openedServiceRef.current = serviceParam;
            router.push({
              pathname: "/shop/add-products/prices",
              params: { services: target.id },
            } as unknown as Href);
          }
        }
      });
    return () => {
      active = false;
    };
  }, [attempt, fromProduct, liveGen, serviceParam]);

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
