import { ArrowUp, ChevronDown, SquareCheck, Trophy } from "lucide-react-native";
import { Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { Pressable } from "@/components/Pressable";
import { useThemeColors } from "@/hooks/useTheme";
import {
  declinesLine,
  gapLine,
  medalTone,
  notRankedLine,
  ownLine,
  ownName,
  PART_LABEL,
  partValue,
  qualifyProgress,
  rewardsHeading,
  rowLine,
  rowName,
  scoreLabel,
  type LeaderboardPeriod,
  type LeaderboardRow,
  type ScorePart,
  type ScorePartKey,
  type ShopLeaderboard,
} from "@/lib/leaderboard";

/**
 * The pieces of the Leaderboards place and "Your score" (report 862A3564,
 * screens 6, 6.1 and 6.2). Every number and sentence comes from
 * `lib/leaderboard.ts`; these only draw them.
 */

/** A thin yellow bar on a quiet track. `fill` is 0–1. */
export function ScoreBar({ fill, testID }: { fill: number; testID?: string }) {
  const width = `${Math.round(Math.min(1, Math.max(0, fill)) * 100)}%` as const;
  return (
    <View className="h-1.5 w-full overflow-hidden rounded-pill bg-outline" testID={testID}>
      <View className="h-full rounded-pill bg-action-yellow" style={{ width }} />
    </View>
  );
}

/** "Within 5 km ⌄": the distance the board is drawn over. */
export function DistancePill({ label, onPress }: { label: string; onPress: () => void }) {
  const colors = useThemeColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Distance, ${label}`}
      hitSlop={4}
      className="h-10 flex-row items-center gap-1.5 rounded-pill border border-outline bg-surface px-4"
      style={({ pressed }) => (pressed ? { opacity: 0.6 } : undefined)}
      testID="leaderboard-distance"
    >
      <Text className="text-body-lg font-medium text-text-primary">{label}</Text>
      <ChevronDown size={16} color={colors.textPrimary} strokeWidth={2} />
    </Pressable>
  );
}

const PERIODS: readonly { value: LeaderboardPeriod; label: string }[] = [
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
];

/** This week / This month. The chosen period is filled with the structural accent. */
export function PeriodSwitch({
  value,
  onChange,
}: {
  value: LeaderboardPeriod;
  onChange: (next: LeaderboardPeriod) => void;
}) {
  return (
    <View
      className="flex-row gap-1 rounded-field bg-surface-variant p-1"
      accessibilityRole="radiogroup"
      accessibilityLabel="Period"
    >
      {PERIODS.map((period) => {
        const selected = period.value === value;
        return (
          <Pressable
            key={period.value}
            onPress={() => onChange(period.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={period.label}
            className={
              selected
                ? "min-h-11 flex-1 items-center justify-center rounded-sm bg-accent"
                : "min-h-11 flex-1 items-center justify-center rounded-sm"
            }
            style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
            testID={`leaderboard-period-${period.value}`}
          >
            <Text
              className={
                selected ? "text-body-lg font-bold text-accent-on" : "text-body-lg font-medium text-text-muted"
              }
            >
              {period.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The shop's own card, pinned on top of the board. Tapping it opens "Your score". */
export function OwnRankCard({ board, onPress }: { board: ShopLeaderboard; onPress: () => void }) {
  const { own } = board;
  const gap = gapLine(board);
  const line = ownLine(own);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Your rank, number ${own.rank}, score ${scoreLabel(own.score)}. Open your score.`}
      className="rounded-card border-2 border-action-yellow bg-surface px-4 pb-3 pt-3"
      style={({ pressed }) => (pressed ? { opacity: 0.8 } : undefined)}
      testID="leaderboard-own-card"
    >
      <View className="flex-row items-center gap-3">
        <Text className="text-display font-black text-brand">#{own.rank}</Text>
        <View className="min-w-0 flex-1">
          <Text numberOfLines={1} className="text-body-lg font-bold text-text-primary">
            {ownName(own)}
          </Text>
          {line ? (
            <Text numberOfLines={1} className="text-body text-text-muted">
              {line}
            </Text>
          ) : null}
        </View>
        <View className="items-center">
          <Text className="text-h2 text-text-primary">{scoreLabel(own.score)}</Text>
          <Text className="text-caption text-text-muted">score</Text>
        </View>
      </View>
      <View className="mb-2 mt-2">
        <ScoreBar fill={own.score / 100} />
      </View>
      <Text className="text-body text-text-primary" testID="leaderboard-gap">
        {gap.lead}
        {gap.rank ? <Text className="font-bold">{gap.rank}</Text> : null}
        {gap.tail}
      </Text>
    </Pressable>
  );
}

/** A shop with too few Express orders this period: a dashed card, the count toward the minimum. */
export function NotRankedCard({ board }: { board: ShopLeaderboard }) {
  const colors = useThemeColors();
  const line = notRankedLine(board);
  return (
    <View
      className="rounded-card border-2 border-dashed border-outline bg-surface px-4 pb-3 pt-3"
      testID="leaderboard-not-ranked"
    >
      <View className="flex-row items-center gap-3">
        <View className="h-12 w-12 items-center justify-center rounded-md bg-surface-variant">
          <Trophy size={22} color={colors.brand} strokeWidth={2} />
        </View>
        <View className="min-w-0 flex-1">
          <Text className="text-body-lg font-bold text-text-primary">Not ranked yet</Text>
          <Text numberOfLines={1} className="text-body text-text-muted">
            {ownName(board.own)}
          </Text>
        </View>
      </View>
      <View className="mb-2 mt-3">
        <ScoreBar fill={qualifyProgress(board)} />
      </View>
      <Text className="text-body text-text-primary">
        {line.progress ? <Text className="font-bold">{line.progress}</Text> : null}
        {line.rest}
      </Text>
    </View>
  );
}

/** A rank in a circle: gold, silver and bronze for the first three. */
function RankBadge({ rank }: { rank: number }) {
  const tone = medalTone(rank);
  const fill =
    tone === "gold"
      ? "bg-action-yellow"
      : tone === "silver"
        ? "bg-medal-silver"
        : tone === "bronze"
          ? "bg-medal-bronze"
          : "border border-outline";
  return (
    <View className={`h-8 w-8 items-center justify-center rounded-pill ${fill}`}>
      <Text className={tone ? "text-body font-bold text-action-yellow-on" : "text-body font-bold text-text-primary"}>
        {rank}
      </Text>
    </View>
  );
}

/** One shop on the board. The shop's own row is outlined in yellow. */
export function LeaderboardRowItem({ row, onPress }: { row: LeaderboardRow; onPress?: () => void }) {
  const line = rowLine(row);
  const name = row.isOwn ? `${rowName(row)} · you` : rowName(row);
  const body = (
    <>
      <RankBadge rank={row.rank} />
      <View className="min-w-0 flex-1">
        <Text numberOfLines={1} className="text-body-lg font-bold text-text-primary">
          {name}
        </Text>
        {line ? (
          <Text numberOfLines={1} className="text-caption text-text-muted">
            {line}
          </Text>
        ) : null}
      </View>
      <Text className="text-body-lg font-bold text-text-primary">{scoreLabel(row.score)}</Text>
    </>
  );
  const className = row.isOwn
    ? "min-h-12 flex-row items-center gap-3 rounded-md border-2 border-action-yellow bg-surface-variant px-3 py-1.5"
    : "min-h-12 flex-row items-center gap-3 rounded-md border-2 border-transparent bg-surface-variant px-3 py-1.5";
  if (!onPress) {
    return (
      <View className={className} testID={`leaderboard-row-${row.rank}`}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Your row, number ${row.rank}. Open your score.`}
      className={className}
      style={({ pressed }) => (pressed ? { opacity: 0.8 } : undefined)}
      testID={`leaderboard-row-${row.rank}`}
    >
      {body}
    </Pressable>
  );
}

/** The score in a ring that fills to it. */
export function ScoreRing({ score, size = 88 }: { score: number; size?: number }) {
  const colors = useThemeColors();
  const stroke = 8;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const filled = Math.min(1, Math.max(0, score / 100)) * circumference;
  return (
    <View style={{ width: size, height: size }} className="items-center justify-center" testID="score-ring">
      <Svg width={size} height={size} style={{ position: "absolute" }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.outline} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={colors.actionYellow}
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={`${filled} ${circumference}`}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <Text className="text-h1 text-text-primary">{scoreLabel(score)}</Text>
    </View>
  );
}

/** One part of the score: its weight, its value and how full it is. */
export function ScorePartCard({
  partKey,
  part,
  note,
}: {
  partKey: ScorePartKey;
  part: ScorePart;
  note?: string | null;
}) {
  return (
    <View className="rounded-card bg-surface-variant px-4 py-2.5" testID={`score-part-${partKey}`}>
      <View className="flex-row items-center justify-between gap-3">
        <Text className="min-w-0 flex-1 text-body-lg font-bold text-text-primary">
          {PART_LABEL[partKey]}
          <Text className="font-normal text-text-muted"> · {part.weight}%</Text>
        </Text>
        <Text className="text-body-lg font-bold text-text-primary">{partValue(partKey, part)}</Text>
      </View>
      <View className="mt-2">
        <ScoreBar fill={part.normalized / 100} />
      </View>
      {note ? <Text className="mt-2 text-body text-brand">{note}</Text> : null}
    </View>
  );
}

export function declinesNote(board: ShopLeaderboard): string | null {
  return declinesLine(board.own.declines, board.period);
}

/** What the first places win each month. */
export function TopShopRewards({ monthlyTopCount }: { monthlyTopCount: number }) {
  const colors = useThemeColors();
  const rows = [
    { Icon: Trophy, label: "Top Shop badge students can see" },
    { Icon: ArrowUp, label: "Boosted spot on the map" },
    { Icon: SquareCheck, label: "GRIDGO Top Shop door sticker" },
  ];
  return (
    <View className="gap-2 rounded-card bg-surface-variant px-4 py-3" testID="score-rewards">
      <Text className="text-overline text-text-muted">{rewardsHeading(monthlyTopCount)}</Text>
      {rows.map(({ Icon, label }) => (
        <View key={label} className="flex-row items-center gap-3">
          <Icon size={18} color={colors.brand} strokeWidth={2} />
          <Text className="text-body-lg text-text-primary">{label}</Text>
        </View>
      ))}
    </View>
  );
}
