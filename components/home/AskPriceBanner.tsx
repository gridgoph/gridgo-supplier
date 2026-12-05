import { Text, View } from "react-native";
import { router, type Href } from "expo-router";

import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { NO_PRICES_BANNER as COPY } from "@/lib/askPrice";

/**
 * "Set your Documents prices" (gridgo-api#530): students can already ask a
 * shop with no live Documents price, and each ask gives the Owner one minute.
 * Setting prices once ahead of time turns those asks into instant orders.
 * Add a product opens the ordinary add flow, so the listing goes through the
 * same review as any other.
 */
export function AskPriceBanner({ takesYellow }: { takesYellow: boolean }) {
  const open = () => router.push("/shop/add" as Href);
  return (
    <View className="mb-4 gap-3 rounded-card border-2 border-action-yellow bg-surface p-4" testID="ask-price-banner">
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
