import { useEffect, useRef } from "react";
import { Text, View } from "react-native";

import { useServerNow } from "@/hooks/useNow";
import { formatCountdown } from "@/lib/acceptWindow";
import { serverClockKnown } from "@/lib/serverClock";

type Props = {
  /** When the time runs out, as GRIDGO sent it. */
  deadlineAt: string;
  /** What the time is for, said to a screen reader: "left to agree a price". */
  purpose: string;
  /**
   * Called when the time runs out on this screen, so it can read GRIDGO
   * again — and again every few seconds while the pill is still drawn,
   * because GRIDGO closes the window on its own tick, which may land after
   * this phone's.
   */
  onExpire?: () => void;
  testID?: string;
};

/** How often an expired pill asks its screen to read GRIDGO again. */
export const EXPIRED_RETRY_MS = 3_000;
/** A pill still drawn after this many reads leaves it to the live refresh. */
export const MAX_RETRIES = 10;

/**
 * Express's countdown pill (report 14BC3220, P1-R2 and P1-R3): the time left,
 * white on a charcoal pill.
 *
 * The time is the server's deadline read on GRIDGO's clock
 * (`lib/serverClock.ts`), never a phone-side timer: this only draws how far
 * away it is. Where GRIDGO's time cannot be read (a browser), any figure
 * would be the phone's own guess, wrong in either direction by however far
 * its clock is off, so the pill says "Checking…" instead; when the phone's
 * clock passes the deadline it asks GRIDGO again, and GRIDGO's status ends it.
 */
export function CountdownPill({ deadlineAt, purpose, onExpire, testID }: Props) {
  const deadline = Date.parse(deadlineAt);
  const valid = !Number.isNaN(deadline);
  const now = useServerNow(valid ? 1000 : null);
  const remainingMs = valid ? Math.max(0, deadline - now.getTime()) : 0;
  const expired = valid && remainingMs <= 0;
  const unsure = valid && !serverClockKnown();
  const label = unsure ? "Checking…" : formatCountdown(remainingMs);

  const latest = useRef(onExpire);
  useEffect(() => {
    latest.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    if (!expired) return;
    let reads = 1;
    latest.current?.();
    const timer = setInterval(() => {
      if (reads >= MAX_RETRIES) {
        clearInterval(timer);
        return;
      }
      reads += 1;
      latest.current?.();
    }, EXPIRED_RETRY_MS);
    return () => clearInterval(timer);
  }, [expired, deadline]);

  return (
    <View
      className="h-8 items-center justify-center rounded-pill bg-accent px-3"
      accessible
      accessibilityRole="timer"
      accessibilityLabel={unsure ? "Checking the time left with GRIDGO" : `${label} ${purpose}`}
      testID={testID}
    >
      <Text
        className="text-body font-bold text-accent-on"
        style={{ fontVariant: ["tabular-nums"] }}
        testID={testID ? `${testID}-time` : undefined}
      >
        {label}
      </Text>
    </View>
  );
}
