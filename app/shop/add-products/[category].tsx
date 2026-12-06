import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AddProductsProgress } from "@/components/addProducts/AddProductsProgress";
import { ServiceRow } from "@/components/addProducts/ServiceRow";
import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { spacing } from "@/constants/theme";
import { ADD_PRODUCTS_COPY as COPY, canTick, selectedLine, servicesIn } from "@/lib/addProducts";
import { checkAddProductsSwitch, loadAddProducts } from "@/lib/addProductsApi";
import { liveGeneration } from "@/lib/live";
import { useAddProducts, useAddProductsVisit, usePicked } from "@/store/addProducts";

const OLD_FLOW = "/shop/add" as Href;

/**
 * Add products, step 2: the services of one category (gridgo-supplier#347).
 *
 * Ticks live in `store/addProducts.ts` for the duration of the active visit and
 * acting context, so going back to Category and in again, or on to Prices and
 * back, finds them as the shop left them; leaving the flow or changing account
 * clears them and re-proves the switch on the next visit.
 */
export default function AddProductsServicesScreen() {
  const insets = useSafeAreaInsets();
  const { category: param } = useLocalSearchParams<{ category?: string }>();
  const code = typeof param === "string" ? param : "";
  const { liveGen, catalogue } = useAddProductsVisit();
  const toggle = useAddProducts((state) => state.toggle);
  const picked = usePicked(code);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Opened directly (deep link / reload) or after an acting-context change:
  // re-prove the switch and read the catalogue fresh.
  useEffect(() => {
    const current = useAddProducts.getState();
    if (current.catalogue && current.generation === liveGen) return;
    let active = true;
    void (async () => {
      const on = await checkAddProductsSwitch();
      if (!active || liveGeneration() !== liveGen) return;
      if (!on) {
        router.replace(OLD_FLOW);
        return;
      }
      const result = await loadAddProducts();
      if (!active || liveGeneration() !== liveGen) return;
      if (result.status === "ok") useAddProducts.getState().setCatalogue(result.value, liveGen);
      else if (result.status === "not_open_yet") router.replace(OLD_FLOW);
      else setFailure(result.message);
    })();
    return () => {
      active = false;
    };
  }, [attempt, liveGen]);

  function retry() {
    setFailure(null);
    setAttempt((n) => n + 1);
  }

  const category = catalogue?.categories.find((row) => row.code === code) ?? null;
  const services = catalogue ? servicesIn(catalogue, code) : [];
  // A tick on a service that has since closed or been added does not count.
  const live = picked.filter((id) => services.some((service) => service.id === id && canTick(service)));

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

          {!catalogue && !failure ? (
            <View className="gap-3" testID="add-products-loading">
              {[0, 1, 2, 3].map((key) => (
                <SkeletonBlock key={key} className="h-20 w-full rounded-card" />
              ))}
            </View>
          ) : null}

          {failure ? <ErrorNotice message={failure} onRetry={retry} /> : null}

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
              {services.map((service) => (
                <ServiceRow
                  key={service.id}
                  service={service}
                  ticked={live.includes(service.id)}
                  onToggle={canTick(service) ? () => toggle(code, service.id) : undefined}
                />
              ))}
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
              {selectedLine(services, live)}
            </Text>
          </View>
          {live.length ? (
            <PrimaryButton
              label={COPY.services.next}
              hint={COPY.services.nextLocal}
              testID="add-products-next"
              onPress={() =>
                router.push({ pathname: "/shop/add-products/prices", params: { category: code } } as unknown as Href)
              }
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
