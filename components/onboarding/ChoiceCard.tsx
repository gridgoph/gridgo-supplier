import { Check, type LucideIcon } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pressable } from "@/components/Pressable";
import { useThemeColors } from "@/hooks/useTheme";

type Props = {
  selected: boolean;
  onPress: () => void;
  title: string;
  detail?: string;
  /** Bisaya, in italics under the detail. */
  local?: string;
  Icon?: LucideIcon;
  /** A tick in a circle for a card that is a choice of kind; a dot for a list of places. */
  marker?: "check" | "radio";
  testID?: string;
};

/**
 * One answer on an onboarding step, the whole card the target (report
 * 2EBCAAF0). The chosen card takes the yellow border and marker — a selected
 * control, the same allowance the stepper has — and every other stays ink.
 */
export function ChoiceCard({ selected, onPress, title, detail, local, Icon, marker = "check", testID }: Props) {
  const colors = useThemeColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={title}
      testID={testID}
      className={
        selected
          ? "flex-row items-center gap-3 rounded-card border-2 border-action-yellow bg-surface-variant px-4 py-3"
          : "flex-row items-center gap-3 rounded-card border border-outline bg-surface px-4 py-3"
      }
      style={({ pressed }) => (pressed ? { opacity: 0.8 } : undefined)}
    >
      {marker === "radio" ? <RadioMark selected={selected} /> : null}
      {Icon ? (
        <View className={selected ? "h-12 w-12 items-center justify-center rounded-card bg-surface" : "h-12 w-12 items-center justify-center rounded-card bg-surface-variant"}>
          <Icon size={24} color={colors.brand} aria-hidden />
        </View>
      ) : null}
      <View className="min-w-0 flex-1">
        <Text className="text-body-lg font-bold text-text-primary">{title}</Text>
        {detail ? <Text className="text-body text-text-secondary">{detail}</Text> : null}
        {local ? <Text className="text-caption italic text-text-muted">{local}</Text> : null}
      </View>
      {marker === "check" ? (
        selected ? (
          <View className="h-7 w-7 items-center justify-center rounded-pill bg-action-yellow">
            <Check size={16} color={colors.actionYellowOn} strokeWidth={3} aria-hidden />
          </View>
        ) : (
          <View className="h-7 w-7 rounded-pill border-2 border-outline" />
        )
      ) : null}
    </Pressable>
  );
}

function RadioMark({ selected }: { selected: boolean }) {
  return selected ? (
    <View className="h-7 w-7 items-center justify-center rounded-pill border-2 border-action-yellow">
      <View className="h-3.5 w-3.5 rounded-pill bg-action-yellow" />
    </View>
  ) : (
    <View className="h-7 w-7 rounded-pill border-2 border-outline" />
  );
}
