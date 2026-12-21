import { Text, useWindowDimensions, View } from "react-native";

import { formatPhp } from "@/lib/money";
import {
  onTheWayInitial,
  onTheWayLine,
  onTheWayTitle,
  type PinHandover,
} from "@/lib/expressOrder";

type Props = {
  handover: PinHandover;
  /** "12 pages · A4 · B&W" (`counterWorkLine`). */
  work: string;
};

/**
 * Whether the badge sits on its own row above the words. Beside them, at
 * larger text or on a narrow phone, it squeezed the name, the walk and the
 * cash amount into a column a word wide (dev-vouchercash-20261218).
 */
export function onTheWayStacks(width: number, fontScale: number): boolean {
  const scale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
  // Page and card padding, the initial and two gaps take ~120 pt; the badge ~95 pt at 1×; the words need ~120 pt at 1×.
  return width - 120 < 215 * scale;
}

/**
 * Who is walking over to collect (report 83C6494A, screen 2.7): the client's
 * initial, "Jana R. is on the way", the walk, the work, and the cash to take.
 *
 * Before the client taps I'm on my way it says so instead: the PIN does not
 * exist yet, so there is nothing to ask for.
 */
export function OnTheWayCard({ handover, work }: Props) {
  const way = handover.onTheWay;
  const collect = handover.collectMinor != null && handover.collectMinor > 0 ? formatPhp(handover.collectMinor) : null;
  const { width, fontScale } = useWindowDimensions();
  const stacked = Boolean(way) && onTheWayStacks(width, fontScale);
  const initial = (
    <View className="h-11 w-11 items-center justify-center rounded-pill bg-surface">
      <Text className="text-body-lg font-bold text-text-primary">{onTheWayInitial(way)}</Text>
    </View>
  );
  const badge = way ? (
    <View className="rounded-pill bg-action-yellow px-2.5 py-1">
      <Text className="text-caption font-bold text-action-yellow-on">ON THE WAY</Text>
    </View>
  ) : null;
  return (
    <View
      className={
        stacked
          ? "gap-2 rounded-card bg-surface-variant px-4 py-3"
          : "flex-row items-center gap-3 rounded-card bg-surface-variant px-4 py-3"
      }
      accessibilityRole="summary"
      testID="on-the-way-card"
    >
      {stacked ? (
        <View className="flex-row items-center justify-between gap-3" testID="on-the-way-stacked">
          {initial}
          {badge}
        </View>
      ) : (
        initial
      )}
      <View className={stacked ? "gap-0.5" : "min-w-0 flex-1 gap-0.5"}>
        <Text className="text-body-lg font-bold text-text-primary" testID="on-the-way-title">
          {way ? onTheWayTitle(way) : "Waiting for the client"}
        </Text>
        <Text className="text-body text-text-secondary" testID="on-the-way-line">
          {way
            ? onTheWayLine(way, work, collect)
            : `${work}. The PIN shows on their phone when they tap I'm on my way.`}
        </Text>
      </View>
      {stacked ? null : badge}
    </View>
  );
}
