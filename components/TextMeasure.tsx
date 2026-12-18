import { useEffect, useState } from "react";
import { Text, View, type LayoutChangeEvent } from "react-native";

export type TextWidths = { longestWord: number; whole: number };

type Props = {
  text: string;
  /** The same type classes as the text on screen, so it is measured in its own font and size. */
  className: string;
  onMeasure: (widths: TextWidths) => void;
  testID?: string;
};

/**
 * Measures `text` out of sight and out of the accessibility tree: each word on
 * its own, and the whole on one line, at the font size actually on screen (the
 * phone's text size included). Each is measured on a box around it, which the
 * web build reports at its scaled size too.
 */
export function TextMeasure({ text, className, onMeasure, testID }: Props) {
  const words = text.split(/\s+/).filter(Boolean);
  // Keyed on the text, so a new title is measured afresh rather than mixed with the old one.
  const [measured, setMeasured] = useState<{ text: string; widths: Record<string, number> }>({ text, widths: {} });
  const widths = measured.text === text ? measured.widths : {};
  const whole = widths.whole;
  const wordWidths = words.map((_, index) => widths[`w${index}`]);
  const complete = whole != null && wordWidths.every((width) => width != null);
  const longestWord = complete ? Math.max(...wordWidths) : 0;

  useEffect(() => {
    if (complete) onMeasure({ whole, longestWord });
    // onMeasure is a state setter in practice; re-reporting on its identity would add nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [complete, whole, longestWord]);

  const measure = (key: string) => (event: LayoutChangeEvent) => {
    const width = Math.ceil(event.nativeEvent.layout.width);
    setMeasured((previous) => {
      const base = previous.text === text ? previous.widths : {};
      return base[key] === width ? previous : { text, widths: { ...base, [key]: width } };
    });
  };

  return (
    <View
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", left: 0, top: 0, height: 0, opacity: 0, overflow: "hidden" }}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", width: 4000 }}>
        <View onLayout={measure("whole")} testID={testID ? `${testID}-whole` : undefined}>
          <Text numberOfLines={1} className={className}>
            {text}
          </Text>
        </View>
        {words.map((word, index) => (
          <View key={`${index}:${word}`} onLayout={measure(`w${index}`)} testID={testID ? `${testID}-word-${index}` : undefined}>
            <Text numberOfLines={1} className={className}>
              {word}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
