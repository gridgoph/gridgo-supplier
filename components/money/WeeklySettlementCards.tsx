import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { CircleAlert, CircleCheck } from "lucide-react-native";

import { useThemeColors, useThemeName } from "@/hooks/useTheme";
import type { BreakdownRow, SettlementView } from "@/lib/weeklySettlement";

/**
 * The pieces of Money's weekly settlement (report 8CBA54AF, screens M1 and M2):
 * the open/paused pill, the settlement card, its breakdown, the one-line note
 * and the red banner. Drawn by `app/(tabs)/money.tsx`.
 */

/** An error-tinted fill: the red card behind "New orders paused" and "We paused your shop". */
export function useErrorTint(): { backgroundColor: string } {
  const colors = useThemeColors();
  const dark = useThemeName() === "dark";
  // 8-digit hex: the error token at 12% (Light) or 22% (Dark) over the canvas.
  return { backgroundColor: `${colors.error}${dark ? "38" : "1F"}` };
}

/** OPEN / PAUSED, in the corner of the masthead. */
export function OrdersPill({ paused, testID }: { paused: boolean; testID?: string }) {
  return (
    <View
      className={paused ? "rounded-pill bg-error px-3 py-1" : "rounded-pill bg-success px-3 py-1"}
      accessibilityLabel={paused ? "New orders paused" : "Open for new orders"}
      testID={testID}
    >
      <Text className="text-caption font-bold text-paper">{paused ? "PAUSED" : "OPEN"}</Text>
    </View>
  );
}

export function SettlementCard({
  view,
  due,
  overdue,
  paid = false,
  corner,
}: {
  view: SettlementView;
  /** "Due Mon, Dec 1 · 3 days left", "Overdue 2 days", or nothing. */
  due: string | null;
  overdue: boolean;
  /** The week's payment to GRIDGO is confirmed: the card stops asking. */
  paid?: boolean;
  /** A small control in the top corner (the way to past weeks). */
  corner?: ReactNode;
}) {
  const colors = useThemeColors();
  return (
    <View
      className={
        overdue
          ? "rounded-card border-2 border-error bg-surface px-5 py-3"
          : view.direction === "shop_pays" && !paid
            ? "rounded-card border-2 border-action-yellow bg-surface px-5 py-3"
            : "rounded-card border border-outline bg-surface px-5 py-3"
      }
      testID="weekly-settlement-card"
    >
      <Text className="text-overline text-text-muted">WEEKLY SETTLEMENT</Text>
      <Text className="mt-1 text-body-lg text-text-primary">{view.heading}</Text>
      <Text className="text-display text-text-primary" style={{ fontVariant: ["tabular-nums"] }} testID="weekly-settlement-amount">
        {view.amount}
      </Text>
      {paid ? (
        <View className="mt-1 flex-row items-center gap-1" testID="weekly-settlement-paid">
          <CircleCheck size={16} color={colors.success} aria-hidden />
          <Text className="text-body font-bold text-success">Paid</Text>
        </View>
      ) : due ? (
        <Text className={overdue ? "mt-1 text-body font-bold text-error" : "mt-1 text-body font-bold text-brand"} testID="weekly-settlement-due">
          {due}
        </Text>
      ) : null}
      {/* Last, so it sits above the text it overlaps and takes the tap. */}
      {corner ? <View className="absolute right-1 top-1">{corner}</View> : null}
    </View>
  );
}

/** `explain: false` while the paused banner already says what the week means, so the screen still fits. */
export function SettlementBreakdown({ view, explain = true }: { view: SettlementView; explain?: boolean }) {
  return (
    <View className="gg-panel gap-2" testID="weekly-settlement-breakdown">
      {view.rows.map((row) => (
        <BreakdownLine key={row.label} row={row} />
      ))}
      <View className="my-1 h-px w-full bg-outline" />
      <View className="flex-row items-baseline justify-between gap-3">
        <Text className="text-body-lg font-bold text-text-primary">{view.totalLabel}</Text>
        <Text className="text-body-lg font-bold text-text-primary" style={{ fontVariant: ["tabular-nums"] }}>
          {view.total}
        </Text>
      </View>
      {explain ? <Text className="text-caption text-text-secondary">{view.explanation}</Text> : null}
    </View>
  );
}

function BreakdownLine({ row }: { row: BreakdownRow }) {
  return (
    <View className="flex-row items-baseline justify-between gap-3">
      <Text className="min-w-0 flex-1 text-body text-text-secondary">{row.label}</Text>
      <Text
        className={row.tone === "less" ? "text-body text-success" : "text-body text-text-primary"}
        style={{ fontVariant: ["tabular-nums"] }}
      >
        {row.amount}
      </Text>
    </View>
  );
}

/** The quiet one-line note under the breakdown. */
export function SettlementNote({ text, testID }: { text: string; testID?: string }) {
  const colors = useThemeColors();
  return (
    <View className="flex-row items-start gap-2 rounded-card border border-outline px-4 py-3" testID={testID}>
      <View className="pt-0.5">
        <CircleAlert size={14} color={colors.brand} strokeWidth={2.25} aria-hidden />
      </View>
      <Text className="min-w-0 flex-1 text-caption text-text-secondary">{text}</Text>
    </View>
  );
}

/** "New orders paused": the red banner over a paused Money. */
export function PausedBanner({ title, body }: { title: string; body: string }) {
  const tint = useErrorTint();
  return (
    <View className="flex-row items-start gap-3 rounded-card px-4 py-3" style={tint} testID="money-paused-banner" accessibilityRole="alert">
      <View className="h-7 w-7 items-center justify-center rounded-pill bg-error">
        <Text className="text-body-lg font-bold text-paper" aria-hidden>
          !
        </Text>
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-body-lg font-bold text-error">{title}</Text>
        <Text className="text-body text-error">{body}</Text>
      </View>
    </View>
  );
}
