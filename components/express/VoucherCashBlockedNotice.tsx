import { Text, View } from "react-native";

import { VOUCHER_CASH_BLOCKED_HEADING, type VoucherCashBlocked } from "@/lib/voucherCashBlocked";

/**
 * GRIDGO's message for a voucher order that cannot be paid in cash
 * (`lib/voucherCashBlocked.ts`). It asks for nothing: no client on the way,
 * no PIN entry, no amount to collect.
 */
export function VoucherCashBlockedNotice({ blocked }: { blocked: VoucherCashBlocked }) {
  return (
    <View className="gap-2 rounded-card border border-outline px-4 py-3" accessibilityLiveRegion="polite" testID="voucher-cash-blocked">
      <Text className="text-body-lg font-bold text-text-primary" accessibilityRole="header">
        {VOUCHER_CASH_BLOCKED_HEADING}
      </Text>
      <Text className="text-body text-text-secondary">{blocked.message}</Text>
    </View>
  );
}
