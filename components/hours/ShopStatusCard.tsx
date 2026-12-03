import { CircleCheck, CirclePause, Clock, TriangleAlert, type LucideIcon } from "lucide-react-native";
import { Text, View } from "react-native";

import { ShopDayRuler } from "@/components/ShopDayRuler";
import { useThemeColors } from "@/hooks/useTheme";
import { closureOnDay, dayWindow, manilaClock, shopStatus, type ShopHours, type ShopStatus } from "@/lib/shopHours";

const MARK: Record<ShopStatus["state"], { icon: LucideIcon; token: "success" | "warning" | "textSecondary" }> = {
  open: { icon: CircleCheck, token: "success" },
  closed: { icon: Clock, token: "textSecondary" },
  temporarily_closed: { icon: CirclePause, token: "warning" },
  unreadable: { icon: TriangleAlert, token: "warning" },
};

/**
 * Open now or not, and today drawn as a bar.
 *
 * One line says it — "Open now · closes 6:00 PM" — with the state's icon and
 * colour beside it (UX review S-11): a chip, a title and a sentence used to say
 * "open" three times before the bar said it a fourth.
 */
export function ShopStatusCard({ hours, now }: { hours: ShopHours; now: Date }) {
  const colors = useThemeColors();
  const status = shopStatus(hours, now);
  const mark = MARK[status.state];
  const Icon = mark.icon;
  const clock = manilaClock(now);
  // Nothing is drawn open on a closure date or while closed for a while.
  const shut = hours.temporarilyClosed || closureOnDay(hours.closures, clock.dayKey) != null;
  const today = shut ? null : dayWindow(hours, clock.weekday);
  const extension = hours.todayExtension?.day === clock.dayKey ? hours.todayExtension : null;

  return (
    <View className="gg-card gap-4" accessibilityLiveRegion="polite">
      <View className="gap-1">
        <View className="flex-row items-center gap-2">
          <Icon size={20} color={colors[mark.token]} strokeWidth={2} aria-hidden />
          <Text className="min-w-0 flex-1 text-h3 text-text-primary" accessibilityRole="header" testID="shop-status-headline">
            {status.headline}
          </Text>
        </View>
        {status.note ? <Text className="text-body text-text-secondary">{status.note}</Text> : null}
      </View>
      {status.state === "unreadable" ? null : (
        <ShopDayRuler
          opensMinute={today?.opensMinute ?? null}
          closesMinute={today?.closesMinute ?? null}
          extensionUntil={shut ? null : (extension?.closesMinute ?? null)}
          nowMinute={clock.minute}
        />
      )}
      <Text className="text-caption text-text-muted">Times are Philippine time.</Text>
    </View>
  );
}
