import { ArrowLeft } from "lucide-react-native";
import { Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { SkeletonBlock } from "@/components/Skeleton";
import {
  declinesNote,
  ScorePartCard,
  ScoreRing,
  TopShopRewards,
} from "@/components/leaderboard/LeaderboardCards";
import { spacing } from "@/constants/theme";
import { useShopLeaderboard } from "@/hooks/useShopLeaderboard";
import { useThemeColors } from "@/hooks/useTheme";
import { rankHeadline, SCORE_PARTS, type LeaderboardPeriod } from "@/lib/leaderboard";

/**
 * "Your score" (report 862A3564, screen 6.1): the ring, the rank, each part
 * with its weight and value, the declines line and what the top shops win.
 * A page inside Leaderboards, so the bar stays lit on that place. It fits one
 * phone screen and never scrolls.
 */
export default function ScoreScreen() {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const params = useLocalSearchParams<{ period?: string }>();
  const period: LeaderboardPeriod = params.period === "month" ? "month" : "week";
  const { board, status, reload } = useShopLeaderboard(period);

  const back = () => {
    if (router.canGoBack()) router.back();
    else router.navigate("/leaderboards" as Href);
  };

  return (
    <View className="gg-screen px-4" style={{ paddingTop: insets.top + spacing.md }}>
      <View className="mb-4 flex-row items-center gap-3">
        <Pressable
          onPress={back}
          accessibilityRole="button"
          accessibilityLabel="Back to Leaderboard"
          hitSlop={8}
          className="gg-touch -ml-2 items-center justify-center"
          style={({ pressed }) => (pressed ? { opacity: 0.6 } : undefined)}
          testID="score-back"
        >
          <ArrowLeft size={24} color={colors.textPrimary} strokeWidth={2} />
        </Pressable>
        <Text className="text-h1 text-text-primary">Your score</Text>
      </View>

      {board ? (
        <View className="gap-2">
          <View className="flex-row items-center gap-4 rounded-card bg-surface-variant px-4 py-3" testID="score-summary">
            <ScoreRing score={board.own.score} />
            <View className="min-w-0 flex-1">
              <Text className="text-body-lg font-bold text-text-primary">{rankHeadline(board)}</Text>
              <Text className="text-body text-text-muted">
                Your score comes from what students feel, not how big your shop is.
              </Text>
            </View>
          </View>
          {SCORE_PARTS.map((key) => (
            <ScorePartCard
              key={key}
              partKey={key}
              part={board.own.parts[key]}
              note={key === "acceptance" ? declinesNote(board) : null}
            />
          ))}
          <TopShopRewards monthlyTopCount={board.monthlyTopCount} />
        </View>
      ) : status === "failed" || status === "unavailable" ? (
        <ErrorNotice message="Your score did not load. Check your connection." onRetry={() => void reload()} />
      ) : (
        <View className="gap-2" testID="score-loading">
          <SkeletonBlock className="h-28 w-full rounded-card" />
          {[0, 1, 2, 3].map((key) => (
            <SkeletonBlock key={key} className="h-16 w-full rounded-card" />
          ))}
        </View>
      )}
    </View>
  );
}
