import { MessageCircle, Minus, Pencil, Plus } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pressable } from "@/components/Pressable";
import { useThemeColors } from "@/hooks/useTheme";
import {
  ADD_PRODUCTS_COPY as COPY,
  type AddProductsMinimumOrder,
  type AddProductsPriceNote,
  type AddProductsReadyChips,
  type AddProductsReadyTime,
  type AddProductsUnitChoice,
  type AddProductsUnits,
  type ReadyTimeCode,
} from "@/lib/addProducts";
import {
  MIN_ORDER_MAX,
  customUnitChipLabel,
  packStepForUnit,
  readyChipLabel,
  unitChipLabel,
  type ServicePriceDraft,
} from "@/lib/addProductsPricing";

/**
 * "Price per" unit selector row above the grid (hidden when the service has a
 * fixed unit such as Documents `/page` or Plans `/sheet`).
 */
export function PriceUnitBar({
  units,
  draft,
  onSelectPreset,
  onEditPack,
  onOpenCustom,
}: {
  units: AddProductsUnits;
  draft: ServicePriceDraft;
  onSelectPreset: (choice: AddProductsUnitChoice) => void;
  onEditPack: (code: "pack" | "box") => void;
  onOpenCustom: () => void;
}) {
  const colors = useThemeColors();
  const isCustom = draft.unit.code === "custom";

  return (
    <View className="gap-2" testID="price-unit-bar">
      <View className="flex-row flex-wrap items-center gap-1.5" accessibilityRole="radiogroup">
        <Text className="mr-0.5 text-body font-bold text-text-primary">{COPY.prices.pricePer}</Text>
        {units.choices.map((choice) => {
          const selected = !isCustom && draft.unit.code === choice.code;
          const label = unitChipLabel(choice, draft.packSizes);
          const canEdit = choice.editable && (choice.code === "pack" || choice.code === "box");
          return (
            <Pressable
              key={choice.code}
              onPress={() => {
                if (selected && canEdit) onEditPack(choice.code as "pack" | "box");
                else onSelectPreset(choice);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={
                selected && canEdit ? `${label}, edit ${choice.code} size` : label
              }
              testID={`price-unit-${choice.code}`}
              className={
                selected
                  ? "gg-touch flex-row items-center justify-center gap-1.5 rounded-pill bg-action-yellow px-3"
                  : "gg-touch flex-row items-center justify-center gap-1.5 rounded-pill border border-outline bg-surface px-3"
              }
              style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
            >
              <Text
                className={
                  selected
                    ? "text-body font-bold text-action-yellow-on"
                    : "text-body text-text-primary"
                }
              >
                {label}
              </Text>
              {canEdit ? (
                <Pencil
                  size={13}
                  color={selected ? colors.actionYellowOn : colors.textMuted}
                  aria-hidden
                />
              ) : null}
            </Pressable>
          );
        })}

        {units.allowOther ? (
          <Pressable
            onPress={onOpenCustom}
            accessibilityRole="button"
            accessibilityLabel={
              isCustom ? `${customUnitChipLabel(draft.unit)}, edit custom unit` : "Add another unit"
            }
            testID="price-unit-other"
            className={
              isCustom
                ? "gg-touch flex-row items-center justify-center gap-1.5 rounded-pill bg-action-yellow px-3"
                : "gg-touch items-center justify-center rounded-pill border border-dashed border-outline bg-canvas px-3"
            }
            style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
          >
            <Text
              className={
                isCustom
                  ? "text-body font-bold text-action-yellow-on"
                  : "text-body text-text-muted"
              }
            >
              {isCustom ? customUnitChipLabel(draft.unit) : COPY.prices.otherUnit}
            </Text>
            {isCustom ? <Pencil size={13} color={colors.actionYellowOn} aria-hidden /> : null}
          </Pressable>
        ) : null}
      </View>

      {draft.unitChangedNotice ? (
        <Text
          className="text-caption text-brand"
          accessibilityLiveRegion="polite"
          testID="price-unit-changed-notice"
        >
          {draft.unitChangedNotice}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Minimum order stepper in pieces, stepping by pack size (Plan section 3.4 &
 * CEO Q12). Shown only where the service defines `minimumOrder`.
 */
export function MinimumOrderCard({
  minimumOrder,
  draft,
  onStep,
}: {
  minimumOrder: AddProductsMinimumOrder;
  draft: ServicePriceDraft;
  onStep: (deltaSteps: number) => void;
}) {
  const colors = useThemeColors();
  const step = packStepForUnit(draft.unit);
  const value = draft.minimumOrderPieces ?? minimumOrder.default;
  const atMin = value <= step;
  const max = Math.max(step, Math.floor(MIN_ORDER_MAX / step) * step);
  const atMax = value >= max;

  return (
    <View
      className="flex-row items-center justify-between gap-3 rounded-card border border-outline bg-surface px-4 py-3"
      testID="minimum-order-card"
    >
      <View className="min-w-0 flex-1">
        <Text className="text-body-lg font-bold text-text-primary">{COPY.prices.minimumOrder}</Text>
        {minimumOrder.hint ? (
          <Text className="text-caption text-text-muted">{minimumOrder.hint}</Text>
        ) : null}
      </View>

      <View className="shrink-0 flex-row items-center gap-2">
        <Pressable
          onPress={() => onStep(-1)}
          disabled={atMin}
          accessibilityRole="button"
          accessibilityLabel={`Decrease minimum order by ${step} ${minimumOrder.word}`}
          accessibilityState={{ disabled: atMin }}
          testID="minimum-order-minus"
          className={[
            "gg-touch items-center justify-center rounded-field border border-outline bg-canvas",
            atMin ? "gg-disabled" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          style={({ pressed }) => (pressed && !atMin ? { opacity: 0.7 } : undefined)}
        >
          <Minus size={18} color={atMin ? colors.textMuted : colors.textPrimary} strokeWidth={2.5} aria-hidden />
        </Pressable>

        <View className="min-h-11 min-w-14 items-center justify-center rounded-field border border-brand bg-canvas px-3">
          <Text className="text-body-lg font-bold text-text-primary" testID="minimum-order-value">
            {value}
          </Text>
        </View>

        <Pressable
          onPress={() => onStep(1)}
          disabled={atMax}
          accessibilityRole="button"
          accessibilityLabel={`Increase minimum order by ${step} ${minimumOrder.word}`}
          accessibilityState={{ disabled: atMax }}
          testID="minimum-order-plus"
          className={[
            "gg-touch items-center justify-center rounded-field border border-outline bg-canvas",
            atMax ? "gg-disabled" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          style={({ pressed }) => (pressed && !atMax ? { opacity: 0.7 } : undefined)}
        >
          <Plus size={18} color={atMax ? colors.textMuted : colors.textPrimary} strokeWidth={2.5} aria-hidden />
        </Pressable>

        <Text className="text-body text-text-muted">{minimumOrder.word}</Text>
      </View>
    </View>
  );
}

/** "Ready in" chips for regular services with more than one turnaround choice. */
export function ReadyInChips({
  readyChips,
  readyTimes,
  selected,
  onSelect,
}: {
  readyChips: AddProductsReadyChips;
  readyTimes: AddProductsReadyTime[];
  selected: ReadyTimeCode | null;
  onSelect: (code: ReadyTimeCode) => void;
}) {
  return (
    <View className="gap-2.5" testID="ready-in-chips">
      <Text className="text-body font-bold text-text-primary">{COPY.prices.readyIn}</Text>
      <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
        {readyChips.choices.map((code) => {
          const on = code === selected;
          const label = readyChipLabel(code, readyTimes);
          return (
            <Pressable
              key={code}
              onPress={() => onSelect(code)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Ready in ${label}`}
              testID={`ready-chip-${code}`}
              className={
                on
                  ? "gg-touch items-center justify-center rounded-pill bg-accent px-4"
                  : "gg-touch items-center justify-center rounded-pill border border-outline bg-surface px-4"
              }
              style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
            >
              <Text
                className={
                  on ? "text-body font-bold text-accent-on" : "text-body text-text-primary"
                }
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Note card drawn exactly as supplied by `table.priceNote` (CEO Q4: Documents
 * and Plans carry `title: null` and their own fixed-price wording from the
 * server; regular services carry "These are base prices").
 */
export function PriceNoteCard({ priceNote }: { priceNote: AddProductsPriceNote }) {
  const colors = useThemeColors();
  return (
    <View
      className="flex-row items-center gap-3 rounded-card border border-outline bg-canvas px-3.5 py-2.5"
      testID="price-note-card"
    >
      <MessageCircle size={18} color={colors.brand} aria-hidden />
      <View className="min-w-0 flex-1 gap-0.5">
        {priceNote.title ? (
          <Text className="text-body font-bold text-text-primary">{priceNote.title}</Text>
        ) : null}
        <Text className="text-caption text-text-secondary">{priceNote.body}</Text>
      </View>
    </View>
  );
}
