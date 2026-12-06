import { Text, View } from "react-native";
import { router } from "expo-router";

import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { useAddProductsHref } from "@/hooks/useAddProductsHref";
import { PRODUCT_NUDGE_COPY as COPY } from "@/lib/productNudge";

type Props = {
  /** What a student sees of the shop's Express documents ("Live", "Pending review"…). */
  documents: { label: string; live: boolean };
  /** The yellow, unless the day's work already holds it. */
  takesYellow: boolean;
};

/**
 * "More orders waiting" and "What students see now" (report 32D616D3), for a
 * shop that only takes Express documents. Add a product opens the ordinary
 * add flow, so a new product goes through the same review as any other.
 */
export function MoreOrdersCard({ documents, takesYellow }: Props) {
  const addHref = useAddProductsHref();
  const add = () => router.push(addHref);
  return (
    <View testID="more-orders-card">
      <View className="gap-3 rounded-card border-2 border-action-yellow bg-surface p-4">
        <Text className="text-overline font-bold text-brand">{COPY.eyebrow}</Text>
        <Text className="text-h2 text-text-primary">{COPY.title}</Text>
        <Text className="text-body text-text-secondary">{COPY.body}</Text>
        {takesYellow ? (
          <PrimaryButton label={COPY.action} hint={COPY.actionHint} onPress={add} testID="more-orders-add" />
        ) : (
          <SecondaryButton
            label={COPY.action}
            accessibilityLabel={COPY.action}
            hint={COPY.actionHint}
            onPress={add}
          />
        )}
      </View>

      <Text className="mt-6 text-overline text-text-muted">{COPY.seeNow}</Text>
      <View className="mt-2 gap-2">
        <View className="min-h-12 flex-row items-center gap-2 rounded-field bg-surface-variant px-4 py-3">
          <Text className="text-body-lg text-text-primary">{COPY.documents}</Text>
          <View className="rounded-pill bg-action-yellow px-2">
            <Text className="text-caption font-bold text-action-yellow-on">{COPY.express}</Text>
          </View>
          <Text
            className={`ml-auto text-body-lg font-bold ${documents.live ? "text-success" : "text-text-muted"}`}
            testID="more-orders-documents-standing"
          >
            {documents.label}
          </Text>
        </View>
        <View className="min-h-12 flex-row items-center gap-2 rounded-field border border-dashed border-outline px-4 py-3">
          <Text className="min-w-0 flex-1 text-body-lg text-text-secondary" numberOfLines={1}>
            {COPY.others}
          </Text>
          <Text className="text-body-lg text-text-secondary">{COPY.notListed}</Text>
        </View>
      </View>
    </View>
  );
}
