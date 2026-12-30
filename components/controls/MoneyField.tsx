import { Text, TextInput, View } from "react-native";

import { singleLineFieldTextStyle, spacing } from "@/constants/theme";
import { sanitizeMoneyInput } from "@/lib/money";
import { useThemeColors } from "@/hooks/useTheme";

type Props = {
  /** Pesos as typed. Kept as a string so a half-typed "12." is not mangled. */
  value: string;
  onChange: (value: string) => void;
  accessibilityLabel: string;
  editable?: boolean;
  /** What an empty field means. "0.00" unless blank has its own meaning. */
  placeholder?: string;
  /**
   * `large` is the one amount a screen is about (the agreed price, report
   * 14BC3220 P1-R3): bigger bold figures in a heavier outline.
   */
  size?: "default" | "large" | "product";
  /**
   * Whole pesos with the text kept as typed: the caller validates and names
   * what is wrong, rather than this field quietly reshaping the amount.
   */
  wholePesos?: boolean;
  /** Let the caller validate pasted punctuation without changing the amount. */
  preserveInput?: boolean;
};

/**
 * A peso amount, entered explicitly and bounded by `parseMoney`.
 *
 * The peso sign belongs to the app. The numeric keypad is a hint only.
 * Whole-peso and preserveInput callers validate the original text.
 */
export function MoneyField({ value, onChange, accessibilityLabel, editable = true, placeholder = "0.00", size = "default", wholePesos = false, preserveInput = false }: Props) {
  const colors = useThemeColors();
  const change = (text: string) => onChange(wholePesos || preserveInput ? text : sanitizeMoneyInput(text));
  const keyboardType = wholePesos ? "number-pad" : "decimal-pad";
  const inputMode = wholePesos ? "numeric" : "decimal";

  if (size === "product") {
    // The input owns the entire outline. Tapping the peso sign also focuses it.
    return (
      <View className="min-w-0 justify-center">
        <TextInput
          value={value}
          onChangeText={change}
          editable={editable}
          keyboardType={keyboardType}
          inputMode={inputMode}
          accessibilityLabel={accessibilityLabel}
          placeholder={placeholder}
          placeholderTextColor={colors.textSecondary}
          className="gg-field w-full min-w-0"
          style={{ ...singleLineFieldTextStyle, paddingStart: spacing.xl, paddingEnd: spacing.sm }}
        />
        <View pointerEvents="none" className="absolute start-2">
          <Text accessible={false} className="text-body text-text-secondary">₱</Text>
        </View>
      </View>
    );
  }

  if (size === "large") {
    return (
      <View
        className={
          editable
            ? "h-15 flex-row items-center rounded-field border-2 border-accent bg-surface ps-4"
            : "gg-disabled h-15 flex-row items-center rounded-field border-2 border-accent bg-surface ps-4"
        }
      >
        <Text className="text-h2 font-bold text-text-primary">₱</Text>
        <TextInput
          value={value}
          onChangeText={change}
          editable={editable}
          keyboardType={keyboardType}
          inputMode={inputMode}
          accessibilityLabel={accessibilityLabel}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          className="min-w-0 flex-1 text-h2 font-bold text-text-primary"
          style={singleLineFieldTextStyle}
        />
      </View>
    );
  }

  return (
    <View
      className={
        editable
          ? "gg-field flex-row items-center ps-6"
          : "gg-field gg-disabled flex-row items-center ps-6"
      }
    >
      <Text className="text-body text-text-muted">₱</Text>
      <TextInput
        value={value}
        onChangeText={change}
        editable={editable}
        keyboardType={keyboardType}
        inputMode={inputMode}
        accessibilityLabel={accessibilityLabel}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        // min-w-0: a web input will not shrink below its own width in a narrow column.
        className="min-w-0 flex-1 text-body text-text-primary"
        style={singleLineFieldTextStyle}
      />
    </View>
  );
}
