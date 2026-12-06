import { Check, Link2, Upload, type LucideIcon } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pressable } from "@/components/Pressable";
import { useThemeColors } from "@/hooks/useTheme";
import type { FormatChip } from "@/lib/addProductsSave";

const ICONS = { upload: Upload, link: Link2 } satisfies Record<string, LucideIcon>;

/**
 * One card of "Files you accept" (reference image 5): a symbol, a title and
 * hint, then the chips. A ticked chip is yellow with a check, as drawn; an
 * unticked one is outlined. Each chip is a checkbox for assistive technology.
 */
export function FormatChipCard({
  icon,
  title,
  hint,
  chips,
  ticked,
  onToggle,
  testID,
}: {
  icon: keyof typeof ICONS;
  title: string;
  hint: string;
  chips: readonly FormatChip[];
  ticked: string[];
  onToggle: (code: string) => void;
  testID: string;
}) {
  const colors = useThemeColors();
  const Icon = ICONS[icon];
  return (
    <View className="gap-3.5 rounded-card border border-outline bg-surface p-4" testID={testID}>
      <View className="flex-row items-center gap-3">
        <View className="h-11 w-11 items-center justify-center rounded-field bg-surface-variant">
          <Icon size={20} color={colors.brand} aria-hidden />
        </View>
        <View className="min-w-0 flex-1">
          <Text className="text-body-lg font-bold text-text-primary">{title}</Text>
          <Text className="text-caption text-text-muted">{hint}</Text>
        </View>
      </View>
      <View className="flex-row flex-wrap gap-2">
        {chips.map((chip) => {
          const on = ticked.includes(chip.code);
          return (
            <Pressable
              key={chip.code}
              onPress={() => onToggle(chip.code)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={chip.label}
              testID={`files-chip-${chip.code}`}
              className={
                on
                  ? "gg-touch flex-row items-center justify-center gap-1.5 rounded-pill bg-action-yellow px-4"
                  : "gg-touch items-center justify-center rounded-pill border border-outline bg-surface px-4"
              }
              style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
            >
              {on ? <Check size={15} color={colors.actionYellowOn} strokeWidth={3} aria-hidden /> : null}
              <Text className={on ? "text-body font-bold text-action-yellow-on" : "text-body text-text-primary"}>
                {chip.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
