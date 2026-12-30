import { Lock } from "lucide-react-native";
import { ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";

import { useThemeColors } from "@/hooks/useTheme";
import { amountText, sizeName, type Tier } from "@/lib/paperPrices";
import type { Fields } from "./PaperControls";

type Props = Fields & {
  name: string;
  unit: string;
  boxes: string[][];
  rows: Tier[];
  cell: (size: string, tier: Tier) => {
    key: string; amount: number | null; approved?: number | null; readOnly?: boolean; locked?: boolean;
  };
  scan?: boolean;
  readOnly?: boolean;
};

/** Repeat row labels for extra sizes. A long saved price must fit before the field receives focus. */
export function PaperPriceGrid({ name, unit, boxes, rows, cell, scan, readOnly, draft, change, disabled }: Props) {
  const colors = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const labelWidth = Math.ceil(90 * fontScale);
  const longest = Math.max(0, ...boxes.flatMap(([size]) => rows.map(tier => {
    const { amount, approved } = cell(size, tier);
    return Math.max(amountText(amount).length, amountText(approved).length);
  })));
  const cellWidth = Math.ceil(Math.max(55, longest * 8 + 22) * fontScale);
  const across = Math.max(1, Math.min(4, Math.floor((Math.min(width, 512) - 58 - labelWidth) / (cellWidth + 4))));
  const groups = Array.from({ length: Math.ceil(boxes.length / across) }, (_, i) => boxes.slice(i * across, (i + 1) * across));
  return (
    <View className="gap-2">
      {groups.map(group => (
        <ScrollView key={group[0][0]} horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{ width: "100%", minWidth: labelWidth + (cellWidth + 4) * group.length + 26 }}>
          <View className="flex-1 rounded-card border border-outline bg-surface px-3 py-1">
            <View className="flex-row items-center gap-1 py-2">
              <Text style={{ width: labelWidth }} className="text-caption text-text-secondary">{unit}</Text>
              {group.map(([size, pair]) => (
                <View key={size} className="flex-1 items-center">
                  <Text className="text-body font-black text-text-primary">{sizeName(size)}</Text>
                  {pair ? <Text className="text-caption text-text-secondary">{sizeName(pair)}</Text> : null}
                </View>
              ))}
            </View>
            {rows.map(tier => (
              <View key={tier.label + tier.ink} className="flex-row items-center gap-1 border-t border-outline py-2">
                <View style={{ width: labelWidth }}>
                  <Text className="text-body font-black text-text-primary">{tier.label}</Text>
                  <Text className="text-caption text-text-secondary">{tier.hint}</Text>
                </View>
                {group.map(box => {
                  const { key, amount, approved, readOnly: protectedCell, locked } = cell(box[0], tier);
                  const fixed = readOnly || protectedCell;
                  const value = String((!fixed ? draft[key] : undefined) ?? amountText(amount));
                  const editable = !fixed && !disabled;
                  return (
                    <View key={key} className="min-w-0 flex-1 gap-1">
                      <View className={fixed ? "min-h-12 flex-row items-center rounded-field border border-outline bg-surface-variant px-1" :
                        value ? "min-h-12 flex-row items-center rounded-field border border-outline bg-action-yellow-soft px-1" :
                        "min-h-12 flex-row items-center rounded-field border border-dashed border-outline bg-surface-variant px-1"}>
                        {value ? <Text className="text-body font-bold text-text-primary">₱</Text> : null}
                        {locked && !value ? (
                          <View className="absolute inset-0 items-center justify-center" pointerEvents="none">
                            <Lock size={16} color={colors.textSecondary} aria-hidden />
                          </View>
                        ) : null}
                        <TextInput
                          accessibilityLabel={[name, box.map(sizeName).join(" / "), tier.label, tier.hint].join(", ")}
                          accessibilityState={{ disabled: !editable }}
                          accessibilityHint={locked ? "Price locked. Check the listing options." : undefined}
                          selectTextOnFocus className="min-h-11 min-w-0 flex-1 px-0 text-body font-black text-text-primary"
                          style={{ textAlign: "center" }}
                          keyboardType={scan ? "decimal-pad" : "number-pad"} inputMode={scan ? "decimal" : "numeric"}
                          editable={editable} value={value} placeholder={locked ? "" : "–"} placeholderTextColor={colors.textSecondary}
                          onChangeText={text => change(key, text)} />
                      </View>
                      {approved !== undefined && approved !== amount ? (
                        <Text className="text-center text-caption text-text-secondary">
                          {approved == null ? "No live rate" : "Live ₱" + amountText(approved)}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
        </ScrollView>
      ))}
    </View>
  );
}
