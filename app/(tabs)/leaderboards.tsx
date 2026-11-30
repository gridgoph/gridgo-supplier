import { useState } from "react";
import { FlatList, Text, View } from "react-native";
import { router, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { SkeletonBlock } from "@/components/Skeleton";
import {
  DistancePill,
  LeaderboardRowItem,
  NotRankedCard,
  OwnRankCard,
  PeriodSwitch,
} from "@/components/leaderboard/LeaderboardCards";
import { spacing } from "@/constants/theme";
import { useShopLeaderboard } from "@/hooks/useShopLeaderboard";
import { eligibilityLine, withinLabel, type LeaderboardPeriod } from "@/lib/leaderboard";
import { askPick } from "@/store/sheets";

/**
 * Leaderboards: where the shop stands among shops near it (report 862A3564,
 * screens 6 and 6.2). The Owner's only — the place is guarded out for Staff and
 * Managers, and GRIDGO refuses them the board anyway.
 *
 * The page never scrolls: the header, the period switch and the shop's own card
 * stay put, and only the list of shops moves under them when a busy area has
 * more shops than one screen holds.
 */
export default function LeaderboardsScreen() {
  const insets = useSafeAreaInsets();
  const [period, setPeriod] = useState<LeaderboardPeriod>("week");
  const { board, status, reload } = useShopLeaderboard(period);

  const openScore = () => router.push(`/score?period=${period}` as Href);

  // GRIDGO draws every shop's board over one distance it sets; there is no
  // other to choose, so the panel shows that one, chosen.
  const openDistance = async () => {
    if (!board) return;
    const label = withinLabel(board.radiusKm);
    await askPick({
      title: "Shops near you",
      body: "GRIDGO ranks your shop against shops within this distance.",
      options: [{ value: "radius", label }],
      selected: "radius",
      cancelLabel: "Close",
    });
  };

  const ranked = board?.own.rank != null;

  return (
    <View className="gg-screen px-4" style={{ paddingTop: insets.top + spacing.md }}>
      <View className="mb-4 flex-row items-center justify-between gap-3">
        <Text className="text-h1 text-text-primary">Leaderboard</Text>
        {board ? <DistancePill label={withinLabel(board.radiusKm)} onPress={() => void openDistance()} /> : null}
      </View>
      <View className="mb-4">
        <PeriodSwitch value={period} onChange={setPeriod} />
      </View>

      {board ? (
        <>
          <View className="mb-4">
            {ranked ? <OwnRankCard board={board} onPress={openScore} /> : <NotRankedCard board={board} />}
          </View>
          <View className="mb-2 flex-row justify-between px-1">
            <Text className="text-overline text-text-muted">SHOP</Text>
            <Text className="text-overline text-text-muted">SCORE</Text>
          </View>
          <FlatList
            className="flex-1"
            data={board.rows}
            keyExtractor={(row) => row.supplierId}
            renderItem={({ item }) => (
              <LeaderboardRowItem row={item} onPress={item.isOwn ? openScore : undefined} />
            )}
            ItemSeparatorComponent={() => <View className="h-2" />}
            ListFooterComponent={
              <Text className="mb-4 mt-3 text-center text-body text-text-muted" testID="leaderboard-footer">
                {eligibilityLine(board.minimumOrders)}
              </Text>
            }
            showsVerticalScrollIndicator={false}
            testID="leaderboard-list"
          />
        </>
      ) : status === "failed" ? (
        <ErrorNotice message="The leaderboard did not load. Check your connection." onRetry={() => void reload()} />
      ) : status === "unavailable" ? (
        <EmptyState
          title="The leaderboard is not open yet"
          body="When GRIDGO opens it, you will see where your shop stands among shops near you."
        />
      ) : (
        <View className="gap-2" testID="leaderboard-loading">
          <SkeletonBlock className="mb-2 h-32 w-full rounded-card" />
          {[0, 1, 2, 3, 4].map((key) => (
            <SkeletonBlock key={key} className="h-14 w-full rounded-md" />
          ))}
        </View>
      )}
    </View>
  );
}
