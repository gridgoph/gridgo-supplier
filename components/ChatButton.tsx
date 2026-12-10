import { MessageSquare } from "lucide-react-native";
import { Text, View } from "react-native";
import { Pressable } from "@/components/Pressable";
import { router } from "expo-router";

import { fontFamily } from "@/constants/fonts";
import { radius, spacing, touchTarget, typography } from "@/constants/theme";
import { useThemeColors } from "@/hooks/useTheme";
import { isShopStaff, useSession } from "@/store/session";
import { useSupportChatStore } from "@/store/supportChat";

export function ChatButton() {
  const colors = useThemeColors();
  const unread = useSupportChatStore((s) => s.unreadCount);
  const showBadge = unread > 0;
  // Operations chat is the Owner's; GRIDGO refuses it to Staff.
  const staff = useSession((s) => isShopStaff(s.user));
  if (staff) return null;

  return (
    <Pressable
      onPress={() => router.push("/chat")}
      accessibilityRole="button"
      accessibilityLabel={showBadge ? `Chat, ${unread} unread` : "Chat"}
      // Token styles inline so this renders identically inside native stack headers
      // (where NativeWind classes do not reach) and inside tab mastheads.
      style={({ pressed }) => ({
        minWidth: touchTarget,
        minHeight: touchTarget,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View style={{ position: "relative" }}>
        <MessageSquare size={24} strokeWidth={2} color={colors.textPrimary} />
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
