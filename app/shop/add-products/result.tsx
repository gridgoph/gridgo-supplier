import { useEffect, useSyncExternalStore } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PrimaryButton } from "@/components/PrimaryButton";
import { StatusChip, type StatusIconName, type StatusTone } from "@/components/StatusChip";
import { spacing } from "@/constants/theme";
import { ADD_PRODUCTS_COPY } from "@/lib/addProducts";
import type { SaveOutcome } from "@/lib/addProductsSave";
import { liveGeneration, subscribeLiveGeneration } from "@/lib/live";
import { useAddProductsResult } from "@/store/addProducts";

const COPY = ADD_PRODUCTS_COPY.result;
const HOME = "/(tabs)/home" as Href;

const STATUS: Record<SaveOutcome, { label: string; tone: StatusTone; icon: StatusIconName }> = {
  live: { label: COPY.live, tone: "success", icon: "circle-check" },
  in_review: { label: COPY.inReview, tone: "info", icon: "clock" },
  held: { label: COPY.held, tone: "warning", icon: "circle-pause" },
};

/**
 * After "Save and go live": each listing exactly as GRIDGO reported it, live,
 * in review or on hold with GRIDGO's own reasons. The finished flow is no
 * longer under this screen, so back (and "Go to Home") leaves it.
 */
export default function AddProductsResultScreen() {
  const insets = useSafeAreaInsets();
  const liveGen = useSyncExternalStore(subscribeLiveGeneration, liveGeneration, liveGeneration);
  const items = useAddProductsResult((s) => (s.generation === liveGen ? s.items : null));
  const empty = !items || items.length === 0;

  // Opened with no save behind it (a refresh, a deep link, another account): nothing to report.
  useEffect(() => {
    if (empty) router.replace(HOME);
  }, [empty]);

  return (
    <View className="gg-screen">
      <ScrollView contentContainerStyle={{ paddingBottom: spacing.lg }}>
        <View className="gg-page gap-4 pt-4">
          {items && items.length ? (
            <>
              <Text className="text-h1 text-text-primary">{COPY.title}</Text>
              <View className="gap-3">
                {items.map((item) => {
                  const status = STATUS[item.status];
                  return (
                    <View
                      key={item.serviceId}
                      className="gap-2 rounded-card border border-outline bg-surface p-4"
                      testID={`result-${item.serviceId}`}
                    >
                      <View className="flex-row flex-wrap items-center justify-between gap-2">
                        <Text className="text-body-lg font-bold text-text-primary">{item.name}</Text>
                        <StatusChip
                          tone={status.tone}
                          label={status.label}
                          icon={status.icon}
                          inkLabel={item.status === "held"}
                        />
                      </View>
                      {item.reasons.map((reason) => (
                        <Text key={reason} className="text-body text-text-secondary">
                          {reason}
                        </Text>
                      ))}
                    </View>
                  );
                })}
              </View>
            </>
          ) : null}
        </View>
      </ScrollView>
      {items && items.length ? (
        <View
          className="border-t border-outline-subtle bg-surface px-4 pt-3"
          style={{ paddingBottom: insets.bottom + spacing.md }}
        >
          <PrimaryButton label={COPY.home} hint={COPY.homeLocal} testID="result-home" onPress={() => router.dismissTo(HOME)} />
        </View>
      ) : null}
    </View>
  );
}
