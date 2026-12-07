import { Check, Pencil } from "lucide-react-native";
import { useRef, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";

import { Pressable } from "@/components/Pressable";
import { useThemeColors } from "@/hooks/useTheme";
import {
  ADD_PRODUCTS_COPY as COPY,
  type AddProductsTable,
  type AddProductsTableRow,
} from "@/lib/addProducts";
import {
  boxUnitNoun,
  cellPriceError,
  optionKeyFor,
  type ServiceUnitSelection,
} from "@/lib/addProductsPricing";

type Props = {
  table: AddProductsTable;
  unit: ServiceUnitSelection;
  cellInputs: Record<string, string>;
  rowNames: Record<string, string>;
  activeExtraKey: string | null;
  onChangeCell: (optionKey: string, rawInput: string) => void;
  onSelectExtra?: (extraKey: string) => void;
  onRenameRow?: (row: AddProductsTableRow) => void;
  /** The box GRIDGO refused on the last save, outlined in error until edited. */
  refusedKey?: string | null;
  /** The renamable row whose name GRIDGO refused, outlined until renamed. */
  refusedRowKey?: string | null;
};

/**
 * One generic price grid driven strictly by the server's `table` and `units`
 * definition, shared by every open service (gridgo-supplier#347, PR A2).
 *
 * Renders whatever rows, columns, extra-axis chips, renamable rows and notes
 * GRIDGO sends — no per-service branching or hard-coded options.
 */
export function PriceGrid({
  table,
  unit,
  cellInputs,
  rowNames,
  activeExtraKey,
  onChangeCell,
  onSelectExtra,
  onRenameRow,
  refusedKey = null,
  refusedRowKey = null,
}: Props) {
  const colors = useThemeColors();
  const unitNoun = boxUnitNoun(unit);
  const unitSuffix = `/${unitNoun}`;
  const extraAxis = table.extraAxis;
  const activeExtra = extraAxis
    ? (extraAxis.values.find((v) => v.key === activeExtraKey) ?? extraAxis.values[0] ?? null)
    : null;

  const colCount = table.columns.length;
  const scrollsHorizontally = colCount >= 5;
  const boxWidthClass =
    colCount >= 5 ? "w-16" : colCount === 4 ? "w-14" : colCount === 3 ? "w-17" : "w-24";
  const colGapClass = colCount >= 4 ? "gap-1" : colCount === 3 ? "gap-1.5" : "gap-2";

  const gridContent = (
    <View className="rounded-card border border-outline bg-surface px-3 py-1">
      {/* Table column header */}
      <View className="flex-row items-end border-b border-outline-subtle py-2.5">
        <View className="min-w-0 flex-1 pr-2">
          <Text className="text-caption font-medium text-text-muted">{table.rowHeader}</Text>
        </View>
        <View className={`shrink-0 flex-row items-end ${colGapClass}`}>
          {table.columns.map((col) => (
            <View key={col.key} className={`${boxWidthClass} items-center`}>
              <Text
                className={
                  colCount >= 4
                    ? "text-center text-caption font-bold text-text-primary"
                    : "text-center text-body font-bold text-text-primary"
                }
                numberOfLines={2}
              >
                {col.label}
              </Text>
              {col.hint ? (
                <Text className="text-center text-caption text-text-muted" numberOfLines={1}>
                  {col.hint}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      </View>

      {/* Data rows */}
      {table.rows.map((row, idx) => {
        const customName = row.renamable ? rowNames[row.key] : undefined;
        const rowBody = (
          <>
            <Text className="text-body font-bold text-text-primary">{row.label}</Text>
            {row.hint ? <Text className="text-caption text-text-muted">{row.hint}</Text> : null}
            {row.renamable && customName ? (
              <View className="mt-0.5 flex-row flex-wrap items-center gap-1">
                <Text className="text-caption font-bold text-brand">
                  {`${COPY.prices.youCallIt} ${customName}`}
                </Text>
                <Pencil size={11} color={colors.brand} aria-hidden />
              </View>
            ) : row.renamable && !row.hint ? (
              <View className="mt-0.5 flex-row items-center gap-1">
                <Text className="text-caption text-text-muted">{COPY.prices.tapToName}</Text>
                <Pencil size={11} color={colors.textMuted} aria-hidden />
              </View>
            ) : null}
          </>
        );

        const rowErrors: { key: string; colLabel: string; error: string }[] = [];
        for (const col of table.columns) {
          const key = optionKeyFor(row.key, col.key, activeExtra?.key ?? null);
          const error = cellPriceError(cellInputs[key]);
          if (error) rowErrors.push({ key, colLabel: col.label, error });
        }

        return (
          <View
            key={row.key}
            className={idx === 0 ? "py-2.5" : "border-t border-outline-subtle py-2.5"}
          >
            <View className="flex-row items-center">
              {row.renamable && onRenameRow ? (
                <Pressable
                  onPress={() => onRenameRow(row)}
                  accessibilityRole="button"
                  accessibilityLabel={
                    customName
                      ? `${row.label}, you call it ${customName}. Tap to rename`
                      : `${row.label}. Tap to name what you call it`
                  }
                  testID={`price-row-rename-${row.key}`}
                  className={
                    refusedRowKey === row.key
                      ? "gg-touch min-w-0 flex-1 justify-center rounded-field border-2 border-error px-1"
                      : "gg-touch min-w-0 flex-1 justify-center pr-2"
                  }
                  style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
                >
                  {rowBody}
                </Pressable>
              ) : (
                <View className="min-w-0 flex-1 justify-center pr-2">{rowBody}</View>
              )}

              <View className={`shrink-0 flex-row items-center ${colGapClass}`}>
                {table.columns.map((col) => {
                  const key = optionKeyFor(row.key, col.key, activeExtra?.key ?? null);
                  const val = cellInputs[key] ?? "";
                  const hasError = cellPriceError(val) !== null || key === refusedKey;
                  const boxLabel = [
                    activeExtra?.label,
                    customName ? `${customName} (${row.label})` : row.label,
                    col.label,
                    `in pesos ${unitSuffix}`,
                  ]
                    .filter(Boolean)
                    .join(", ");

                  return (
                    <PriceCellBox
                      key={key}
                      optionKey={key}
                      value={val}
                      unitSuffix={unitSuffix}
                      widthClass={boxWidthClass}
                      error={hasError}
                      accessibilityLabel={boxLabel}
                      onChange={(next) => onChangeCell(key, next)}
                    />
                  );
                })}
              </View>
            </View>

            {rowErrors.length > 0 ? (
              <View className="mt-1.5 gap-0.5">
                {rowErrors.map((item) => (
                  <Text
                    key={item.key}
                    testID={`price-box-error-${item.key}`}
                    accessibilityRole="alert"
                    accessibilityLiveRegion="polite"
                    className="text-caption text-error"
                  >
                    {rowErrors.length > 1 ? `${item.colLabel}: ${item.error}` : item.error}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );

  return (
    <View className="gap-3">
      {extraAxis ? (
        <View className="flex-row flex-wrap items-center gap-2" accessibilityRole="radiogroup">
          <Text className="text-body font-bold text-text-primary">{extraAxis.label}</Text>
          {extraAxis.values.map((val) => {
            const selected = val.key === activeExtra?.key;
            return (
              <Pressable
                key={val.key}
                onPress={() => onSelectExtra?.(val.key)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={`${extraAxis.label}: ${val.label}`}
                testID={`price-extra-${val.key}`}
                className={
                  selected
                    ? "gg-touch flex-row items-center justify-center gap-1.5 rounded-pill bg-action-yellow px-4"
                    : "gg-touch items-center justify-center rounded-pill border border-outline bg-surface px-4"
                }
                style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
              >
                {selected ? (
                  <Check size={14} color={colors.actionYellowOn} strokeWidth={3} aria-hidden />
                ) : null}
                <Text
                  className={
                    selected
                      ? "text-body font-bold text-action-yellow-on"
                      : "text-body text-text-primary"
                  }
                >
                  {val.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {scrollsHorizontally ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {gridContent}
        </ScrollView>
      ) : (
        gridContent
      )}

      {table.notes.length === 1 ? (
        <Text className="text-body text-text-secondary">{table.notes[0]}</Text>
      ) : table.notes.length > 1 ? (
        <View className="gap-2">
          {table.notes.map((note, idx) => (
            <View key={idx} className="flex-row items-start gap-2.5">
              <View className="mt-2 h-1.5 w-1.5 shrink-0 rounded-pill bg-brand" aria-hidden />
              <Text className="min-w-0 flex-1 text-body text-text-secondary">{note}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function PriceCellBox({
  optionKey,
  value,
  unitSuffix,
  widthClass,
  error,
  accessibilityLabel,
  onChange,
}: {
  optionKey: string;
  value: string;
  unitSuffix: string;
  widthClass: string;
  error: boolean;
  accessibilityLabel: string;
  onChange: (next: string) => void;
}) {
  const colors = useThemeColors();
  const inputRef = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);
  const filled = value !== "";

  return (
    <Pressable
      onPress={() => inputRef.current?.focus()}
      accessible={false}
      className={[
        widthClass,
        "min-h-14 items-center justify-center overflow-hidden rounded-field border bg-canvas px-1 py-1.5",
        error ? "border-error" : focused ? "border-brand" : filled ? "border-accent" : "border-outline",
      ].join(" ")}
    >
      <View className="w-full flex-row items-center justify-center">
        {filled ? (
          <Text className="text-body font-bold text-text-primary" aria-hidden>
            ₱
          </Text>
        ) : null}
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="₱"
          placeholderTextColor={colors.textMuted}
          keyboardType="number-pad"
          inputMode="numeric"
          returnKeyType="done"
          autoCorrect={false}
          autoComplete="off"
          selectTextOnFocus
          accessibilityLabel={accessibilityLabel}
          testID={`price-box-${optionKey}`}
          className="text-body font-bold text-text-primary outline-none"
          style={{
            width: filled ? Math.max(18, value.length * 10 + 4) : "100%",
            minWidth: 0,
            maxWidth: filled ? "78%" : "100%",
            textAlign: filled ? "left" : "center",
            paddingHorizontal: 0,
            paddingVertical: 0,
            includeFontPadding: false,
          }}
        />
      </View>
      <Text className="text-caption text-text-muted" numberOfLines={1}>
        {unitSuffix}
      </Text>
    </Pressable>
  );
}
