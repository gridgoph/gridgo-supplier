import type { ReactNode } from "react";
import { Text, View } from "react-native";

import { SkeletonBlock } from "@/components/Skeleton";
import { HowYouEarn } from "@/components/money/HowYouEarn";
import { LaunchBonusCard } from "@/components/money/LaunchBonusCard";
import { MoneyActivity } from "@/components/money/MoneyActivity";
import { ShopBalances } from "@/components/money/ShopBalances";
import { VerifyNoticeCard } from "@/components/verify/VerifyNoticeCard";
import { WaitingPayoutList } from "@/components/verify/WaitingPayoutList";
import { useShopMoney } from "@/hooks/useShopMoney";
import { useShopVerification } from "@/hooks/useShopVerification";
import { launchBonusSummary } from "@/lib/shopMoney";
import { homePapersOnFile, verifiedMissing } from "@/lib/homePrinter";
import { homeMoneyVerifyBanner, missingPapers, moneyVerifyBanner } from "@/lib/shopVerification";
import { useHomePrinter } from "@/store/homePrinter";
import { PayoutView } from "./payout";

/**
 * Past weeks and payouts: the shop's balances, activity and earnings by job.
 * Pushed from Money while weekly settlement is on,
 * because that Money is one screen with no room to scroll a history.
 */
export default function MoneyHistoryScreen() {
  const money = useShopMoney("week", "statement");
  return <MoneyStatement key={money.owner} money={money} />;
}

/**
 * The statement itself (gridgo-supplier#269, gridgo-api#416): balances, the
 * period's activity, "How you earn" and the staged statement. With weekly
 * settlement off it is the Money tab, under the tab's own masthead.
 */
export function MoneyStatement({
  masthead,
  money,
}: {
  masthead?: ReactNode;
  money: ReturnType<typeof useShopMoney>;
}) {
  // While the shop is not verified: how much of the cap is used, and which
  // staged payments wait on verification. Kept off the receiving-QR screen.
  const { read } = useShopVerification();
  // A home printer's Verified papers are not a shop's (gridgo-api#412).
  const home = useHomePrinter((s) => s.home);
  const banner = !read
    ? null
    : home
      ? homeMoneyVerifyBanner(read.verification, verifiedMissing(homePapersOnFile(read.files)))
      : moneyVerifyBanner(read.verification, missingPapers(read.files));
  const bonus = money.read ? launchBonusSummary(money.read.jobs) : null;

  return (
    <PayoutView
      masthead={masthead ?? <View className="h-4" />}
      refreshMoney={money.reload}
      moneyFailed={money.failed}
      header={
        <>
          {banner ? (
            <View className="mb-4">
              <VerifyNoticeCard notice={banner} testID="money-verify-banner" />
            </View>
          ) : null}
          {money.read ? (
            <View className="mb-8 gap-6">
              <ShopBalances
                balances={money.read.balances}
                schedule={money.schedule}
                payGridgo={money.read.payGridgo}
              />
              {bonus ? <LaunchBonusCard summary={bonus} /> : null}
              <MoneyActivity read={money.read} period={money.period} onPeriod={money.onPeriod} />
              <HowYouEarn schedule={money.schedule} />
            </View>
          ) : !money.settled ? (
            <View
              className="gg-card mb-8 gap-4"
              accessible
              accessibilityLabel="Loading balances"
              testID="money-balances-skeleton"
            >
              <View className="gap-3">
                {[0, 1].map((row) => (
                  <View key={row} className="flex-row items-center justify-between gap-3">
                    <View className="min-w-0 flex-1 gap-1.5">
                      <SkeletonBlock className="h-4 w-2/5" />
                      <SkeletonBlock className="h-3 w-3/4" />
                    </View>
                    <SkeletonBlock className="h-5 w-20" />
                  </View>
                ))}
              </View>
              <View className="gg-divider" />
              <View className="flex-row items-center justify-between gap-3">
                <SkeletonBlock className="h-5 w-1/3" />
                <SkeletonBlock className="h-8 w-28" />
              </View>
              <SkeletonBlock className="h-3 w-2/3" />
            </View>
          ) : null}
          {read?.waiting.length ? (
            <View className="mb-4">
              <WaitingPayoutList waiting={read.waiting} />
            </View>
          ) : null}
          {money.read ? (
            <Text className="mb-3 text-h3 text-text-primary">Job earnings</Text>
          ) : null}
        </>
      }
    />
  );
}
