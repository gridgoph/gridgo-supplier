import { X } from "lucide-react-native";
import type { ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Pressable } from "@/components/Pressable";
import { spacing } from "@/constants/theme";
import { useThemeColors } from "@/hooks/useTheme";

type Props = {
  /** What the sheet is asking, as a heading. */
  title: string;
  /** One or two sentences of consequence. */
  body?: string;
  children?: ReactNode;
  /** The actions. One primary, and the way out. */
  footer: ReactNode;
  /**
   * `large` for a sheet that is a commitment of its own (Send agreed price,
   * report 14BC3220 P1-R3): a larger heading, 20pt side insets and the
   * report's closer rhythm between heading, fields and actions.
   */
  titleSize?: "default" | "large";
  /** Optional visible close button beside the sheet title. */
  onClose?: () => void;
  /**
   * What must stay in view while the sheet is up — the price discussion's
   * countdown. The web build draws it over its own scrim, just above the
   * sheet (`onScrim`), as the report does. A native form sheet cannot draw
   * outside its own container, and its scrim dims the screen behind, so on
   * iOS and Android it is the sheet's first row instead.
   */
  peek?: (onScrim: boolean) => ReactNode;
};

/**
 * The inside of a sheet route.
 *
 * The navigator owns the presentation — height, physics, drag-to-dismiss, the
 * scrim and the grabber all come from the platform. This only paints the
 * surface and keeps the same rhythm inside every sheet: what is being asked,
 * what it means, then the actions with room around them.
 *
 * Height is left to the content, so the sheet's own `fitToContents` detent can
 * measure it — nothing here may claim `flex-1`.
 *
 * Bottom padding is the system inset plus one page step: the last action is a
 * real target, not a kiss against the home indicator. Measuring only
 * `max(inset, 16)` sat Sign out on the gesture zone on a gesture-nav phone.
 *
 * iOS is the exception: UIKit already places the sheet's content above the
 * home indicator and adds that inset below the measured detent (painted in the
 * surface colour by `sheetScreenOptions`). Adding it here as well left a tall
 * empty strip under the last action.
 */
export function sheetBottomPadding(insetBottom: number, os: typeof Platform.OS = Platform.OS): number {
  return (os === "ios" ? 0 : insetBottom) + spacing.xl;
}

/**
 * Tallest a list inside a sheet may draw before it scrolls.
 *
 * A content-sized sheet is only as tall as the screen allows, and whatever it
 * cannot fit is cut off with nothing to scroll: Shop hours' half-hour lists
 * stopped at 7:30 AM and 3:00 PM on a small Android phone, with every later
 * time below the navigation bar (gridgo-supplier#216). So a long list is held
 * to the room the screen leaves once the system insets and the sheet's own
 * heading and actions (`SHEET_CHROME`) are taken out, and scrolls inside it.
 * Never more than 60% of the screen, so it still reads as a sheet over the
 * page; never fewer than about three rows.
 */
const SHEET_CHROME = 300;

export function sheetListMaxHeight(
  windowHeight: number,
  insets: { top: number; bottom: number },
): number {
  const room = windowHeight - insets.top - insets.bottom - SHEET_CHROME;
  return Math.max(176, Math.min(Math.round(windowHeight * 0.6), room));
}

export function SheetSurface({ title, body, children, footer, titleSize = "default", onClose, peek }: Props) {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();

  const large = titleSize === "large";
  const surface = (
    <View
      className={large ? "rounded-t-xl border-t border-outline bg-surface px-5" : "rounded-t-card border-t border-outline bg-surface px-4"}
      // The only deliberate platform split in this component: iOS draws its
      // grabber inside the sheet's own top edge, so the heading needs a further
      // 8pt to clear it. Android's bottom sheet puts the handle in its own strip
      // above the content. Everything else — radius, colour, spacing — is one
      // value on both.
      style={{
        paddingTop: Platform.OS === "web" && peek ? 28 : Platform.OS === "ios" ? 24 : 16,
        paddingBottom: sheetBottomPadding(insets.bottom),
      }}
      accessibilityViewIsModal
      testID="sheet-surface"
    >
      {peek && Platform.OS !== "web" ? (
        <View className="mb-4" testID="sheet-peek-inside">
          {peek(false)}
        </View>
      ) : null}
      <View className={large ? "gap-0.5" : "gap-2"}>
        <View className="flex-row items-start justify-between gap-3">
          <Text
            className={large ? "min-w-0 flex-1 text-h2 font-bold text-text-primary" : "min-w-0 flex-1 text-h3 text-text-primary"}
            accessibilityRole="header"
          >
            {title}
          </Text>
          {onClose ? (
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              testID="sheet-close"
              className="gg-touch -mr-2 -mt-2 items-center justify-center rounded-pill"
              style={({ pressed }) => (pressed ? { opacity: 0.6 } : undefined)}
            >
              <X size={20} color={colors.textSecondary} aria-hidden />
            </Pressable>
          ) : null}
        </View>
        {body ? <Text className="text-body text-text-secondary">{body}</Text> : null}
      </View>

      {children ? <View className={large ? "mt-3" : "mt-5"}>{children}</View> : null}

      <View className={large ? "mt-4 gap-4" : "mt-6 gap-3"}>{footer}</View>
    </View>
  );

  // The web build has no native sheet to be presented by, so the route holds
  // the surface at the foot of the screen itself. On iOS and Android the
  // navigator owns that, and claiming the height here would break the sheet's
  // own content-sized detent.
  if (Platform.OS === "web" && peek) {
    return (
      <View className="flex-1 justify-end bg-scrim-strong" testID="sheet-scrim">
        <View className="px-5 pb-3">{peek(true)}</View>
        <View>
          <View className="absolute left-0 right-0 top-2 z-10 items-center" aria-hidden>
            <View className="h-1 w-10 rounded-pill bg-outline" testID="sheet-handle" />
          </View>
          {surface}
        </View>
      </View>
    );
  }

  if (Platform.OS === "web") {
    return (
      <View className="flex-1 justify-end" style={{ backgroundColor: "transparent" }}>
        {surface}
      </View>
    );
  }

  return surface;
}
