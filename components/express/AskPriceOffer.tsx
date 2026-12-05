import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowLeft } from "lucide-react-native";

import { ErrorNotice } from "@/components/ErrorNotice";
import { FormScrollView } from "@/components/FormScrollView";
import { PrimaryButton } from "@/components/PrimaryButton";
import { Pressable } from "@/components/Pressable";
import { SkeletonBlock } from "@/components/Skeleton";
import { CheckboxRow } from "@/components/controls/CheckboxRow";
import { MoneyField } from "@/components/controls/MoneyField";
import { useAskPriceForm } from "@/hooks/useAskPriceForm";
import { useServerNow } from "@/hooks/useNow";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import { formatCountdown } from "@/lib/acceptWindow";
import { askPriceError } from "@/lib/apiErrors";
import {
  ASK_PRICE_NOT_NOW,
  ASK_PRICE_TIMED_OUT,
  cleanRateInput,
  earningsPreview,
  fieldLine,
  groupTitle,
  initialDraft,
  pricesMinorOf,
  readRate,
  savedOutcome,
  type AskPriceDraft,
} from "@/lib/askPrice";
import type { ExpressPrintRow } from "@/lib/expressAlert";
import { formatPhpShort } from "@/lib/money";
import { hasSpecialInstructions, itemInstructions } from "@/lib/orderChanges";
import { serverClockKnown } from "@/lib/serverClock";

type Props = {
  job: api.Order;
  rows: ExpressPrintRow[];
  /** Staff and Managers never name the shop's prices; GRIDGO refuses them. */
  staff: boolean;
  onLeave: () => void;
};

type Outcome = { title: string; line: string; chat?: boolean };

/**
 * Ask price (gridgo-api#530, `lib/askPrice.ts`): a client asked a shop that
 * has no live Express rate for this print. The Owner has one minute to name
 * the shop's own prices; saving them makes the shop's Express listing too.
 *
 * Drawn by the new Express job screen (`app/express-offer.tsx`) in place of
 * Accept, because GRIDGO answers an ordinary Accept on these jobs with a
 * refusal. The form is GRIDGO's: every group, field and unit comes from
 * `GET /orders/:id/express/ask-price`, so Plans and any new product need no
 * new screen. The shop sees what it earns as it types; GRIDGO works out the
 * committed figure itself.
 *
 * "Not now" is one tap and carries no warning, like Decline.
 */
export function AskPriceOffer({ job, rows, staff, onLeave }: Props) {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const orderId = job.id;

  const formRead = useAskPriceForm(orderId, !staff);
  const { form, loading, error: loadError, retry } = formRead;
  // What the Owner typed; a field not touched yet shows the shop's recorded rate.
  const [typed, setTyped] = useState<AskPriceDraft>({});
  const [read, setRead] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState<"save" | "not_now" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [answeredHere, setOutcome] = useState<Outcome | null>(null);
  const answered = answeredHere ?? (formRead.closed ? { title: "No longer open", line: formRead.closed } : null);

  const acceptBy = form?.acceptBy ?? job.shopAcceptance?.deadlineAt ?? null;
  const deadline = acceptBy ? Date.parse(acceptBy) : Number.NaN;
  const clockKnown = serverClockKnown();
  const now = useServerNow(answered ? null : 1000);
  const remainingMs = Number.isNaN(deadline) ? null : deadline - now.getTime();
  // Out of time on GRIDGO's clock: GRIDGO moves the client on. Without GRIDGO's
  // time (a browser) the phone's guess never closes the form; a late save is GRIDGO's to refuse.
  const lapsed = clockKnown && remainingMs != null && remainingMs <= 0;
  const outcome: Outcome | null = answered ?? (lapsed && !busy ? ASK_PRICE_TIMED_OUT : null);

  const needsTick = hasSpecialInstructions(job);
  const notes = needsTick ? itemInstructions(job).map((note) => note.text).filter(Boolean).join("\n") : "";
  const groups = useMemo(() => form?.priceGroups ?? [], [form]);
  const recorded = useMemo(() => initialDraft(groups), [groups]);
  const draft: AskPriceDraft = Object.fromEntries(
    groups.map((group) => [group.key, { ...recorded[group.key], ...typed[group.key] }]),
  );
  const preview = earningsPreview(groups, draft);
  const prices = pricesMinorOf(groups, draft);

  function setField(group: string, field: string, text: string) {
    setTyped((current) => ({ ...current, [group]: { ...current[group], [field]: cleanRateInput(text) } }));
    setActionError(null);
  }

  async function save() {
    if (busy || !form) return;
    if (!prices || (needsTick && !read)) {
      setShowErrors(true);
      return;
    }
    setBusy("save");
    setActionError(null);
    try {
      const saved = await api.saveAskPrices(orderId, {
        pricesMinor: prices,
        ...(needsTick ? { specialInstructionsRead: true } : {}),
      });
      setOutcome({ ...savedOutcome(saved), chat: saved.listingStatus === "live" });
    } catch (e) {
      const refusal = askPriceError(e, "save");
      if (refusal.closed) setOutcome({ title: "No longer open", line: refusal.message });
      else setActionError(refusal.message);
    } finally {
      setBusy(null);
    }
  }

  async function notNow() {
    if (busy) return;
    setBusy("not_now");
    setActionError(null);
    try {
      await api.askPriceNotNow(orderId);
      setOutcome(ASK_PRICE_NOT_NOW);
    } catch (e) {
      const refusal = askPriceError(e, "not_now");
      if (refusal.closed) setOutcome({ title: "No longer open", line: refusal.message });
      else setActionError(refusal.message);
    } finally {
      setBusy(null);
    }
  }

  const sendLabel = busy === "save" ? "Sending…" : preview.complete && preview.minor > 0 ? `Send prices · ${formatPhpShort(preview.minor)}` : "Send prices";
  const running = !outcome && remainingMs != null && (!clockKnown || remainingMs > 0);

  return (
    <View className="flex-1 bg-canvas" style={{ paddingBottom: insets.bottom + 16 }} testID="ask-price">
      <View
        className="flex-row items-center gap-2 border-b border-outline-subtle bg-surface px-2 pb-2"
        style={{ paddingTop: insets.top + 8 }}
      >
        <Pressable
          onPress={onLeave}
          accessibilityRole="button"
          accessibilityLabel="Back"
          className="gg-touch items-center justify-center"
          style={({ pressed }) => (pressed ? { opacity: 0.6 } : undefined)}
          testID="ask-price-back"
        >
          <ArrowLeft size={24} color={colors.textPrimary} strokeWidth={2} aria-hidden />
        </Pressable>
        <Text className="min-w-0 flex-1 text-h3 font-bold text-text-primary" accessibilityRole="header" numberOfLines={1}>
          Set your prices
        </Text>
      </View>

      <FormScrollView>
        <View className="gap-3 px-4 pt-4 pb-4">
          {running ? (
            <View className="flex-row items-center gap-3 rounded-card bg-accent px-4 py-3" testID="ask-price-timer">
              <View className="min-w-0 flex-1">
                <Text className="text-body text-accent-on" style={{ opacity: 0.8, lineHeight: 18 }}>
                  Set your prices within
                </Text>
                <Text
                  className="text-display font-bold text-accent-on"
                  style={{ fontVariant: ["tabular-nums"], lineHeight: 34 }}
                  accessibilityRole="timer"
                  accessibilityLabel={clockKnown ? `${formatCountdown(remainingMs ?? 0)} left to set your prices` : "Checking the time left with GRIDGO"}
                  testID="ask-price-clock"
                >
                  {clockKnown ? formatCountdown(remainingMs ?? 0) : "Checking…"}
                </Text>
              </View>
            </View>
          ) : null}

          {outcome ? (
            <View className="gg-card gap-1" accessibilityLiveRegion="polite" testID="ask-price-outcome">
              <Text className="text-h3 text-text-primary">{outcome.title}</Text>
              <Text className="text-body text-text-secondary">{outcome.line}</Text>
            </View>
          ) : staff ? (
            <View className="gg-card gap-1" testID="ask-price-staff">
              <Text className="text-h3 text-text-primary">A student asked your shop</Text>
              <Text className="text-body text-text-secondary">
                Your shop has no price for this yet. Only the shop owner can set prices. Ask them to open GRIDGO now.
              </Text>
            </View>
          ) : (
            <>
              <View className="rounded-card border border-action-yellow bg-action-yellow-soft px-3.5 py-3" testID="ask-price-intro">
                <Text className="text-body text-text-primary" style={{ fontSize: 15, lineHeight: 19 }}>
                  A student asked your shop. Set your own prices. They also go on your Express listing, so next time
                  clients get your price right away.
                </Text>
              </View>

              {rows.length ? (
                <View className="gap-2 rounded-card bg-surface p-4" testID="ask-price-job">
                  <Text className="text-overline text-text-secondary">TO PRINT</Text>
                  {rows.map((row) => (
                    <View key={row.key} className="min-w-0">
                      <Text className="text-body-lg font-bold text-text-primary" numberOfLines={1}>
                        {row.name}
                      </Text>
                      <Text className="text-body text-text-secondary">{row.specs}</Text>
                      {row.colour ? <Text className="text-body text-text-secondary">{row.colour}</Text> : null}
                    </View>
                  ))}
                </View>
              ) : null}

              {loading && !form ? (
                <SkeletonBlock className="h-56 w-full rounded-card" />
              ) : loadError && !form ? (
                <ErrorNotice message={loadError} onRetry={retry} />
              ) : (
                groups.map((group) => (
                  <View key={group.key} className="gap-3 rounded-card bg-surface p-4" testID={`ask-price-group-${group.key}`}>
                    <Text className="text-h3 text-text-primary">{groupTitle(group)}</Text>
                    {group.fields.map((field) => {
                      const text = draft[group.key]?.[field.key] ?? "";
                      const parsed = readRate(text);
                      const line = fieldLine(group, field, text);
                      const missing = showErrors && parsed.minor == null;
                      return (
                        <View key={field.key} className="gap-1">
                          <Text className="text-body font-bold text-text-primary">{`${field.label} (per ${field.unit})`}</Text>
                          <MoneyField
                            value={text}
                            onChange={(value) => setField(group.key, field.key, value)}
                            accessibilityLabel={`${groupTitle(group)}, ${field.label}, per ${field.unit}`}
                            placeholder="0"
                          />
                          {parsed.error || missing ? (
                            <Text className="text-body text-error" accessibilityRole="alert" testID="ask-price-field-error">
                              {parsed.error ?? "Enter a price."}
                            </Text>
                          ) : line ? (
                            <Text className="text-body text-text-secondary" testID={`ask-price-line-${group.key}-${field.key}`}>
                              {line}
                            </Text>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                ))
              )}

              {form ? (
                <View className="flex-row items-center justify-between rounded-card bg-surface px-4 py-3" testID="ask-price-earn">
                  <Text className="text-body-lg text-text-secondary">You earn</Text>
                  <Text
                    className="text-h1 font-bold text-text-primary"
                    accessibilityLiveRegion="polite"
                    testID="ask-price-earn-amount"
                  >
                    {preview.minor > 0 ? formatPhpShort(preview.minor) : "—"}
                  </Text>
                </View>
              ) : null}

              {form && needsTick ? (
                <View className="gap-2">
                  <View className="gg-panel">
                    <Text className="text-overline text-text-muted">CLIENT NOTES</Text>
                    <Text className="text-body text-text-primary">{notes}</Text>
                  </View>
                  <CheckboxRow
                    checked={read}
                    onChange={(next) => {
                      setRead(next);
                      setShowErrors(false);
                    }}
                    label="I've read the notes"
                  />
                  {showErrors && !read ? (
                    <Text className="text-body text-error" accessibilityRole="alert">
                      Tick that you read the notes to send your prices.
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {actionError ? (
                <Text className="text-body text-error" accessibilityRole="alert" testID="ask-price-error">
                  {actionError}
                </Text>
              ) : null}
            </>
          )}
        </View>
      </FormScrollView>

      <View className="px-4 pt-3">
        {outcome?.chat ? (
          <PrimaryButton
            label="Open chat"
            onPress={() => router.replace({ pathname: "/job/[id]/client-messages", params: { id: orderId } })}
            testID="ask-price-open-chat"
          />
        ) : outcome || staff ? (
          <PrimaryButton label="Back to To do" onPress={onLeave} testID="ask-price-done" />
        ) : (
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Pressable
                onPress={() => void notNow()}
                disabled={busy != null}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy != null }}
                className={
                  busy != null
                    ? "gg-disabled min-h-14 flex-row items-center justify-center rounded-card border border-outline bg-surface px-2"
                    : "min-h-14 flex-row items-center justify-center rounded-card border border-outline bg-surface px-2"
                }
                style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
                testID="ask-price-not-now"
              >
                <Text className="text-body-lg font-bold text-text-primary">{busy === "not_now" ? "Saving…" : "Not now"}</Text>
              </Pressable>
            </View>
            <View className="flex-[2]">
              {form ? (
                <PrimaryButton label={sendLabel} disabled={busy != null} onPress={() => void save()} testID="ask-price-send" />
              ) : null}
            </View>
          </View>
        )}
      </View>
    </View>
  );
}
