import { Check, Clock } from "lucide-react-native";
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
                  ? "gg-touch items-center justify-center rounded-pill border border-accent bg-accent px-4"
                  : error
                    ? "gg-touch items-center justify-center rounded-pill border border-error px-4"
                    : "gg-touch items-center justify-center rounded-pill border border-outline px-4"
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

/**
 * The "GOES LIVE ON …" card: one row per service, then the line under it.
 * The check and "Students can order as soon as you save." are drawn only
 * where GRIDGO's state supports them (`promise`); the rest of the line stays.
 */
export function ReviewSummaryCard({
  heading,
  rows,
  promise,
  promiseKept = false,
  footnote,
  testID,
}: {
  heading: string;
  rows: SummaryRow[];
  promise: string | null;
  /** The promise is the drawn "as soon as you save" (a check), not "GRIDGO checks this first" (a clock). */
  promiseKept?: boolean;
  footnote: string | null;
  testID: string;
}) {
  const colors = useThemeColors();
  const line = [promise, footnote].filter(Boolean).join(" ");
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
      {line ? (
        <View className="flex-row items-start gap-3 border-t border-outline-subtle pt-3">
          {promise && promiseKept ? <Check size={18} color={colors.success} strokeWidth={2.5} aria-hidden /> : null}
          {promise && !promiseKept ? <Clock size={18} color={colors.info} strokeWidth={2.25} aria-hidden /> : null}
          <Text className="min-w-0 flex-1 text-body text-text-secondary" testID={`${testID}-check`}>
            {line}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * A listing that changed on GRIDGO while the shop worked (review B2): what
 * was taken from GRIDGO, a gone or replaced listing to acknowledge, and each
 * field both changed, with the shop's choice. Save waits until all are settled.
 */
export function StaleListingPanel({
  headline,
  taken,
  listingLine,
  acknowledged,
  acknowledgeLabel,
  onAcknowledge,
  conflictsLead,
  conflicts,
  choices,
  keepLabel,
  takeLabel,
  onChoose,
}: {
  headline: string;
  taken: string[];
  listingLine: string | null;
  acknowledged: boolean;
  acknowledgeLabel: string;
  onAcknowledge: () => void;
  conflictsLead: string;
  conflicts: { id: string; label: string; mine: string; theirs: string }[];
  choices: Record<string, "mine" | "theirs">;
  keepLabel: string;
  takeLabel: string;
  onChoose: (id: string, choice: "mine" | "theirs") => void;
}) {
  return (
    <View className="gap-3 rounded-card border border-warning bg-surface p-4" testID="review-stale">
      <Text className="text-body font-bold text-text-primary" accessibilityRole="alert">
        {headline}
      </Text>
      {taken.map((line) => (
        <Text key={line} className="text-body text-text-secondary">
          {line}
        </Text>
      ))}
      {listingLine ? (
        <View className="gap-2">
          <Text className="text-body text-text-primary">{listingLine}</Text>
          {!acknowledged ? (
            <Choice label={acknowledgeLabel} selected={false} onPress={onAcknowledge} testID="review-stale-acknowledge" />
          ) : null}
        </View>
      ) : null}
      {conflicts.length ? <Text className="text-body text-text-primary">{conflictsLead}</Text> : null}
      {conflicts.map((conflict) => (
        <View key={conflict.id} className="gap-2" testID={`review-conflict-${conflict.id}`}>
          <Text className="text-body font-bold text-text-primary">{conflict.label}</Text>
          <View className="flex-row flex-wrap gap-2">
            <Choice
              label={`${keepLabel}: ${conflict.mine}`}
              selected={choices[conflict.id] === "mine"}
              onPress={() => onChoose(conflict.id, "mine")}
              testID={`review-conflict-${conflict.id}-mine`}
            />
            <Choice
              label={`${takeLabel}: ${conflict.theirs}`}
              selected={choices[conflict.id] === "theirs"}
              onPress={() => onChoose(conflict.id, "theirs")}
              testID={`review-conflict-${conflict.id}-theirs`}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

function Choice({ label, selected, onPress, testID }: { label: string; selected: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      testID={testID}
      className={
        selected
          ? "gg-touch items-center justify-center rounded-pill border border-accent bg-accent px-4"
          : "gg-touch items-center justify-center rounded-pill border border-outline px-4"
      }
      style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
    >
      <Text className={selected ? "text-body font-bold text-accent-on" : "text-body text-text-primary"}>{label}</Text>
    </Pressable>
  );
}
