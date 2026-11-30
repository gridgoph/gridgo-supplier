import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { X } from "lucide-react-native";

import { ErrorNotice } from "@/components/ErrorNotice";
import { PrimaryButton } from "@/components/PrimaryButton";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SecondaryButton } from "@/components/SecondaryButton";
import { OrdersPill, useErrorTint } from "@/components/money/WeeklySettlementCards";
import { spacing } from "@/constants/theme";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import { missedJobLines, pausedCard, PERFORMANCE_NOTE, performanceLabel, type PerformanceBand } from "@/lib/missedJobs";
import type { ShopPerformance } from "@/lib/shopStatus";
import { useShopStatus } from "@/store/shopStatus";

/**
 * Jobs while GRIDGO has paused the shop for missed jobs (report 8CBA54AF,
 * screen J1): the red card, the jobs missed today, this week's performance,
 * and the owner's two answers. Accepted jobs carry on — "Stay closed for
 * today" brings the floor back with them on it, closed to new jobs until
 * midnight.
 */
export function MissedJobsPaused({ shopName, performance }: { shopName: string; performance: ShopPerformance }) {
  const colors = useThemeColors();
  const tint = useErrorTint();
  const saving = useShopStatus((s) => s.saving);
  const [error, setError] = useState<string | null>(null);
  const [rules, setRules] = useState<{ limit: number; seconds: number }>({ limit: 3, seconds: 60 });

  useEffect(() => {
    let live = true;
    void api.getShopMoneySettings().then(({ rules: next }) => {
      if (live && next) setRules({ limit: next.missedJobLimit, seconds: next.acceptanceSeconds });
    });
    return () => {
      live = false;
    };
  }, []);

  const card = pausedCard(performance.consecutiveMisses || rules.limit);
  // One screen: the latest few misses, the rest counted.
  const shown = performance.missedToday.slice(-MISSED_SHOWN);
  const earlier = performance.missedToday.length - shown.length;
  const score = performanceLabel(performance);

  async function answer(missedJobs: "resume" | "closed_today") {
    setError(null);
    const outcome = await useShopStatus.getState().save({ missedJobs });
    if (!outcome.ok && outcome.message) setError(outcome.message);
  }

  return (
    <View className="gg-screen">
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: spacing.md }}
        contentContainerClassName="gg-page"
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        <ScreenHeader title="Jobs" subtitle={shopName} right={<OrdersPill paused testID="jobs-orders-pill" />} />

        <View className="gap-1 rounded-card px-4 py-3" style={tint} testID="missed-jobs-card" accessibilityRole="alert">
          <Text className="text-h3 text-error">{card.title}</Text>
          <Text className="text-body text-error">{card.body}</Text>
        </View>

        {performance.missedToday.length ? (
          <View className="mt-3">
            <Text className="text-overline text-text-muted">MISSED TODAY</Text>
            {shown.map((job) => {
              const lines = missedJobLines(job, rules.seconds);
              return (
                <View key={job.orderId} className="flex-row items-center gap-3 border-b border-outline-subtle py-2">
                  <View className="h-8 w-8 items-center justify-center rounded-pill" style={tint}>
                    <X size={16} color={colors.error} strokeWidth={2.75} aria-hidden />
                  </View>
                  <View className="min-w-0 flex-1">
                    <Text className="text-body font-bold text-text-primary" numberOfLines={1}>
                      {lines.title}
                    </Text>
                    <Text className="text-caption text-text-secondary" numberOfLines={1}>
                      {lines.detail}
                    </Text>
                  </View>
                </View>
              );
            })}
            {earlier > 0 ? (
              <Text className="pt-1 text-caption text-text-muted">
                {`+${earlier} more earlier today`}
              </Text>
            ) : null}
          </View>
        ) : null}

        {score ? (
          <View className="mt-3 gap-2 rounded-card bg-surface-variant px-4 py-3" testID="missed-jobs-performance">
            <View className="flex-row items-baseline justify-between gap-3">
              <Text className="text-body text-text-secondary">Performance this week</Text>
              <Text className={`text-body font-bold ${BAND_TEXT[score.band]}`}>{score.label}</Text>
            </View>
            <View className="h-2 overflow-hidden rounded-pill bg-outline">
              <View className={`h-2 rounded-pill ${BAND_FILL[score.band]}`} style={{ width: `${score.percent}%` }} />
            </View>
            <Text className="text-caption text-text-secondary">{PERFORMANCE_NOTE}</Text>
          </View>
        ) : null}

        <View className="flex-1" />
        {error ? (
          <View className="mt-4">
            <ErrorNotice message={error} />
          </View>
        ) : null}
        <View className="mt-3 gap-2">
          <PrimaryButton
            label="I'm back · resume orders"
            hint="Andam na mi"
            disabled={saving}
            onPress={() => void answer("resume")}
            testID="missed-jobs-resume"
          />
          <SecondaryButton
            label="Stay closed for today"
            disabled={saving}
            onPress={() => void answer("closed_today")}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const MISSED_SHOWN = 3;

const BAND_TEXT: Record<PerformanceBand, string> = {
  good: "text-success",
  fair: "text-warning",
  low: "text-error",
};

const BAND_FILL: Record<PerformanceBand, string> = {
  good: "bg-success",
  fair: "bg-warning",
  low: "bg-error",
};
