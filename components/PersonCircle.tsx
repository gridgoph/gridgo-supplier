import { Text, View } from "react-native";

import { personTone, personToneInk } from "@/constants/theme";
import { useThemeColors } from "@/hooks/useTheme";
import { initialOf } from "@/lib/shopInbox";

type Props = {
  /** A teammate's first name, or the client's. */
  name: string | null | undefined;
  size?: number;
  /**
   * `person`: a teammate's own colour. `plain`: the quiet grey circle a client
   * or another party gets, so colour always means "someone on your team".
   */
  tone?: "person" | "plain";
  /** The signed-in person's own circle wears a yellow ring. */
  ring?: boolean;
  /** Two letters for a plain circle ("JR"), one for a person. */
  letters?: string;
  /** Overlapping stacks draw a canvas-coloured edge between circles. */
  stacked?: boolean;
  testID?: string;
};

/**
 * One person as a circle with their initial (report 2F969819: the shared inbox
 * and its threads). Decorative beside a name that is always written out, so it
 * is hidden from screen readers.
 */
export function PersonCircle({ name, size = 28, tone = "person", ring = false, letters, stacked = false, testID }: Props) {
  const colors = useThemeColors();
  const person = tone === "person";
  return (
    <View
      aria-hidden
      testID={testID}
      className="items-center justify-center"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: person ? personTone(name) : colors.surfaceVariant,
        borderWidth: ring ? 2 : stacked ? 1.5 : 0,
        borderColor: ring ? colors.actionYellow : colors.canvas,
      }}
    >
      <Text
        style={{
          color: person ? personToneInk : colors.textPrimary,
          fontSize: Math.max(10, Math.round(size * 0.4)),
          lineHeight: Math.max(12, Math.round(size * 0.5)),
          includeFontPadding: false,
        }}
        className="font-bold"
      >
        {letters ?? initialOf(name)}
      </Text>
    </View>
  );
}
