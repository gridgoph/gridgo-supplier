import { Bell } from "lucide-react-native";
import { Text, View } from "react-native";
import { Pressable } from "@/components/Pressable";
import { router } from "expo-router";

import { fontFamily } from "@/constants/fonts";
import { radius, spacing, touchTarget, typography } from "@/constants/theme";
import { useAlertsStore } from "@/store/alerts";
import { useSession } from "@/store/session";
import { useThemeColors } from "@/hooks/useTheme";

/**
 * The alerts inbox, from wherever the shop happens to be standing.
 *
 * Alerts used to be a tab, which made an inbox one of the five places a shop
 * lives. It is not a place — it is something a shop glances at while it works,
 * the same way it glances at a phone on the bench — so it moved to the corner
 * of every masthead in the bar and gave its column to the catalogue.
 *
 * It is a real bell, deliberately. The corner of a mobile header is where a
 * bell goes, and the one thing that corner must never be is ambiguous: a shop
 * looking for its alerts should not have to work out that a pill counting
 * today's jobs was the closest thing to them.
 *
 * The badge is the one the tab bar used to draw, to the pixel. A shop learned
 * that mark on the Alerts tab, and a badge that changes shape when it moves
 * teaches the shop nothing except that marks in this app are not to be trusted.
 * Nine and up reads "9+": past that the number stops being a count and starts
 * being a wall, and the answer to either is to open the list.
 */
export function AlertsBell() {
  const colors = useThemeColors();
  const unread = useAlertsStore((s) => s.unreadCount);
  // A shared shop phone carries nobody's personal inbox (store/shopWorker.ts).
  const shared = useSession((s) => s.user?.worker != null);
  const showBadge = unread > 0;
  if (shared) return null;

  return (
    <Pressable
      onPress={() => router.push("/alerts")}
      accessibilityRole="button"
      accessibilityLabel={showBadge ? `Alerts, ${unread} unread` : "Alerts"}
      // The touch box sits inside the page gutter rather than hanging off it,
      // which puts the badge — the loudest thing here, and the only part that
      // overhangs the glyph — exactly on the 16pt margin the title is set to.
      // Styled with tokens inline so this renders identically inside native
      // stack headers (where NativeWind classes do not reach) and tab mastheads.
      style={({ pressed }) => ({
        minWidth: touchTarget,
        minHeight: touchTarget,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View style={{ position: "relative" }}>
        <Bell size={24} strokeWidth={2} color={colors.textPrimary} />
        {showBadge ? (
          <View
            style={{
              position: "absolute",
              right: -10,
              top: -4,
              minHeight: 16,
              minWidth: 16,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: radius.pill,
              backgroundColor: colors.accent,
              paddingHorizontal: spacing.xs,
            }}
          >
            <Text
              maxFontSizeMultiplier={1}
              style={{
                ...typography.nav,
                fontFamily: fontFamily.medium,
                color: colors.accentOn,
              }}
            >
              {unread > 9 ? "9+" : String(unread)}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
