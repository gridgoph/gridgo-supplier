import { useCallback, type ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, useFocusEffect, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { History } from "lucide-react-native";

import { AlertsBell } from "@/components/AlertsBell";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { ScreenHeader } from "@/components/ScreenHeader";
import {
  OrdersPill,
  PausedBanner,
  SettlementBreakdown,
  SettlementCard,
  SettlementNote,
} from "@/components/money/WeeklySettlementCards";
import { pagePadding, spacing } from "@/constants/theme";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useShopMoney } from "@/hooks/useShopMoney";
import { useThemeColors } from "@/hooks/useTheme";
import { formatPhpShort as formatPhp } from "@/lib/money";
import { statusPillLabel } from "@/lib/shopStatus";
import {
  dueLine,
  dueState,
  overdueRuleLine,
  pausedBanner,
  payButton,
  payToReopenLine,
  receiptSentLine,
  settlementView,
  weekLabel,
} from "@/lib/weeklySettlement";
import { useSession } from "@/store/session";
import { useShopStatus } from "@/store/shopStatus";
import { MoneyStatement } from "../money-history";

/**
 * Money (the Owner's; Staff and Managers never mount it).
 *
 * With weekly settlement on (report 8CBA54AF, screens M1 and M2) it is one
 * screen: whether new orders are open, the week's settlement and how it was
 * netted, and the one yellow action — pay GRIDGO by QR Ph. Past weeks and the
 * job statement are a page behind it. Unpaid past the deadline, new orders
 * pause and the red banner says why.
 *
 * With weekly settlement off — production's default — Money is the daily
 * statement it was (`MoneyStatement`), with only the open/paused pill added.
 */
export default function MoneyScreen() {
  const money = useShopMoney("week", "statement");
  const status = useShopStatus((s) => s.status);
  const loadStatus = useCallback(() => {
    void useShopStatus.getState().load();
  }, []);
  useFocusEffect(loadStatus);
  useLiveRefresh(["availability", "payouts"], async () => loadStatus());

  const paused =
    money.read?.balances.paused === true || (status != null && statusPillLabel(status, new Date()) === "Paused");
  const pill = money.read || status ? <OrdersPill paused={paused} testID="money-orders-pill" /> : null;

  if (money.rules?.weeklyNettingEnabled) {
    return <WeeklyMoney money={money} paused={paused} pill={pill} />;
  }
  return (
    <MoneyStatement
      key={money.owner}
      money={money}
      masthead={
        <ScreenHeader
          title="Money"
          right={
            <View className="flex-row items-center gap-2">
              {pill}
              <AlertsBell />
            </View>
          }
        />
      }
    />
  );
}

function WeeklyMoney({
  money,
  paused,
  pill,
}: {
  money: ReturnType<typeof useShopMoney>;
  paused: boolean;
  pill: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const shopName = useSession((s) => s.user?.supplierName) || "Your shop";
  const rules = money.rules!;
  const read = money.read;
  const run = read?.weeklySettlement ?? null;
  const pay = read?.payGridgo ?? null;
  const due = pay ? dueState(pay.deadlineAt) : null;
  const overdue = due?.kind === "overdue";
  const moneyPaused = Boolean(pay) && (read?.balances.paused === true || (overdue && rules.overduePauseEnabled));
  const view = run ? settlementView(run, pay?.amountMinor ?? null) : null;
  const subtitle = run ? `${shopName} · ${weekLabel(run.period)}` : shopName;
  const button = pay && !pay.receipt ? payButton(pay.amountMinor, money.gatewayName) : null;
  const banner = moneyPaused && pay ? pausedBanner(pay.amountMinor, due?.date ?? null) : null;
  const note = pay?.receipt
    ? receiptSentLine(pay.receipt.reviewBy)
    : moneyPaused
      ? payToReopenLine(rules)
      : pay || view?.direction === "shop_pays"
        ? overdueRuleLine(rules)
        : null;
  const history = (
    <Pressable
      onPress={() => router.push("/money-history" as Href)}
      accessibilityRole="button"
      accessibilityLabel="Past weeks and payouts"
      className="h-11 w-11 items-center justify-center"
      testID="money-history-link"
    >
      <History size={20} color={colors.textSecondary} aria-hidden />
    </Pressable>
  );

  return (
    <View className="gg-screen">
      <ScrollView
        testID="weekly-money-scroll"
        className="flex-1"
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: pagePadding }}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <ScreenHeader title="Money" subtitle={subtitle} right={pill} />
        <View className="gap-3">
          {money.failed ? (
            <Pressable onPress={() => void money.reload()} accessibilityRole="button" className="gg-touch justify-center">
              <Text className="text-body text-text-secondary" accessibilityLiveRegion="polite">
                Couldn’t refresh Money. Figures may be out of date. Tap to retry.
              </Text>
            </Pressable>
          ) : null}
          {banner ? <PausedBanner title={banner.title} body={banner.body} /> : null}
          {!money.settled ? (
            <View className="gg-card gap-3" accessible accessibilityLabel="Loading weekly settlement">
              <SkeletonBlock className="h-4 w-1/2" />
              <SkeletonBlock className="h-9 w-2/3" />
              <SkeletonBlock className="h-4 w-3/4" />
            </View>
          ) : money.failed && !read ? null : view ? (
            <>
              <SettlementCard
                view={view}
                due={pay && due ? dueLine(due) : null}
                overdue={moneyPaused || overdue}
                paid={!pay && view.direction === "shop_pays"}
                corner={history}
              />
              <SettlementBreakdown view={view} explain={!banner} />
            </>
          ) : pay ? (
            <SettlementCard
              view={{
                heading: "You pay GRIDGO",
                amount: formatPhp(pay.amountMinor),
                direction: "shop_pays",
                rows: [],
                totalLabel: "",
                total: "",
                explanation: "",
              }}
              due={due ? dueLine(due) : null}
              overdue={moneyPaused || overdue}
              corner={history}
            />
          ) : (
            <View className="gg-card gap-1" testID="weekly-settlement-empty">
              <Text className="text-overline text-text-muted">WEEKLY SETTLEMENT</Text>
              <Text className="text-body-lg text-text-primary">Nothing to settle yet</Text>
              <Text className="text-body text-text-secondary">
                Every week GRIDGO takes its fees on your cash orders out of what it owes you for QR
                orders, and settles the rest.
              </Text>
              <View className="absolute right-1 top-1">{history}</View>
            </View>
          )}
          {note ? <SettlementNote text={note} testID="weekly-settlement-note" /> : null}
        </View>
        <View className="flex-1" />
        {button ? (
          <View className="pt-4" style={{ paddingBottom: spacing.md }}>
            <PrimaryButton
              label={button.label}
              hint={button.hint}
              onPress={() => router.push("/pay-gridgo" as Href)}
              testID="money-pay-gridgo"
            />
          </View>
        ) : (
          <View style={{ height: insets.bottom ? 0 : spacing.md }} />
        )}
      </ScrollView>
    </View>
  );
}
