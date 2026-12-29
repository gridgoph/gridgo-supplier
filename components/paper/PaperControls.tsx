import { Text, View } from "react-native";

import { Pressable } from "@/components/Pressable";
import type { Draft } from "@/lib/paperPrices";

export type Fields = { draft: Draft; change: (key: string, value: Draft[string]) => void; disabled: boolean };

export function Note({ children }: { children: string }) {
  return <Text className="rounded-field bg-success-soft p-3 text-body text-text-primary">{children}</Text>;
}

export function Toggle({ label, value, onChange, disabled }: {
  label: string; value: boolean; onChange: (value: boolean) => void; disabled: boolean;
}) {
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value, disabled }}
      className="gg-touch justify-center" disabled={disabled} onPress={() => onChange(!value)}>
      <View className={value ? "h-7 w-12 flex-row items-center justify-end rounded-pill bg-success px-1" :
        "h-7 w-12 flex-row items-center rounded-pill bg-text-muted px-1"}>
        <View className="h-5 w-5 rounded-pill bg-white" />
      </View>
    </Pressable>
  );
}

export function WidthPicker({ label, options, value, onChange, disabled, format }: {
  label: string; options: readonly number[]; value: number | null; onChange: (n: number) => void;
  disabled: boolean; format: (n: number) => string;
}) {
  return (
    <View className="gap-2">
      <Text className="text-body font-black text-text-primary">{label}</Text>
      <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map(n => (
          <Pressable key={n} accessibilityRole="radio" accessibilityLabel={format(n)}
            accessibilityState={{ checked: n === value, disabled }} disabled={disabled} onPress={() => onChange(n)}
            className={n === value ? "gg-touch justify-center rounded-card border border-text-primary bg-action-yellow px-4" :
              "gg-touch justify-center rounded-card border border-outline bg-surface px-4"}>
            <Text className={n === value ? "text-body font-black text-action-yellow-on" : "text-body font-black text-text-primary"}>
              {format(n)}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
