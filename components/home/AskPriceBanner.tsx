import { Text, View } from "react-native";
import { router, type Href } from "expo-router";

import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { NO_PRICES_BANNER as COPY } from "@/lib/askPrice";

/**
 * "Set your Documents prices" (gridgo-api#530), while GRIDGO says the shop has
 * no live Documents Express price. Worded as setup: whether clients can ask
 * the shop today depends on rollout switches this app is not told about.
 * Opens the shop's Documents listing at its Express settings, or the add flow
 * for one, which then continues into Express. Same review as any listing.
 */
export function AskPriceBanner({
  takesYellow,
  href,
  embedded = false,
}: {
  takesYellow: boolean;
  /** `documentsSetupHref`: the Documents listing's Express settings, or the add flow. */
  href: Href;
  /** Inside Home's Not ready card, as its first step: one message, not two cards. */
  embedded?: boolean;
}) {
  const open = () => router.push(href);
  return (
    <View
      className={embedded ? "gap-3" : "mb-4 gap-3 rounded-card border-2 border-action-yellow bg-surface p-4"}
      testID="ask-price-banner"
    >
      <Text className="text-overline font-bold text-brand">{COPY.eyebrow}</Text>
      <Text className="text-h2 text-text-primary">{COPY.title}</Text>
      <Text className="text-body text-text-secondary">{COPY.body}</Text>
      {takesYellow ? (
        <PrimaryButton label={COPY.action} onPress={open} testID="ask-price-banner-action" />
      ) : (
        <SecondaryButton label={COPY.action} onPress={open} />
      )}
    </View>
  );
}
