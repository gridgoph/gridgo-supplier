import { useEffect, useRef } from "react";
import { Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { useNow } from "@/hooks/useNow";
import { useThemeColors } from "@/hooks/useTheme";
import { formatCountdown } from "@/lib/acceptWindow";

type Props = {
  /** When the time runs out, as GRIDGO sent it. */
  deadlineAt: string;
  /** How long the whole window is, for the ring; Express's discussion is five minutes. */
  windowMs: number;
  /** What the time is for, said to a screen reader: "left to agree a price". */
  purpose: string;
  /** Called once when the time runs out on this screen, so it can read GRIDGO again. */
  onExpire?: () => void;
  testID?: string;
};

const RING = 18;
const STROKE = 3;

/**
 * Express's ring pill: the time left in a charcoal pill, with a yellow ring
 * that drains beside it — the same ring the client's waiting screen draws
 * round its clock (gridgo-client `CountdownRing`), shrunk to sit in a bar.
 *
 * The time is the server's deadline, never a phone-side timer: this only
 * draws how far away it is.
 */
export function CountdownPill({ deadlineAt, windowMs, purpose, onExpire, testID }: Props) {
  const colors = useThemeColors();
  const deadline = Date.parse(deadlineAt);
  const now = useNow(Number.isNaN(deadline) ? null : 1000);
  const remainingMs = Number.isNaN(deadline) ? 0 : Math.max(0, deadline - now.getTime());
  const fraction = windowMs > 0 ? Math.min(1, remainingMs / windowMs) : 0;
  const label = formatCountdown(remainingMs);

  const fired = useRef(false);
  useEffect(() => {
    if (remainingMs > 0 || fired.current || Number.isNaN(deadline)) return;
    fired.current = true;
    onExpire?.();
  }, [deadline, onExpire, remainingMs]);

  const radius = (RING - STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  return (
    <View
      className="h-11 flex-row items-center gap-2 rounded-pill bg-accent pl-3 pr-4"
      accessible
      accessibilityRole="timer"
      accessibilityLabel={`${label} ${purpose}`}
      testID={testID}
    >
      <Svg width={RING} height={RING} aria-hidden>
        <Circle cx={RING / 2} cy={RING / 2} r={radius} stroke={colors.textMuted} strokeWidth={STROKE} fill="none" />
        <Circle
          cx={RING / 2}
          cy={RING / 2}
          r={radius}
          stroke={colors.actionYellow}
          strokeWidth={STROKE}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={circumference * (1 - fraction)}
          transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
        />
      </Svg>
      <Text className="text-body-lg font-bold text-accent-on" style={{ fontVariant: ["tabular-nums"] }} testID={testID ? `${testID}-time` : undefined}>
        {label}
      </Text>
    </View>
  );
}
