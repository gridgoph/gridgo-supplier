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
        "gg-btn-secondary",
        hint ? "h-auto min-h-14 flex-col gap-0 py-2" : "",
        disabled ? "gg-disabled" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {({ pressed }) => (
        <>
          <Text className={hint ? "text-body-lg font-bold text-text-primary" : "text-button text-text-primary"}>
            {label}
          </Text>
          {hint ? <Text className="text-caption text-text-secondary">{hint}</Text> : null}
          {pressed ? <View className="gg-pressed absolute inset-0 rounded-field" /> : null}
        </>
      )}
    </Pressable>
  );
}
