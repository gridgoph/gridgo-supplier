import { Check } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pressable } from "@/components/Pressable";
import { useThemeColors } from "@/hooks/useTheme";
import { expressReadyLabel, type ExpressReady, type SummaryRow } from "@/lib/addProductsSave";

/**
 * One Express service's ready-time chips on Review ("Documents: 15 min ·
 * 30 min · 1 hour · 2 hours"). The chosen chip is the light, filled one, as
 * drawn; the yellow stays with "Save and go live".
 */
export function ExpressReadyChips({
  serviceId,
  name,
  choices,
  selected,
  error,
  onSelect,
}: {
  serviceId: string;
  name: string;
  choices: ExpressReady[];
  selected: ExpressReady | null;
  error: string | null;
  onSelect: (value: ExpressReady) => void;
}) {
  return (
    <View className="gap-2.5" testID={`review-ready-${serviceId}`}>
      <Text className="text-body-lg font-bold text-text-primary">{name}</Text>
      <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup" accessibilityLabel={name}>
        {choices.map((value) => {
          const on = value === selected;
          const label = expressReadyLabel(value);
          return (
            <Pressable
              key={String(value)}
              onPress={() => onSelect(value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${name}, ready in ${label}`}
              testID={`review-ready-${serviceId}-${value}`}
              className={
                on
                  ? "gg-touch items-center justify-center rounded-pill bg-accent px-5"
                  : "gg-touch items-center justify-center rounded-pill border border-outline bg-surface px-5"
              }
              style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
            >
              <Text className={on ? "text-body-lg font-bold text-accent-on" : "text-body-lg text-text-primary"}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {error ? (
        <Text className="text-caption text-error" accessibilityRole="alert" testID={`review-ready-error-${serviceId}`}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** The "GOES LIVE ON …" card: one row per service, then an optional checked line. */
export function ReviewSummaryCard({
  heading,
  rows,
  checkLine,
  testID,
}: {
  heading: string;
  rows: SummaryRow[];
  checkLine: string | null;
  testID: string;
}) {
  const colors = useThemeColors();
  return (
    <View className="gap-3 rounded-card border border-outline bg-surface p-4" testID={testID}>
      <Text className="text-overline font-bold text-text-muted">{heading}</Text>
      <View className="gap-2">
        {rows.map((row) => (
          <View key={row.serviceId} className="flex-row items-baseline justify-between gap-3">
            <Text className="shrink-0 text-body-lg text-text-primary">{row.name}</Text>
            <Text
              className="min-w-0 flex-1 text-right text-body-lg text-text-secondary"
              testID={`review-summary-${row.serviceId}`}
            >
              {row.details}
            </Text>
          </View>
        ))}
      </View>
      {checkLine ? (
        <View className="flex-row items-start gap-3 border-t border-outline-subtle pt-3">
          <Check size={18} color={colors.success} strokeWidth={2.5} aria-hidden />
          <Text className="min-w-0 flex-1 text-body text-text-secondary" testID={`${testID}-check`}>
            {checkLine}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
