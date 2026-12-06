import { useEffect } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";

import { AddProductsProgress } from "@/components/addProducts/AddProductsProgress";
import { SecondaryButton } from "@/components/SecondaryButton";
import { spacing } from "@/constants/theme";
import { selectedServicesFor } from "@/lib/addProducts";
import { useAddProducts, usePicked } from "@/store/addProducts";

const OLD_FLOW = "/shop/add" as Href;

/**
 * Add products, step 3: Prices — a placeholder until the price tables land
 * (the next release of gridgo-supplier#347). It reads the ticks from
 * `store/addProducts.ts`, the same place the price step will, and says plainly
 * that nothing is saved yet.
 */
export default function AddProductsPricesPlaceholder() {
  const { category: param } = useLocalSearchParams<{ category?: string }>();
  const code = typeof param === "string" ? param : "";
  const catalogue = useAddProducts((state) => state.catalogue);
  const picked = usePicked(code);
  const selected = selectedServicesFor(catalogue, code, picked);
  const names = selected.map((service) => service.name);

  // Guard a direct deep link if the switch is off or nothing has been picked.
  useEffect(() => {
    if (useAddProducts.getState().catalogue) return;
    let active = true;
    void useAddProducts
      .getState()
      .refreshSwitch()
      .then((check) => {
        if (!active) return;
        if (check.status !== "on") router.replace(OLD_FLOW);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <View className="gg-screen">
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.xl }}>
        <View className="gg-page gap-4 pt-4">
          <AddProductsProgress step={3} label="Step 3 of 3 · Price" />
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
        </View>
      </ScrollView>
    </View>
  );
}
