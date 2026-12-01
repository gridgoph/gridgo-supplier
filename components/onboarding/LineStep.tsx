import { Stack } from "expo-router";
import { useState, type ReactNode, type Ref } from "react";
import { Platform, Text, View, type LayoutChangeEvent } from "react-native";
import { KeyboardStickyView, type KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FormScrollView } from "@/components/FormScrollView";
import { colors, spacing } from "@/constants/theme";
import { useThemeName } from "@/hooks/useTheme";
import { LINE_STEPS } from "@/lib/shopOnboarding";

type Props = {
  /** "Step 3 of 7", "Step 4 of 7 · Home printer", "All set". */
  label: string;
  /** How many of the seven segments are lit. */
  filled: number;
  title: string;
  lede?: string;
  /** Bisaya, under the lede. */
  local?: string;
  children?: ReactNode;
  /** The action zone, pinned to the bottom. One primary control. */
  footer?: ReactNode;
  overlay?: ReactNode;
  /** No way back: the finish screen. The label is drawn in the page instead. */
  final?: boolean;
  scrollRef?: Ref<KeyboardAwareScrollViewRef>;
  /** Content padding: the map step owns its own gaps. */
  contentClassName?: string;
  /** The map step: its picker owns its horizontal padding. */
  fill?: boolean;
};

/**
 * One step of the straight onboarding line (report 2EBCAAF0).
 *
 * The stack header keeps the platform's own back control and carries the
 * step count on its right, as the report draws it; the seven segments under
 * it are the line's progress, lit yellow — the active stepper is one of the
 * places the yellow rule allows. The action sits at the bottom and rides
 * the keyboard. Every step is built to fit one phone screen from 360×740;
 * the scroll view underneath only moves when the keyboard or a large text
 * size takes the room away.
 */
export function LineStep({
  label,
  filled,
  title,
  lede,
  local,
  children,
  footer,
  overlay,
  final = false,
  scrollRef,
  contentClassName = "gap-4 pb-4 pt-5",
  fill = false,
}: Props) {
  const insets = useSafeAreaInsets();
  const scheme = useThemeName();
  const token = colors[scheme];
  const [footerHeight, setFooterHeight] = useState(0);

  const onFooterLayout = (event: LayoutChangeEvent) => setFooterHeight(event.nativeEvent.layout.height);

  return (
    <View className="gg-screen">
      <Stack.Screen
        options={
          final
            ? { headerShown: false, gestureEnabled: false }
            : {
                headerTitle: "",
                headerStyle: { backgroundColor: token.canvas },
                headerRight: () => (
                  <Text
                    className="text-body font-medium text-text-secondary"
                    // The web header draws its right slot flush to the edge; native insets it.
                    style={Platform.OS === "web" ? { paddingRight: spacing.lg } : undefined}
                    testID="line-step-label"
                  >
                    {label}
                  </Text>
                ),
              }
        }
      />
      {final ? (
        <View className="gg-page items-end" style={{ paddingTop: insets.top + spacing.lg }}>
          <Text className="text-body font-medium text-text-secondary" testID="line-step-label">
            {label}
          </Text>
        </View>
      ) : null}
      <View className="gg-page pb-1 pt-3">
        <View
          className="flex-row gap-1.5"
          accessibilityRole="progressbar"
          accessibilityLabel={label}
          accessibilityValue={{ min: 0, max: LINE_STEPS, now: filled }}
        >
          {Array.from({ length: LINE_STEPS }, (_, position) => (
            <View
              key={position}
              testID={position < filled ? "line-segment-lit" : "line-segment"}
              className={position < filled ? "h-1 flex-1 rounded-pill bg-action-yellow" : "h-1 flex-1 rounded-pill bg-outline"}
            />
          ))}
        </View>
      </View>

      <FormScrollView
        scrollRef={scrollRef}
        contentClassName={fill ? contentClassName : `gg-page ${contentClassName}`}
        bottomOffset={Math.max(footerHeight - insets.bottom, 0) + spacing.md}
      >
        <View className={fill ? "gg-page gap-1" : "gap-1"}>
          <Text className="text-h1 text-text-primary" accessibilityRole="header">
            {title}
          </Text>
          {lede ? <Text className="text-body-lg text-text-secondary">{lede}</Text> : null}
          {local ? <Text className="text-body-lg text-text-secondary">{local}</Text> : null}
        </View>
        {children}
      </FormScrollView>

      {footer ? (
        <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
          <View
            className="gg-page gap-3 bg-canvas pt-3"
            style={{ paddingBottom: insets.bottom + spacing.lg }}
            onLayout={onFooterLayout}
          >
            {footer}
          </View>
        </KeyboardStickyView>
      ) : null}

      {overlay}
    </View>
  );
}
