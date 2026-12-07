import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddProductsProgress } from "@/components/addProducts/AddProductsProgress";
import { ExpressPairChoice, ServiceRow } from "@/components/addProducts/ServiceRow";
import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { spacing } from "@/constants/theme";
import {
  ADD_PRODUCTS_COPY as COPY,
  canTick,
  expressPairAvailable,
  expressPairCompanion,
  pricesParamsForSelection,
  selectedNamesLine,
  selectedServicesFor,
  servicesIn,
} from "@/lib/addProducts";
import { liveGeneration } from "@/lib/live";
import { SERVICE_LINE_MISSING_MESSAGE } from "@/lib/apiErrors";
import { useAddProducts, useAddProductsVisit, usePairWithPlans, usePicked, useVisitField } from "@/store/addProducts";

const OLD_FLOW = "/shop/add" as Href;

/**
 * Add products, step 2: the services of one category (gridgo-supplier#347).
 *
 * Ticks live in `store/addProducts.ts` for the duration of the active visit and
 * acting context, so going back to Category and in again, or on to Prices and
 * back, finds them as the shop left them; leaving the flow or changing account
 * clears them and shares the single guarded reload for the new context.
 */
export default function AddProductsServicesScreen() {
  const insets = useSafeAreaInsets();
  const { category: param } = useLocalSearchParams<{ category?: string }>();
  const code = typeof param === "string" ? param : "";
  const { liveGen, catalogue, loadStatus, loadError } = useAddProductsVisit();
  const toggle = useAddProducts((state) => state.toggle);
  const togglePairWithPlans = useAddProducts((state) => state.togglePairWithPlans);
  const picked = usePicked(code);
  const pairWithPlans = usePairWithPlans();
  const lines = useVisitField((s) => s.lines, null);
  const refusal = useVisitField((s) => (s.refusal?.step === "services" ? s.refusal : null), null);
  const checking = useVisitField((s) => s.checking, false);
  const editSaved = useVisitField((s) => s.editSaved, false);
  const [attempt, setAttempt] = useState(0);

  // Uses the visit's existing catalogue when already loaded for this acting
  // generation, or shares the single guarded reload on direct entry / context change.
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

  // Back on this screen, the lines are read again: Operations may have settled them meanwhile (review C3).
  // The first focus (and a new acting context) already loads them with the visit.
  const shownGen = useRef<number | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (shownGen.current !== liveGen) {
        shownGen.current = liveGen;
        return;
      }
      void useAddProducts.getState().recheckLines(liveGen);
    }, [liveGen]),
  );
  const recheckLines = () => void useAddProducts.getState().recheckLines(liveGen);

  const category = catalogue?.categories.find((row) => row.code === code) ?? null;
  const services = catalogue ? servicesIn(catalogue, code) : [];
  // A tick on a service that has since closed or been added does not count.
  const live = picked.filter((id) => services.some((service) => service.id === id && canTick(service, editSaved)));
  const selected = selectedServicesFor(catalogue, code, live, { pairWithPlans, lines, editSaved });

  return (
    <View className="gg-screen">
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.lg }}>
        <View className="gg-page gap-4 pt-4">
          <AddProductsProgress step={2} label={COPY.services.progress} />
          <View className="gap-1.5">
            {category ? (
              <Text className="text-overline font-bold text-brand">{category.name.toUpperCase()}</Text>
            ) : null}
            <Text className="text-h1 text-text-primary">{COPY.services.title}</Text>
            <Text className="text-body text-text-secondary">{COPY.services.lede}</Text>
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

          {refusal ? (
            <ErrorNotice
              message={refusal.message}
              announce
              // Lines only Operations can settle: read them again, and carry on once exactly one is live (review C3).
              onRetry={
                refusal.recheckLines && !checking ? () => void useAddProducts.getState().recheckLines(liveGen) : undefined
              }
              retryLabel={COPY.review.checkLinesAgain}
            />
          ) : null}

          {catalogue && services.length === 0 ? (
            <EmptyState
              title="No services here yet"
              body="GRIDGO has not opened any services in this category. Go back and pick another category."
              secondaryLabel="Pick another category"
              onSecondary={() => router.back()}
            />
          ) : null}

          {services.length > 0 ? (
            <View className="gap-2.5">
              {services.map((service) => {
                const ticked = live.includes(service.id);
                const companion = ticked ? expressPairCompanion(catalogue, service) : null;
                const pair = companion ? expressPairAvailable(companion, lines) : null;
                // Offered only where GRIDGO says the shop can save Plans; otherwise unticked, saying why.
                const pairReason =
                  pair && !pair.ok
                    ? pair.reason === "missing"
                      ? SERVICE_LINE_MISSING_MESSAGE
                      : pair.reason === "contact_operations"
                        ? COPY.services.lineChooseHint
                        : null
                    : null;
                return (
                  <View
                    key={service.id}
                    className={
                      refusal?.serviceId === service.id ? "gap-2 rounded-card border-2 border-error p-1" : "gap-2"
                    }
                    testID={`add-products-row-${service.id}`}
                  >
                    <ServiceRow
                      service={service}
                      ticked={ticked}
                      onToggle={canTick(service, editSaved) ? () => toggle(code, service.id) : undefined}
                      editSaved={editSaved}
                    />
                    {companion ? (
                      <ExpressPairChoice
                        companion={companion}
                        checked={Boolean(pair?.ok) && pairWithPlans}
                        onToggle={pair?.ok ? togglePairWithPlans : undefined}
                        unavailableReason={pairReason}
                      />
                    ) : null}
                    {/* Lines only Operations can settle: the same re-read as after a refused save (review C3). */}
                    {pair && !pair.ok && pair.reason === "contact_operations" ? (
                      <View className="ml-4" testID={`add-products-pair-recheck-${companion!.id}`}>
                        <SecondaryButton
                          label={COPY.review.checkLinesAgain}
                          accessibilityLabel={COPY.review.checkLinesAgain}
                          onPress={recheckLines}
                          disabled={checking}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>
      </ScrollView>

      {services.length ? (
        <View
          className="gap-3 border-t border-outline-subtle bg-surface px-4 pt-3.5"
          style={{ paddingBottom: insets.bottom + spacing.md }}
        >
          <View className="flex-row items-start justify-between gap-4">
            <Text className="text-body text-text-muted">{COPY.services.selected}</Text>
            <Text className="min-w-0 flex-1 text-right text-body font-bold text-text-primary" testID="add-products-selected">
              {selectedNamesLine(selected)}
            </Text>
          </View>
          {selected.length ? (
            <PrimaryButton
              label={COPY.services.next}
              hint={COPY.services.nextLocal}
              testID="add-products-next"
              onPress={() =>
                router.push({
                  pathname: "/shop/add-products/prices",
                  params: pricesParamsForSelection(code, selected),
                } as unknown as Href)
              }
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
