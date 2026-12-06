import { Clock } from "lucide-react-native";
import { Text, View } from "react-native";

import { SecondaryButton } from "@/components/SecondaryButton";
import { useThemeColors } from "@/hooks/useTheme";
import type { ReadyPaymentWait } from "@/lib/payment";

/**
 * Said over "It's ready" while GRIDGO has not confirmed the client's payment
 * (`lib/payment.ts` `readyPaymentWait`): whose move it is, and when the button
 * works. Not an error: nothing the shop did was wrong. A wait the job's record
 * cannot clear (a read without payments) offers Check again, which tries the
 * step once more.
 */
export function ReadyWaitsOnPayment({
  wait,
  onCheckAgain,
  busy = false,
}: {
  wait: ReadyPaymentWait;
  onCheckAgain: () => void;
  busy?: boolean;
}) {
  const colors = useThemeColors();
  return (
    <View
      className="gap-3 rounded-field border border-info bg-surface p-3"
      testID="ready-waits-on-payment"
      accessibilityRole="alert"
    >
      <View className="flex-row items-start gap-3">
        <View className="pt-0.5">
          <Clock size={16} color={colors.info} strokeWidth={2} aria-hidden />
        </View>
        <Text className="min-w-0 flex-1 text-body text-text-primary">{wait.text}</Text>
      </View>
      {wait.kind === "retry" ? (
        // It sends the same step as It's ready, so it says what a yes does.
        <SecondaryButton
          label={busy ? "Checking…" : "Check again"}
          hint="Marks it ready if confirmed"
          disabled={busy}
          onPress={onCheckAgain}
        />
      ) : null}
    </View>
  );
}
