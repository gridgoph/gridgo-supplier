import { Text, View } from "react-native";
import { CircleCheck, CircleSlash } from "lucide-react-native";

import { CountdownPill } from "@/components/express/CountdownPill";
import { useThemeColors } from "@/hooks/useTheme";
import { discussionResult, isDiscussing, listedPriceLine, type PriceDiscussion } from "@/lib/priceDiscussion";

/**
 * The yellow bar at the top of the Express chat while the price is being
 * discussed (report 14BC3220, P1-R2): "Discussing price", the shop's listed
 * price in its unit, and the five minutes as a pill. When it ends the same
 * strip says how: "Client agreed. It's on To do." or "No deal." (with "It went
 * to another shop." once GRIDGO says so) — neither counts against the shop.
 *
 * Staff and Managers never see the shop's money, so for them the bar says
 * only that the price is being discussed.
 */
export function PriceDiscussionBar({
  discussion,
  staff,
  onExpire,
}: {
  discussion: PriceDiscussion;
  staff: boolean;
  onExpire?: () => void;
}) {
  const colors = useThemeColors();

  if (isDiscussing(discussion)) {
    const listed = staff ? null : listedPriceLine(discussion);
    return (
      <View
        className="flex-row items-center gap-3 border-b border-action-yellow bg-action-yellow-soft px-4 py-2.5"
        testID="price-discussion-bar"
      >
        {/* 18pt lines, as P1-R2 sets the bar: two lines and the pill in 57pt. */}
        <Text className="min-w-0 flex-1 text-body text-text-primary" style={{ lineHeight: 18 }} accessibilityLiveRegion="polite">
          <Text className="font-bold">Discussing price</Text>
          {listed ? ` · ${listed}` : discussion.status === "price_sent" ? " · Price sent" : ""}
        </Text>
        {discussion.deadlineAt ? (
          <CountdownPill
            deadlineAt={discussion.deadlineAt}
            purpose="left to agree a price"
            onExpire={onExpire}
            testID="price-discussion-clock"
          />
        ) : null}
      </View>
    );
  }

  const result = discussionResult(discussion);
  if (!result) return null;
  const Icon = result.tone === "success" ? CircleCheck : CircleSlash;
  return (
    <View
      className="flex-row items-center gap-3 border-b border-outline bg-surface-variant px-4 py-3"
      accessibilityLiveRegion="polite"
      testID="price-discussion-result"
    >
      <Icon size={20} color={result.tone === "success" ? colors.success : colors.textMuted} strokeWidth={2} aria-hidden />
      <Text className="min-w-0 flex-1 text-body-lg text-text-primary">
        <Text className="font-bold">{result.title}</Text>
        {result.line ? ` ${result.line}` : null}
      </Text>
    </View>
  );
}
