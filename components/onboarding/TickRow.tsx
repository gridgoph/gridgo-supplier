import { Check } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pressable } from "@/components/Pressable";
import { useThemeColors } from "@/hooks/useTheme";

type Props = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  /** Bisaya, in italics under the label. */
  local?: string;
  testID?: string;
};

/**
 * The onboarding line's tick (report 2EBCAAF0): the report draws the ticked
 * box yellow, as the line's selected cards are. Starts however the caller
 * says — an agreement always starts unticked.
 */
export function TickRow({ checked, onChange, label, local, testID }: Props) {
  const colors = useThemeColors();
  return (
    <Pressable
      onPress={() => onChange(!checked)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      testID={testID}
      className="gg-touch flex-row items-start gap-3 py-1"
      style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
    >
      <View
        className={
          checked
            ? "mt-0.5 h-7 w-7 items-center justify-center rounded-sm bg-action-yellow"
            : "mt-0.5 h-7 w-7 rounded-sm border-2 border-outline bg-surface"
        }
      >
        {checked ? <Check size={16} color={colors.actionYellowOn} strokeWidth={3} aria-hidden /> : null}
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-body-lg text-text-primary">{label}</Text>
        {local ? <Text className="text-caption italic text-text-muted">{local}</Text> : null}
      </View>
    </Pressable>
  );
}
