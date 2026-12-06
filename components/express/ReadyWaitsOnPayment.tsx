import { Clock } from "lucide-react-native";
import { Text, View } from "react-native";

import { useThemeColors } from "@/hooks/useTheme";
import { READY_WAITS_ON_PAYMENT } from "@/lib/payment";

/**
 * Said over "It's ready" while GRIDGO has not confirmed the client's payment
 * (`lib/payment.ts` `readyWaitsOnPayment`): whose move it is, and that the
 * button works once the payment is confirmed. Not an error: nothing the shop
 * did was wrong.
 */
export function ReadyWaitsOnPayment() {
  const colors = useThemeColors();
  return (
    <View
      className="flex-row items-start gap-3 rounded-field border border-info bg-surface p-3"
      testID="ready-waits-on-payment"
      accessibilityRole="alert"
    >
      <View className="pt-0.5">
        <Clock size={16} color={colors.info} strokeWidth={2} aria-hidden />
      </View>
      <Text className="min-w-0 flex-1 text-body text-text-primary">{READY_WAITS_ON_PAYMENT}</Text>
    </View>
  );
}
