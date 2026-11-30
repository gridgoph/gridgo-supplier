import { Text, View } from "react-native";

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
 * Who is walking over to collect (report 83C6494A, screen 2.7): the client's
 * initial, "Jana R. is on the way", the walk, the work, and the cash to take.
 *
 * Before the client taps I'm on my way it says so instead: the PIN does not
 * exist yet, so there is nothing to ask for.
 */
export function OnTheWayCard({ handover, work }: Props) {
  const way = handover.onTheWay;
  const collect = handover.collectMinor != null && handover.collectMinor > 0 ? formatPhp(handover.collectMinor) : null;
  return (
    <View
      className="flex-row items-center gap-3 rounded-card bg-surface-variant px-4 py-3"
      accessibilityRole="summary"
      testID="on-the-way-card"
    >
      <View className="h-11 w-11 items-center justify-center rounded-pill bg-surface">
        <Text className="text-body-lg font-bold text-text-primary">{onTheWayInitial(way)}</Text>
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-body-lg font-bold text-text-primary" testID="on-the-way-title">
          {way ? onTheWayTitle(way) : "Waiting for the client"}
        </Text>
        <Text className="text-body text-text-secondary" testID="on-the-way-line">
          {way
            ? onTheWayLine(way, work, collect)
            : `${work}. The PIN shows on their phone when they tap I'm on my way.`}
        </Text>
      </View>
      {way ? (
        <View className="rounded-pill bg-action-yellow px-2.5 py-1">
          <Text className="text-caption font-bold text-action-yellow-on">ON THE WAY</Text>
        </View>
      ) : null}
    </View>
  );
}
