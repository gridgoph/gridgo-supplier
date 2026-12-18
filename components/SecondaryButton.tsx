import { Pressable, Text, View, type PressableProps } from "react-native";

type Props = {
  label: string;
  /** Spoken name when the visible label is shared by more than one row. */
  accessibilityLabel?: string;
  onPress?: PressableProps["onPress"];
  disabled?: boolean;
  /** A second, smaller line under the verb, in the shop's own language (as on `PrimaryButton`). */
  hint?: string;
  testID?: string;
};

const GROWS = { height: "auto", minHeight: 44, paddingVertical: 10 } as const;

/**
 * Every action that is not the screen's primary one.
 *
 * Stays monochrome so the single yellow CTA keeps its meaning.
 */
export function SecondaryButton({ label, accessibilityLabel, onPress, disabled, hint, testID }: Props) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: Boolean(disabled) }}
      className={[
        hint ? "gg-btn-bilingual border border-outline bg-surface" : "gg-btn-secondary",
        disabled ? "gg-disabled" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      // A label that wraps at large text grows the button instead of being cut by its fixed 44 pt row.
      style={hint ? undefined : GROWS}
    >
      {({ pressed }) => (
        <>
          <Text className={hint ? "self-stretch text-center text-body-lg font-bold text-text-primary" : "grow shrink text-center text-button text-text-primary"}>
            {label}
          </Text>
          {hint ? <Text className="self-stretch text-center text-caption text-text-secondary">{hint}</Text> : null}
          {pressed ? <View className="gg-pressed absolute inset-0 rounded-field" /> : null}
        </>
      )}
    </Pressable>
  );
}
