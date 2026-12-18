import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Platform, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Lock } from "lucide-react-native";

import { DigitBoxes } from "@/components/DigitBoxes";
import { ErrorNotice } from "@/components/ErrorNotice";
import { NumberPad } from "@/components/NumberPad";
import { PrimaryButton } from "@/components/PrimaryButton";
import { OnTheWayCard } from "@/components/express/OnTheWayCard";
import { useNow } from "@/hooks/useNow";
import { useThemeColors } from "@/hooks/useTheme";
import { formatCountdown } from "@/lib/acceptWindow";
import * as api from "@/lib/api";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import {
  COUNTER_CODE_LENGTH,
  confirmsCash,
  counterCodeDigits,
  handOverLabel,
  pinHandover,
  pinOutcome,
  wrongPinLine,
} from "@/lib/expressOrder";
import { counterWorkLine } from "@/lib/todo";

type Props = {
  job: api.Order;
  reload: () => Promise<unknown>;
  /** The client has their order; `cash` says whether cash was confirmed with it. */
  onDone: (cash: boolean) => void;
};

/**
 * Handing over an on-my-way pickup with the client's PIN (report 83C6494A,
 * screen 2.7). Who is coming, the six boxes, the counter's own number pad,
 * and one button pinned under them. On a normal phone it is one screen; at
 * larger text the part above the button scrolls, so the prompt and the pad
 * are never left under it (dev-vouchercash-20261218).
 *
 * Unlike the counter code, the PIN never sends itself: the button is what
 * says the cash was taken ("Hand over · cash received"), so the shop taps it
 * after the money is in the drawer. A wrong PIN hands nothing over and
 * confirms no cash; GRIDGO counts the tries, and after ten it locks the PIN
 * until Operations gives the client a new one. Nothing here lets the counter
 * skip the PIN.
 *
 * Every refusal (a blank or short PIN, a wrong one, GRIDGO's other answers)
 * is said right under the six boxes and brought into view: at text 2.0 a
 * notice below the pad sat under the fold while the button stayed put, so a
 * tap looked like it did nothing (Astra, 18 Dec). It is announced as well.
 */
export function PinHandOver({ job, reload, onDone }: Props) {
  const colors = useThemeColors();
  const { bottom } = useSafeAreaInsets();
  const handover = pinHandover(job);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<number | null | undefined>(undefined);
  const [lockedNow, setLockedNow] = useState(false);
  const [throttledUntil, setThrottledUntil] = useState<Date | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Counts refusals, so the same message said twice is shown and announced twice.
  const [refusal, setRefusal] = useState(0);
  const sending = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const pinTop = useRef(0);

  // Bring the PIN and its message into view; the pad below stays a scroll away, the button stays pinned.
  useEffect(() => {
    if (!refusal) return;
    scroll.current?.scrollTo?.({ y: Math.max(0, pinTop.current - 8), animated: true });
  }, [refusal]);

  // iOS has no live regions; Android and web read the alert role on the line itself.
  useEffect(() => {
    if (refusal && wrong !== undefined && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(wrongPinLine(wrong));
  }, [refusal, wrong]);

  // One error at a time: a new refusal replaces a stale wrong-PIN line, so only it is shown and read.
  function refuse(message: string) {
    setWrong(undefined);
    setNotice(message);
    setRefusal((n) => n + 1);
  }

  const serverRetry = handover?.retryAfter ? new Date(handover.retryAfter) : null;
  const until = throttledUntil ?? (serverRetry && Number.isFinite(serverRetry.getTime()) ? serverRetry : null);
  const now = useNow(until ? 1000 : null);
  const throttled = until != null && until.getTime() > now.getTime();
  const locked = lockedNow || Boolean(handover?.locked);
  const cash = confirmsCash(handover);

  async function submit() {
    if (sending.current) return;
    if (code.length !== COUNTER_CODE_LENGTH) {
      refuse("Type all 6 numbers of the PIN.");
      return;
    }
    sending.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await api.handOverWithPin(job.id, code, cash);
      onDone(cash);
    } catch (e) {
      const outcome = pinOutcome(e);
      setCode("");
      if (outcome.kind === "wrong") {
        setWrong(outcome.attemptsLeft);
        setRefusal((n) => n + 1);
      }
      else if (outcome.kind === "throttled") setThrottledUntil(outcome.until ?? new Date(Date.now() + 15 * 60_000));
      else if (outcome.kind === "locked") setLockedNow(true);
      else if (outcome.kind === "not_issued") {
        refuse("The client has no PIN yet. It shows on their phone when they tap I'm on my way.");
      } else if (outcome.kind === "cash_required") {
        refuse("This client pays cash at the counter. Take the cash, then tap Hand over · cash received.");
      } else refuse(humanizeApiError(outcome.error, offlineMessage("check this PIN")));
      void reload();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  function change(next: string) {
    setWrong(undefined);
    setNotice(null);
    setCode(counterCodeDigits(next));
  }

  if (!handover) return null;
  const stopped = locked || throttled;

  return (
    <View className="gg-screen flex-1" style={{ paddingBottom: bottom + 16 }} testID="pin-hand-over">
      <ScrollView
        ref={scroll}
        style={{ flex: 1, minHeight: 0 }}
        contentContainerClassName="gg-page gap-5 pb-4 pt-4"
        keyboardShouldPersistTaps="handled"
        testID="pin-hand-over-scroll"
      >
        <OnTheWayCard handover={handover} work={counterWorkLine(job)} />

        <View
          className="gap-3"
          onLayout={(event) => {
            pinTop.current = event.nativeEvent.layout.y;
          }}
          testID="pin-group"
        >
          <Text className="text-body-lg font-bold text-text-primary">Ask for the 6-digit pickup PIN</Text>
          <DigitBoxes
            value={code}
            onChange={change}
            editable={!busy && !stopped}
            invalid={wrong !== undefined}
            systemKeyboard={false}
            autoFocus={false}
            groupAfter={3}
            accessibilityLabel="Client's 6-digit pickup PIN"
            testID="pin-input"
          />
          {wrong !== undefined ? (
            <Text
              key={refusal}
              className="text-body font-medium text-error"
              accessibilityRole="alert"
              accessibilityLiveRegion="assertive"
              aria-live="assertive"
              testID="pin-wrong"
            >
              {wrongPinLine(wrong)}
            </Text>
          ) : null}
          {notice ? (
            <View testID="pin-notice">
              <ErrorNotice key={refusal} message={notice} announce />
            </View>
          ) : null}
        </View>

        {locked ? (
          <StopCard
            title="PIN locked"
            body="Too many wrong PINs. Don't hand over. Operations will reset it and send the client a new PIN."
            color={colors.error}
            testID="pin-locked"
          />
        ) : throttled && until ? (
          <StopCard
            title="Too many tries"
            body={`Try again in ${formatCountdown(until.getTime() - now.getTime())}`}
            color={colors.warning}
            testID="pin-throttled"
          />
        ) : (
          <NumberPad
            disabled={busy}
            onDigit={(digit) => change(code + digit)}
            onDelete={() => change(code.slice(0, -1))}
          />
        )}

      </ScrollView>

      {stopped ? null : (
        <View className="gg-page border-t border-outline-subtle pt-3">
        <PrimaryButton
          label={busy ? "Checking…" : handOverLabel(handover.collectMinor)}
          hint={confirmsCash(handover) ? "Itugyan na" : undefined}
          disabled={busy}
          onPress={() => void submit()}
          testID="pin-hand-over-button"
        />
        </View>
      )}
    </View>
  );
}

function StopCard({ title, body, color, testID }: { title: string; body: string; color: string; testID: string }) {
  return (
    <View className="gg-card flex-row items-center gap-3" accessibilityRole="alert" testID={testID}>
      <Lock size={22} color={color} strokeWidth={2} />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-body font-medium text-text-primary">{title}</Text>
        <Text className="text-body text-text-secondary" style={{ fontVariant: ["tabular-nums"] }}>
          {body}
        </Text>
      </View>
    </View>
  );
}
