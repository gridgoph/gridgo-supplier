import { Pressable, Text, View, type PressableProps } from "react-native";

type Props = {
  /** A clear verb. "Approve & Continue", not "Submit". */
  label: string;
  onPress?: PressableProps["onPress"];
  disabled?: boolean;
  /**
   * A second, smaller line under the verb — the same action in the shop's own
   * language on the big counter buttons ("Dawata", "Andam na"). It makes the
   * button taller, so it is for the one action a card exists to take.
   */
  hint?: string;
  /** Fit a variable label, such as a running total, in a single row. */
  fitLabel?: boolean;
  testID?: string;
};

/**
 * The one primary action on a screen or bounded panel.
 *
 * Yellow is a finite attention budget. If a screen already has a
 * PrimaryButton, every other action on it is a SecondaryButton.
 */
export function PrimaryButton({ label, onPress, disabled, hint, fitLabel, testID }: Props) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      testID={testID}
      className={[
        hint ? "gg-btn-bilingual bg-action-yellow" : "gg-btn-primary",
        disabled ? "gg-disabled" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {({ pressed }) => (
        <>
          <Text
            className={hint ? "self-stretch text-center text-body-lg font-bold text-action-yellow-on" : "grow shrink text-center text-button text-action-yellow-on"}
            numberOfLines={fitLabel ? 1 : undefined}
            adjustsFontSizeToFit={fitLabel}
            style={fitLabel ? { flexShrink: 1 } : undefined}
          >
            {label}
          </Text>
          {hint ? <Text className="self-stretch text-center text-caption text-action-yellow-on">{hint}</Text> : null}
          {/* 8% pressed overlay, per the interaction spec. */}
          {pressed ? <View className="gg-pressed absolute inset-0 rounded-field" /> : null}
        </>
      )}
    </Pressable>
  );
}
