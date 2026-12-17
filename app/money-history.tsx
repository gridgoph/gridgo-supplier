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
          ) : money.balancesLoading ? (
            <BalancesPlaceholder />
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

/**
 * A placeholder bar sized by the real type step so the skeleton card and
 * sections grow with system text size instead of holding fixed pixel heights.
 */
function ScaledBar({ textClass, widthClass }: { textClass: string; widthClass: string }) {
  return (
    <View className={`relative justify-center ${widthClass}`} aria-hidden>
      <Text className={`${textClass} opacity-0`} aria-hidden importantForAccessibility="no">
        {"\u200B"}
      </Text>
      <SkeletonBlock className="absolute inset-x-0 bottom-0.5 top-0.5" />
    </View>
  );
}

/**
 * Mirrors the loaded statement order above "Still to reach you": balance card,
 * Week/Month switch, Payment methods, Pay by job, History, and the "Job
 * earnings" heading, so the job statement starts below the first screen while
 * balances load.
 */
function BalancesPlaceholder() {
  return (
    <View accessible accessibilityLabel="Loading balances" testID="money-balances-skeleton">
      <View className="mb-8 gap-6">
        <View className="gg-card gap-4" testID="money-balances-card-skeleton">
          <View className="gap-3">
            {[0, 1].map((row) => (
              <View key={row} className="flex-row items-center justify-between gap-3">
                <View className="min-w-0 flex-1 gap-0.5">
                  <ScaledBar textClass="text-body" widthClass="w-2/5" />
                  <ScaledBar textClass="text-caption" widthClass="w-3/4" />
                </View>
                <ScaledBar textClass="text-body-lg" widthClass="w-20" />
              </View>
            ))}
          </View>
          <View className="h-0.5 bg-outline-subtle" />
          <View className="flex-row items-center justify-between gap-3">
            <ScaledBar textClass="text-body-lg" widthClass="w-1/3" />
            <ScaledBar textClass="text-h1" widthClass="w-28" />
          </View>
          <ScaledBar textClass="text-caption" widthClass="w-2/3" />
        </View>

        <View
          className="flex-row gap-1 rounded-field border border-outline bg-surface-variant p-1"
          testID="money-period-skeleton"
        >
          <View className="min-h-11 flex-1 items-center justify-center rounded-sm bg-surface-high px-2 py-2">
            <ScaledBar textClass="text-button" widthClass="w-12" />
          </View>
          <View className="min-h-11 flex-1 items-center justify-center rounded-sm px-2 py-2">
            <ScaledBar textClass="text-body" widthClass="w-14" />
          </View>
        </View>

        <View className="gap-3" testID="money-methods-skeleton">
          <ScaledBar textClass="text-h3" widthClass="w-2/5" />
          <View className="gg-card gap-3">
            <View className="gap-1">
              <View className="flex-row items-center justify-between gap-3">
                <ScaledBar textClass="text-body" widthClass="w-1/3" />
                <ScaledBar textClass="text-body" widthClass="w-14" />
              </View>
              <SkeletonBlock className="h-2 w-full rounded-pill" />
            </View>
          </View>
        </View>

        <View className="gap-3" testID="money-pay-by-job-skeleton">
          <ScaledBar textClass="text-h3" widthClass="w-1/3" />
          <View className="gg-card gap-3">
            {[0, 1].map((row) => (
              <View key={row}>
                {row > 0 ? <View className="gg-divider mb-3" /> : null}
                <View className="gap-1">
                  <View className="flex-row items-center justify-between gap-3">
                    <ScaledBar textClass="text-body" widthClass="w-2/5" />
                    <ScaledBar textClass="text-body" widthClass="w-20" />
                  </View>
                  <ScaledBar textClass="text-caption" widthClass="w-3/5" />
                </View>
              </View>
            ))}
          </View>
        </View>

        <View className="gap-3" testID="money-history-skeleton">
          <ScaledBar textClass="text-h3" widthClass="w-1/4" />
          <View className="flex-row gap-1 rounded-field border border-outline bg-surface-variant p-1">
            {[0, 1, 2, 3].map((tab) => (
              <View
                key={tab}
                className={
                  tab === 0
                    ? "min-h-11 flex-1 items-center justify-center rounded-sm bg-surface-high px-2 py-2"
                    : "min-h-11 flex-1 items-center justify-center rounded-sm px-2 py-2"
                }
              >
                <ScaledBar textClass="text-body" widthClass="w-10" />
              </View>
            ))}
          </View>
          <View className="gg-card gap-3">
            <View className="flex-row items-center justify-between gap-3">
              <View className="min-w-0 flex-1 gap-0.5">
                <ScaledBar textClass="text-body" widthClass="w-1/2" />
                <ScaledBar textClass="text-caption" widthClass="w-2/3" />
              </View>
              <ScaledBar textClass="text-body" widthClass="w-16" />
            </View>
          </View>
        </View>
      </View>

      <View className="mb-3" testID="money-job-earnings-skeleton">
        <ScaledBar textClass="text-h3" widthClass="w-1/3" />
      </View>
    </View>
  );
}
