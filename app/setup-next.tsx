import { router } from "expo-router";
import { QrCode, Clock, Store, MapPin, ListChecks, type LucideIcon } from "lucide-react-native";
import { useEffect } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { spacing } from "@/constants/theme";
import { useThemeColors } from "@/hooks/useTheme";
import { nextItemCount } from "@/lib/shopOnboarding";
import { shopAccountKey } from "@/lib/shopContext";
import { closeSetupNudge, remindLater, useSetupNudge } from "@/store/setupNudge";
import { useSession } from "@/store/session";

const ICONS: Record<string, LucideIcon> = {
  payout_qr: QrCode,
  shop_hours: Clock,
  shop_name: Store,
  shop_location: MapPin,
};

/**
 * Older shops: the one thing still missing to show up on the map (report
 * 2EBCAAF0, H1). GRIDGO names the item (`GET /me/supplier-readiness`
 * `onboarding.nextMissing`); this draws only that one, with how many remain,
 * and opens the screen that fixes it. "Remind me later" waits a day, for this
 * item only. Presented by `hooks/useSetupNudgeCheck` over Home.
 */
export default function SetupNextSheet() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const item = useSetupNudge((s) => s.item);
  const remaining = useSetupNudge((s) => s.remaining);
  const accountId = useSession((s) => shopAccountKey(s.user));

  useEffect(() => closeSetupNudge, []);

  if (!item) return null;
  const Icon = ICONS[item.code] ?? ListChecks;
  const segments = Math.max(1, Math.min(remaining, 6));

  return (
    <View className="gap-4 bg-surface px-6 pt-6" style={{ paddingBottom: insets.bottom + spacing.lg }}>
      <View className="flex-row items-center gap-3">
        <Text className="text-body font-medium text-text-secondary">{nextItemCount(remaining)}</Text>
        <View className="min-w-0 flex-1 flex-row gap-1">
          {Array.from({ length: segments }, (_, index) => (
            <View
              key={index}
              className={index === 0 ? "h-1 flex-1 rounded-pill bg-action-yellow" : "h-1 flex-1 rounded-pill bg-outline"}
            />
          ))}
        </View>
      </View>
      <View className="h-14 w-14 items-center justify-center rounded-card bg-surface-variant">
        <Icon size={28} color={colors.brand} aria-hidden />
      </View>
      <View className="gap-2">
        <Text className="text-h1 text-text-primary" accessibilityRole="header">
          {item.title}
        </Text>
        {item.body ? <Text className="text-body-lg text-text-secondary">{item.body}</Text> : null}
        {item.local ? <Text className="text-body text-text-muted">{item.local}</Text> : null}
      </View>
      <PrimaryButton
        label={item.action}
        testID="setup-next-action"
        onPress={() => {
          router.back();
          router.push(item.href);
        }}
      />
      <Pressable
        onPress={() => {
          if (accountId) remindLater(accountId, item.code);
          router.back();
        }}
        accessibilityRole="button"
        className="gg-touch items-center justify-center"
        testID="setup-next-later"
      >
        <Text className="text-body-lg font-medium text-text-secondary underline">Remind me later</Text>
      </Pressable>
    </View>
  );
}
