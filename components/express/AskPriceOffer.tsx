import { useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import {
  KeyboardController,
  KeyboardStickyView,
  useKeyboardState,
  type KeyboardAwareScrollViewRef,
} from "react-native-keyboard-controller";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AlarmClock, ArrowLeft } from "lucide-react-native";

import { DesignLinkChip } from "@/components/DesignLinks";
import { ErrorNotice } from "@/components/ErrorNotice";
import { ASK_PRICE_RESEND_LINE, ASK_PRICE_RESEND_TITLE, ResentOfferArtwork } from "@/components/express/ExpressArtwork";
import { FormScrollView } from "@/components/FormScrollView";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { Pressable } from "@/components/Pressable";
import { SkeletonBlock } from "@/components/Skeleton";
import { CheckboxRow } from "@/components/controls/CheckboxRow";
import { MoneyField } from "@/components/controls/MoneyField";
import { spacing } from "@/constants/theme";
import { useAskPriceForm } from "@/hooks/useAskPriceForm";
import { useServerNow } from "@/hooks/useNow";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import { formatCountdown } from "@/lib/acceptWindow";
import { askPriceError } from "@/lib/apiErrors";
import {
  ASK_PRICE_CLOSED,
  ASK_PRICE_NOT_NOW,
  askPriceStanding,
  ASK_PRICE_TIMED_OUT,
  DOCUMENTS_PRODUCT,
  documentsSetupHref,
  earningsPreview,
  fieldLine,
  fieldsInOrder,
  groupTitle,
  initialDraft,
  pricesMinorOf,
  readRate,
  savedOutcome,
  sentRates,
  type AskPriceDraft,
  type AskPriceGroup,
} from "@/lib/askPrice";
import type { ExpressPrintRow } from "@/lib/expressAlert";
import { orderDesignLinks } from "@/lib/designLink";
import { unpaidReplacementOutcome } from "@/lib/expressOrder";
import { loadBoard } from "@/lib/listingsApi";
import { formatPhpShort } from "@/lib/money";
import { hasSpecialInstructions, itemInstructions } from "@/lib/orderChanges";
import { serverClockKnown } from "@/lib/serverClock";

type Props = {
  /** The job as last held, kept after it leaves the shop. */
  job: api.Order;
  /** GRIDGO's latest read: null once the job is not this shop's any more. */
  live: api.Order | null;
  liveLoading: boolean;
  reload: () => Promise<unknown>;
  /** Reads the job again; true once GRIDGO answered (the job, or that it is gone). */
  refresh: () => Promise<boolean>;
  rows: ExpressPrintRow[];
  /** Staff and Managers never name the shop's prices; GRIDGO refuses them. */
  staff: boolean;
  onLeave: () => void;
};

type Outcome = { title: string; line: string; chat?: boolean; setup?: boolean; rates?: string[]; earnMinor?: number };

/** The last stretch of the minute: the clock changes to the warning style. */
const HURRY_MS = 15_000;

/** The first price to correct, in the same order as the inputs. */
function firstPriceError(groups: AskPriceGroup[], draft: AskPriceDraft): string | null {
  for (const group of groups) {
    for (const field of fieldsInOrder(group)) {
      const rate = readRate(draft[group.key]?.[field.key] ?? "");
      if (rate.minor != null) continue;
      const label = groups.length > 1 ? `${groupTitle(group)}, ${field.label}` : field.label;
      return `${label} · ${rate.error ?? "Enter a price."}`;
    }
  }
  return null;
}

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
export function AskPriceOffer({ job, live, liveLoading, reload, refresh, rows, staff, onLeave }: Props) {
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const [footerHeight, setFooterHeight] = useState(0);
  const orderId = job.id;

  const formRead = useAskPriceForm(orderId, !staff);
  const { form, loading, error: loadError, retry } = formRead;
  // What the Owner typed; a field not touched yet shows the shop's recorded rate.
  const [typed, setTyped] = useState<AskPriceDraft>({});
  const [read, setRead] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState<"save" | "not_now" | "checking" | null>(null);
  // An answer sent with no reply: nothing is offered again until a fresh read says where it stands.
  const [unconfirmed, setUnconfirmed] = useState(false);
  // Set before the first await, so two presses in one frame send one request.
  const writing = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // An answer this phone sent and GRIDGO took.
  const [answered, setAnswered] = useState<Outcome | null>(null);
  // GRIDGO refused because the request had closed; the live read may say more.
  const [refused, setRefused] = useState<Outcome | null>(null);
  // What GRIDGO's latest read says: sent from another phone, or closed.
  const standing = askPriceStanding(live, !live && !liveLoading);

  const acceptBy = form?.acceptBy ?? job.shopAcceptance?.deadlineAt ?? null;
  const deadline = acceptBy ? Date.parse(acceptBy) : Number.NaN;
  const clockKnown = serverClockKnown();
  // A confirmed send outranks everything; an explicit expiry outranks a generic "closed".
  const sent = standing?.chat ? standing : null;
  const settled = answered ?? sent ?? refused ?? standing ?? (formRead.closed ? { ...ASK_PRICE_CLOSED, line: formRead.closed } : null);
  const now = useServerNow(settled ? null : 1000);
  const remainingMs = Number.isNaN(deadline) ? null : deadline - now.getTime();
  // Out of time on GRIDGO's clock: GRIDGO moves the client on. Without GRIDGO's
  // time (a browser) the phone's guess never closes the form; a late save is GRIDGO's to refuse.
  const lapsed = clockKnown && remainingMs != null && remainingMs <= 0;
  const outcome: Outcome | null = settled ?? (lapsed && !busy ? ASK_PRICE_TIMED_OUT : null);
  const closed = outcome != null;

  // Withdraw the actions immediately, but keep the focused input mounted until
  // the keyboard hides. Android needs its window token to dismiss the keypad.
  const keyboardVisible = useKeyboardState((state) => state.isVisible);
  useEffect(() => {
    if (closed) void KeyboardController.dismiss();
  }, [closed]);

  const needsTick = hasSpecialInstructions(job);
  const notes = needsTick ? itemInstructions(job).map((note) => note.text).filter(Boolean).join("\n") : "";
  const groups = useMemo(() => form?.priceGroups ?? [], [form]);
  const recorded = useMemo(() => initialDraft(groups), [groups]);
  const draft: AskPriceDraft = Object.fromEntries(
    groups.map((group) => [group.key, { ...recorded[group.key], ...typed[group.key] }]),
  );
  const preview = earningsPreview(groups, draft);
  const prices = pricesMinorOf(groups, draft);
  const priceError = showErrors && !prices ? firstPriceError(groups, draft) : null;
  const noteError = showErrors && needsTick && !read ? "Tick that you read the notes to send your prices." : null;
  const footerError = unconfirmed && !busy
    ? "Could not check with GRIDGO whether your answer went through."
    : actionError ?? priceError ?? noteError;

  function setField(group: string, field: string, text: string) {
    setTyped((current) => ({ ...current, [group]: { ...current[group], [field]: text } }));
    setActionError(null);
  }

  /** A refusal that closes the form: time's up only when GRIDGO or the clock says so. */
  function closeWith(refusal: { message: string; expired?: boolean }) {
    setRefused(refusal.expired || lapsed ? ASK_PRICE_TIMED_OUT : { ...ASK_PRICE_CLOSED, line: refusal.message });
    void reload();
  }

  /** Ask GRIDGO where things stand after an answer whose reply never came. Stays unconfirmed until a read gets through. */
  async function confirmAfterLostAnswer() {
    setUnconfirmed(true);
    setBusy("checking");
    const answeredRead = await refresh();
    setBusy(null);
    if (answeredRead) setUnconfirmed(false);
  }

  /** Documents only (the one product with a setup path here): the same destination Home's banner opens. */
  async function openSetup() {
    const board = await loadBoard();
    router.replace(documentsSetupHref(board.status === "ok" ? board.value.listings : []));
  }

  async function checkAgain() {
    if (writing.current) return;
    writing.current = true;
    setActionError(null);
    try {
      await confirmAfterLostAnswer();
    } finally {
      writing.current = false;
    }
  }

  async function save() {
    if (writing.current || unconfirmed || outcome || !form) return;
    setActionError(null);
    if (!prices) {
      setShowErrors(true);
      return;
    }
    if (needsTick && !read) {
      setShowErrors(true);
      // The tick box is the last row. Wait for the keyboard's own scroll to finish first.
      await KeyboardController.dismiss();
      scrollRef.current?.scrollToEnd({ animated: true });
      return;
    }
    writing.current = true;
    setBusy("save");
    try {
      const saved = await api.saveAskPrices(orderId, {
        pricesMinor: prices,
        ...(needsTick ? { specialInstructionsRead: true } : {}),
      });
      setAnswered({
        ...savedOutcome(saved),
        chat: saved.listingStatus === "live",
        rates: sentRates(groups, prices),
        // Only a live quote can become this job; a listing held for review ends the attempt.
        earnMinor: saved.listingStatus === "live" ? preview.minor : undefined,
      });
    } catch (e) {
      const refusal = askPriceError(e, "save");
      if (refusal.closed) closeWith(refusal);
      else if (e instanceof api.ApiError) setActionError(refusal.message);
      else {
        // The prices may have reached GRIDGO with the answer lost: ask before offering Send again.
        setActionError(refusal.message);
        await confirmAfterLostAnswer();
      }
    } finally {
      writing.current = false;
      setBusy(null);
    }
  }

  async function notNow() {
    if (writing.current || unconfirmed || outcome) return;
    writing.current = true;
    setBusy("not_now");
    setActionError(null);
    try {
      await api.askPriceNotNow(orderId);
      setAnswered(ASK_PRICE_NOT_NOW);
    } catch (e) {
      const refusal = askPriceError(e, "not_now");
      if (refusal.closed) closeWith(refusal);
      else {
        setActionError(refusal.message);
        if (!(e instanceof api.ApiError)) await confirmAfterLostAnswer();
      }
    } finally {
      writing.current = false;
      setBusy(null);
    }
  }

  const sendLabel = busy === "save" ? "Sending…" : busy === "checking" ? "Checking…" : preview.complete && preview.minor > 0 ? `Send prices · ${formatPhpShort(preview.minor)}` : "Send prices";
  const running = !outcome && remainingMs != null && (!clockKnown || remainingMs > 0);
  // The client changed the file before paying and GRIDGO sent it back here (gridgo-api#559):
  // the replacement and its preview come from the live, authorized read only, and go with it.
  const resent = Boolean(live && unpaidReplacementOutcome(live));
  const hasDesignLinks = orderDesignLinks(job).length > 0;
  const hurry = running && clockKnown && remainingMs != null && remainingMs <= HURRY_MS;

  return (
    <View className="flex-1 bg-canvas" testID="ask-price">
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
          {resent ? ASK_PRICE_RESEND_TITLE : "Set your prices"}
        </Text>
      </View>

      {running ? (
        <View className="px-4 pt-4">
          <View
            className={
              hurry
                ? "flex-row items-center gap-3 rounded-card border-2 border-warning bg-surface px-4 py-3"
                : "flex-row items-center gap-3 rounded-card bg-accent px-4 py-3"
            }
            testID={hurry ? "ask-price-timer-hurry" : "ask-price-timer"}
          >
            {hurry ? <AlarmClock size={28} color={colors.warning} strokeWidth={2.25} aria-hidden /> : null}
            <View className="min-w-0 flex-1">
              <Text
                className={hurry ? "text-body font-bold text-warning" : "text-body text-accent-on"}
                style={{ opacity: hurry ? 1 : 0.8, lineHeight: 18 }}
              >
                {hurry ? "Hurry · set your prices within" : "Set your prices within"}
              </Text>
              <Text
                className={hurry ? "text-display font-bold text-warning" : "text-display font-bold text-accent-on"}
                style={{ fontVariant: ["tabular-nums"], lineHeight: 34 }}
                accessibilityRole="timer"
                accessibilityLabel={clockKnown ? `${formatCountdown(remainingMs ?? 0)} left to set your prices` : "Checking the time left with GRIDGO"}
                testID="ask-price-clock"
              >
                {clockKnown ? formatCountdown(remainingMs ?? 0) : "Checking…"}
              </Text>
            </View>
          </View>
        </View>
      ) : null}

      {/* The keyboard covers the bottom inset. Keep the focused price above the rest of the footer. */}
      <FormScrollView scrollRef={scrollRef} bottomOffset={Math.max(footerHeight - insets.bottom, 0) + spacing.md}>
        <View className="gap-3 px-4 py-4">
          {outcome && !keyboardVisible ? (
            <View className="gg-card gap-1" accessibilityLiveRegion="polite" testID="ask-price-outcome">
              <Text className="text-h3 text-text-primary">{outcome.title}</Text>
              <Text className="text-body text-text-secondary">{outcome.line}</Text>
              {outcome.rates?.length ? (
                <View className="mt-3 gap-1 border-t border-outline-subtle pt-3" testID="ask-price-recap">
                  {outcome.rates.map((rate) => (
                    <Text key={rate} className="text-body text-text-primary">
                      {rate}
                    </Text>
                  ))}
                  {outcome.earnMinor ? (
                    <View className="mt-1 flex-row items-baseline justify-between gap-3">
                      <Text className="min-w-0 flex-1 text-body-lg text-text-secondary">
                        You earn if the client agrees
                      </Text>
                      <Text className="shrink-0 text-h2 font-bold text-text-primary">
                        {formatPhpShort(outcome.earnMinor)}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : staff ? (
            <View className="gg-card gap-1" testID="ask-price-staff">
              <Text className="text-h3 text-text-primary">A client asked your shop</Text>
              <Text className="text-body text-text-secondary">
                Your shop has no price for this yet. Only the shop owner can set prices. Ask them to open GRIDGO now.
              </Text>
            </View>
          ) : (
            <>
              <View className="rounded-card border border-action-yellow bg-action-yellow-soft px-3.5 py-3" testID="ask-price-intro">
                <Text className="text-body text-text-primary" style={{ fontSize: 15, lineHeight: 19 }}>
                  A client asked your shop. Set your own prices. They also go on your Express listing, so next time
                  clients get your price right away.
                </Text>
              </View>

              {rows.length || resent || hasDesignLinks ? (
                <View className="gap-2 rounded-card bg-surface p-4" testID="ask-price-job">
                  <Text className="text-overline text-text-secondary">TO PRINT</Text>
                  {live && resent ? <ResentOfferArtwork order={live} line={ASK_PRICE_RESEND_LINE} /> : null}
                  {rows.map((row) => (
                    <View key={row.key} className="min-w-0">
                      <Text className="text-body-lg font-bold text-text-primary" numberOfLines={1}>
                        {row.name}
                      </Text>
                      <Text className="text-body text-text-secondary">{row.specs}</Text>
                      {row.colour ? <Text className="text-body text-text-secondary">{row.colour}</Text> : null}
                    </View>
                  ))}
                  {hasDesignLinks ? (
                    <View className="flex-row pt-1">
                      <DesignLinkChip />
                    </View>
                  ) : null}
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
                    {fieldsInOrder(group).map((field) => {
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
                            placeholder=""
                            wholePesos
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
                </View>
              ) : null}
            </>
          )}
        </View>
      </FormScrollView>

      <KeyboardStickyView
        offset={{ closed: 0, opened: insets.bottom }}
        onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
      >
        <View className="gap-2 bg-canvas px-4 pt-3" style={{ paddingBottom: insets.bottom + spacing.lg }}>
          {!closed && !staff && footerError ? (
            <View testID="ask-price-error">
              <ErrorNotice message={footerError} announce />
            </View>
          ) : null}
          {outcome?.chat ? (
            <PrimaryButton
              label="Open chat"
              onPress={() => router.replace({ pathname: "/job/[id]/client-messages", params: { id: orderId } })}
              testID="ask-price-open-chat"
            />
          ) : outcome?.setup && !staff && form?.product?.code === DOCUMENTS_PRODUCT ? (
            <View className="items-center gap-1">
              <View className="self-stretch">
                <PrimaryButton label="Set prices" onPress={() => void openSetup()} testID="ask-price-set-prices" />
              </View>
              <Pressable
                onPress={onLeave}
                accessibilityRole="link"
                className="gg-touch justify-center"
                style={({ pressed }) => (pressed ? { opacity: 0.6 } : undefined)}
                testID="ask-price-done"
              >
                <Text className="text-body font-medium text-text-primary underline">Back to To do</Text>
              </Pressable>
            </View>
          ) : outcome || staff ? (
            <PrimaryButton label="Back to To do" onPress={onLeave} testID="ask-price-done" />
          ) : unconfirmed ? (
            <View className="gap-2" testID="ask-price-unconfirmed">
              <PrimaryButton
                label={busy === "checking" ? "Checking…" : "Check again"}
                disabled={busy != null}
                onPress={() => void checkAgain()}
                testID="ask-price-check-again"
              />
            </View>
          ) : (
            <View className="flex-row gap-3">
              <View className="min-w-28">
                <SecondaryButton
                  label={busy === "not_now" ? "Saving…" : "Not now"}
                  disabled={busy != null}
                  onPress={() => void notNow()}
                />
              </View>
              <View className="flex-1">
                {form ? (
                  <PrimaryButton label={sendLabel} fitLabel disabled={busy != null} onPress={() => void save()} testID="ask-price-send" />
                ) : null}
              </View>
            </View>
          )}
        </View>
      </KeyboardStickyView>
    </View>
  );
}
