import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MessageSquare, X } from "lucide-react-native";

import { ErrorNotice } from "@/components/ErrorNotice";
import { CountdownPill } from "@/components/express/CountdownPill";
import { PrimaryButton } from "@/components/PrimaryButton";
import { Pressable } from "@/components/Pressable";
import { SkeletonBlock } from "@/components/Skeleton";
import { CheckboxRow } from "@/components/controls/CheckboxRow";
import { useChatAgreement } from "@/hooks/useChatAgreement";
import { useJob } from "@/hooks/useJob";
import { useLastExpressJob } from "@/hooks/useLastExpressJob";
import { useNow } from "@/hooks/useNow";
import { usePriceDiscussion } from "@/hooks/usePriceDiscussion";
import { useThemeColors } from "@/hooks/useTheme";
import { useUploadedNames } from "@/hooks/useUploadedNames";
import * as api from "@/lib/api";
import { acceptWindow, acceptWindowTickMs, formatCountdown } from "@/lib/acceptWindow";
import { apiErrorCode, expressExtrasError, humanizeApiError, offlineMessage, priceDiscussionError } from "@/lib/apiErrors";
import { ALERT_DECLINE_REASON, expressAlertSummary, initialOf } from "@/lib/expressAlert";
import { EXTRAS_NOTE, acceptTotalMinor, canEditExtras, extraCountLine, nextExtras, shopExtrasOf } from "@/lib/expressExtras";
import { expressView, isAcceptFirstExpress } from "@/lib/expressOrder";
import { formatPhpShort } from "@/lib/money";
import { hasSpecialInstructions, itemInstructions } from "@/lib/orderChanges";
import {
  DISCUSS_PRICE_TIP,
  canDiscussPrice,
  discussionResult,
  expressProductOf,
  isDiscussing,
  perUnitLine,
  priceDiscussionOf,
} from "@/lib/priceDiscussion";
import { useExpressAlert } from "@/store/expressAlert";
import { useExtraAgreements } from "@/store/expressExtras";
import { isShopStaff, useSession } from "@/store/session";
import { useToasts, useViewing } from "@/store/toasts";

type Outcome = "accepted" | "declined" | "timed_out" | "gone" | "priced";

/**
 * The new Express job alert (gridgo-supplier#304; report 2F969819 screen
 * 2.0.3, report DCF1099B step 6). One phone screen, no scrolling: who is
 * holding the phone, the clock, the job, what the printing pays the shop, and
 * Decline / Accept.
 *
 * Decline is one tap. On accept-first Express it carries no warning — it only
 * lowers the shop's accept rate — so nothing here asks "are you sure" or
 * threatens the shop's record. Staff accept for the shop and never see its
 * money, so their Accept names no amount.
 *
 * It opens by itself when an offer lands with the app open
 * (`hooks/useExpressAlertScreen.ts`) and from a tapped offer push.
 *
 * Discuss price (report 14BC3220, P1-R1): when a file costs more to print
 * than the listed price, the Owner can pause the minute and talk it over in
 * the Express chat for five minutes instead of declining
 * (`lib/priceDiscussion.ts`). While that runs this screen says so and leads
 * back to the chat; when it ends it says how, without blame.
 */
export default function ExpressOfferScreen() {
  const params = useLocalSearchParams<{ orderId?: string }>();
  const orderId = typeof params.orderId === "string" ? params.orderId : "";
  const insets = useSafeAreaInsets();
  const { job: live, loading, error, reload } = useJob(orderId || undefined);
  // An offer that timed out or was declined leaves this shop at once; keep it for the outcome.
  const job = useLastExpressJob(live);
  const user = useSession((s) => s.user);
  const staff = isShopStaff(user);
  const view = job ? expressView(job) : null;
  const fileIds = useMemo(
    () => (view?.prints ?? []).map((print) => print.fileId).filter((id): id is string => Boolean(id)),
    [view],
  );
  const names = useUploadedNames(fileIds);
  const now = useNow(job ? acceptWindowTickMs(acceptWindow(job)) : null);
  const window = job ? acceptWindow(job, now) : ({ kind: "none" } as const);

  const [busy, setBusy] = useState<"accept" | "decline" | "discuss" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [answered, setOutcome] = useState<Outcome | null>(null);
  const [read, setRead] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const leaving = useRef(false);

  // While it is up, a live alert about this job is not also a toast.
  useFocusEffect(
    useCallback(() => {
      useViewing.getState().setOrder(orderId || null);
      useExpressAlert.getState().setOpen(orderId || null);
      return () => {
        useViewing.getState().setOrder(null);
        useExpressAlert.getState().setOpen(null);
      };
    }, [orderId]),
  );

  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/home");
  }, []);

  // A price discussion outlives the job's own read: after no deal the job is
  // another shop's, and only the discussion route still answers this one —
  // which is also how a tapped "No deal" notice opens on its result.
  const { discussion: heldDiscussion, reload: reloadDiscussion } = usePriceDiscussion(
    orderId || undefined,
    !loading && !live,
  );
  const discussion = live ? priceDiscussionOf(live) : (heldDiscussion ?? priceDiscussionOf(job));
  // Only a live read says a discussion is still running; a held job may be stale.
  const discussing = isDiscussing(discussion) && live?.state === "supplier_assigned";
  const result = discussing ? null : discussionResult(discussion);

  // Already answered — by this phone or by someone else on the team — gone to
  // another shop, or out of time: said, never offered again.
  const pending = job?.state === "supplier_assigned" && job.shopAcceptance?.status === "pending";
  const settled: Outcome | null = !job
    ? result
      ? "priced"
      : null
    : discussing
      ? null
      : result
        ? "priced"
        : !loading && !live
      ? "gone"
      : !pending
        ? job.shopAcceptance?.status === "accepted" ? "accepted" : "gone"
        : window.kind === "expired"
          ? "timed_out"
          : null;
  const outcome = answered ?? (busy ? null : settled);

  const needsTick = job ? hasSpecialInstructions(job) : false;
  const notes = job && needsTick ? itemInstructions(job).map((note) => note.text).filter(Boolean).join("\n") : "";
  const summary = job ? expressAlertSummary(job, names) : null;
  const price = staff ? null : (summary?.printingMinor ?? null);
  const acceptFirst = job ? isAcceptFirstExpress(job) : false;
  const colors = useThemeColors();
  // Extras agreed in chat (report 2F969819 screen 2.0.3): accept-first jobs, before answering.
  const extrasOpen = canEditExtras(job) && !outcome;
  const extras = shopExtrasOf(job);
  const { candidates } = useChatAgreement(orderId || undefined, extrasOpen);
  const known = useExtraAgreements((s) => s.byOrder[orderId]) ?? NO_AGREEMENTS;
  // An extra added in the panel over this card: read the job again for the new total.
  const edits = useExtraAgreements((s) => s.edits[orderId] ?? 0);
  useEffect(() => {
    if (edits > 0) void reload();
  }, [edits, reload]);
  const [extrasBusy, setExtrasBusy] = useState(false);
  const total = acceptTotalMinor(price, extras);
  const latest = candidates[0] ?? null;
  const perUnit = price != null ? perUnitLine(price, expressProductOf(job)) : null;
  const discussable = Boolean(job && !outcome && canDiscussPrice(job, { staff, now }));
  const openChat = () => router.push({ pathname: "/job/[id]/client-messages", params: { id: orderId } });

  async function removeExtra(index: number) {
    if (!job || !extras || extrasBusy) return;
    const evidence = latest?.id;
    if (!evidence) {
      setActionError("The client's message in chat is needed to change the extras.");
      return;
    }
    setExtrasBusy(true);
    setActionError(null);
    try {
      await api.setExpressExtras(job.id, extras.version, nextExtras(extras.items, { removeAt: index }, evidence, known));
      await reload();
    } catch (e) {
      setActionError(expressExtrasError(e));
      void reload();
    } finally {
      setExtrasBusy(false);
    }
  }

  async function accept() {
    if (!job || busy) return;
    if (needsTick && !read) {
      setShowErrors(true);
      return;
    }
    setBusy("accept");
    setActionError(null);
    try {
      await api.acceptExpress(job.id, needsTick);
      leave();
    } catch (e) {
      if (apiErrorCode(e) === "shop_acceptance_expired") setOutcome("timed_out");
      else {
        setActionError(humanizeApiError(e, offlineMessage("accept this job")));
        void reload();
      }
    } finally {
      setBusy(null);
    }
  }

  async function discuss() {
    if (!job || busy) return;
    setBusy("discuss");
    setActionError(null);
    try {
      await api.startPriceDiscussion(job.id);
      void reload();
      openChat();
    } catch (e) {
      if (apiErrorCode(e) === "shop_acceptance_expired") setOutcome("timed_out");
      else setActionError(priceDiscussionError(e, "start"));
      void reload();
    } finally {
      setBusy(null);
    }
  }

  async function decline() {
    if (!job || busy) return;
    setBusy("decline");
    setActionError(null);
    try {
      await api.declineExpress(job.id, ALERT_DECLINE_REASON);
      useToasts.getState().show({
        id: `express-declined-${job.id}`,
        title: "Declined",
        body: "It went to the next shop.",
      });
      leave();
    } catch (e) {
      if (apiErrorCode(e) === "shop_acceptance_expired") setOutcome("timed_out");
      else {
        setActionError(humanizeApiError(e, offlineMessage("decline this job")));
        void reload();
      }
    } finally {
      setBusy(null);
    }
  }

  const shopName = user?.supplierName?.trim() || "Your shop";
  const holder = user?.worker?.name ?? user?.name;
  const running = window.kind === "running" || window.kind === "spans_closed";
  const remainingMs = running ? window.deadlineAt.getTime() - now.getTime() : 0;
  const closing = window.kind === "running" && window.closing;

  return (
    <View
      className="flex-1 bg-canvas px-4"
      style={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }}
      testID="express-alert"
    >
      <View className="flex-row items-center gap-3">
        <View className="h-12 w-12 items-center justify-center rounded-pill border-2 border-action-yellow" aria-hidden>
          <Text className="text-h3 text-text-primary">{initialOf(holder)}</Text>
        </View>
        <View className="min-w-0 flex-1">
          <Text className="text-h3 text-text-primary" numberOfLines={1}>
            {shopName}
          </Text>
          <Text className="text-body-lg text-text-secondary">New Express order</Text>
        </View>
        {running && !outcome ? (
          <Text
            className={closing ? "text-h1 text-error" : "text-h1 text-brand"}
            style={{ fontVariant: ["tabular-nums"] }}
            accessibilityRole="timer"
            accessibilityLabel={`${formatCountdown(remainingMs)} left to accept`}
            testID="express-alert-clock"
          >
            {formatCountdown(remainingMs)}
          </Text>
        ) : null}
      </View>

      <ScrollView className="mt-6 flex-1" contentContainerClassName="gap-4 pb-4" showsVerticalScrollIndicator={false}>
        {!job && loading ? (
          <SkeletonBlock className="h-44 w-full rounded-card" />
        ) : !job ? (
          result ? null : (
            <ErrorNotice message={error ?? "This job is not open to your shop any more."} onRetry={() => void reload()} />
          )
        ) : summary ? (
          <View className="gap-3 rounded-card bg-surface-variant p-4" testID="express-alert-job">
            <Text className="text-overline text-brand">{summary.overline}</Text>
            {summary.title ? (
              <Text className="text-h2 text-text-primary" numberOfLines={2} testID="express-alert-title">
                {summary.title}
              </Text>
            ) : null}
            {summary.specs ? (
              <Text className="text-body-lg text-text-secondary" testID="express-alert-specs">
                {summary.specs}
              </Text>
            ) : null}
            {price != null ? (
              <>
                <View className="gg-divider" />
                <View className="flex-row items-center justify-between gap-3" testID="express-alert-earn">
                  <Text className="text-body-lg text-text-secondary">Printing (you get)</Text>
                  <View className="items-end">
                    <Text className="text-h3 text-text-primary">{formatPhpShort(price)}</Text>
                    {perUnit ? (
                      <Text className="text-caption text-text-muted" testID="express-alert-per-unit">
                        {perUnit}
                      </Text>
                    ) : null}
                  </View>
                </View>
              </>
            ) : null}
          </View>
        ) : null}

        {extrasOpen ? (
          <View className="gap-2" testID="express-alert-extras">
            <Text className="text-overline text-text-muted">EXTRAS AGREED IN CHAT</Text>
            {extras?.items.map((extra, index) => (
              <View
                key={`${extra.label}-${index}`}
                className="flex-row items-center gap-3 rounded-card border-2 border-action-yellow bg-surface-variant py-2 pl-4 pr-2"
                testID="express-alert-extra"
              >
                <View className="min-w-0 flex-1">
                  <Text className="text-body-lg font-bold text-text-primary" numberOfLines={1}>
                    {extra.label}
                  </Text>
                  {staff ? (
                    <Text className="text-caption text-text-secondary">{`Qty ${extra.quantity}`}</Text>
                  ) : (
                    <Text className="text-caption text-text-secondary">
                      {extraCountLine(extra, formatPhpShort(extra.unitPriceMinor))}
                    </Text>
                  )}
                </View>
                {staff ? null : (
                  <Text className="text-h3 text-text-primary">{formatPhpShort(extra.amountMinor)}</Text>
                )}
                <Pressable
                  onPress={() => void removeExtra(index)}
                  disabled={extrasBusy || busy != null}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${extra.label}`}
                  className="h-11 w-11 items-center justify-center rounded-pill bg-surface"
                  testID="express-alert-extra-remove"
                >
                  <X size={18} color={colors.textSecondary} strokeWidth={2} aria-hidden />
                </Pressable>
              </View>
            ))}
            <Pressable
              onPress={() => router.push({ pathname: "/express-extra", params: { orderId } } as unknown as Href)}
              disabled={busy != null}
              accessibilityRole="button"
              accessibilityLabel="Add an extra agreed in chat"
              className="gg-touch items-center justify-center rounded-card border border-dashed border-outline px-4 py-3"
              testID="express-alert-add-extra"
            >
              <Text className="text-body-lg font-medium text-text-primary">+ Add extra (staple, binding, lamination…)</Text>
            </Pressable>
            <Text className="text-body text-text-muted">{EXTRAS_NOTE}</Text>
            <Pressable
              onPress={() => router.push({ pathname: "/job/[id]/client-messages", params: { id: orderId } })}
              accessibilityRole="button"
              accessibilityLabel={latest ? `Chat with the client. Last message: ${latest.body}` : "Chat with the client"}
              className="gg-touch flex-row items-center gap-3 rounded-card bg-surface-variant px-4 py-3"
              testID="express-alert-chat"
            >
              <MessageSquare size={18} color={colors.textPrimary} strokeWidth={2} aria-hidden />
              <Text className="min-w-0 flex-1 text-body-lg text-text-primary" numberOfLines={1}>
                {latest ? `Chat with the client · “${latest.body}”` : "Chat with the client"}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {job && needsTick && !outcome ? (
          <View className="gap-2">
            <View className="gg-panel">
              <Text className="text-overline text-text-muted">CLIENT NOTES</Text>
              <Text className="text-body text-text-primary" numberOfLines={3}>
                {notes}
              </Text>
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
                Tick that you read the notes to accept.
              </Text>
            ) : null}
          </View>
        ) : null}

        {discussing && discussion ? (
          <View
            className="flex-row items-center gap-3 rounded-card border border-action-yellow bg-action-yellow-soft p-4"
            testID="express-alert-discussing"
          >
            <View className="min-w-0 flex-1 gap-1" accessibilityLiveRegion="polite">
              <Text className="text-body-lg font-bold text-text-primary">Discussing price</Text>
              <Text className="text-body text-text-secondary">
                {discussion.status === "price_sent"
                  ? "Price sent. Waiting for the client to agree."
                  : "Your clock is paused. Agree a price in chat."}
              </Text>
            </View>
            {discussion.deadlineAt ? (
              <CountdownPill
                deadlineAt={discussion.deadlineAt}
                windowMs={5 * 60_000}
                purpose="left to agree a price"
                onExpire={() => {
                  void reload();
                  void reloadDiscussion();
                }}
                testID="express-alert-discussion-clock"
              />
            ) : null}
          </View>
        ) : null}

        {discussable ? (
          <View className="rounded-card border border-action-yellow bg-action-yellow-soft p-4" testID="express-alert-discuss-tip">
            <Text className="text-body-lg text-text-primary">
              {DISCUSS_PRICE_TIP.before}
              <Text className="font-bold">{DISCUSS_PRICE_TIP.bold}</Text>
              {DISCUSS_PRICE_TIP.after}
            </Text>
          </View>
        ) : null}

        {outcome ? (
          <View className="gg-card gap-1" accessibilityLiveRegion="polite" testID="express-alert-outcome">
            <Text className="text-h3 text-text-primary">
              {outcome === "priced" && result ? result.title : OUTCOME_TITLE[outcome]}
            </Text>
            <Text className="text-body text-text-secondary">
              {outcome === "priced" && result
                ? result.line
                : outcome === "accepted" && !acceptFirst
                  ? "It's on To do."
                  : OUTCOME_LINE[outcome]}
            </Text>
          </View>
        ) : null}

        {actionError ? (
          <Text className="text-body text-error" accessibilityRole="alert">
            {actionError}
          </Text>
        ) : null}
      </ScrollView>

      {outcome || !job ? (
        <PrimaryButton label="Back to To do" onPress={leave} />
      ) : discussing ? (
        <View className="flex-row gap-3">
          <View className="flex-1">
            <DeclineButton busy={busy} onPress={() => void decline()} />
          </View>
          <View className="flex-[2]">
            <PrimaryButton label="Open chat" onPress={openChat} testID="express-alert-open-chat" />
          </View>
        </View>
      ) : discussable ? (
        <View className="gap-3">
          <View className="flex-row gap-3">
            <View className="flex-1">
              <DeclineButton busy={busy} onPress={() => void decline()} />
            </View>
            <View className="flex-1">
              <Pressable
                onPress={() => void discuss()}
                disabled={busy != null}
                accessibilityRole="button"
                accessibilityLabel="Discuss price"
                accessibilityState={{ disabled: busy != null }}
                className={
                  busy != null
                    ? "gg-btn-primary gg-disabled h-auto min-h-14 border-2 border-accent"
                    : "gg-btn-primary h-auto min-h-14 border-2 border-accent"
                }
                style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
                testID="express-alert-discuss"
              >
                <MessageSquare size={20} color={colors.actionYellowOn} strokeWidth={2} aria-hidden />
                <Text className="text-body-lg font-bold text-action-yellow-on">
                  {busy === "discuss" ? "Opening…" : "Discuss price"}
                </Text>
              </Pressable>
            </View>
          </View>
          <Pressable
            onPress={() => void accept()}
            disabled={busy != null}
            accessibilityRole="button"
            accessibilityLabel={total != null ? `Accept · ${formatPhpShort(total)}` : "Accept"}
            accessibilityState={{ disabled: busy != null }}
            className={busy != null ? "gg-btn gg-disabled h-auto min-h-14 bg-accent" : "gg-btn h-auto min-h-14 bg-accent"}
            style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
            testID="express-alert-accept"
          >
            <Text className="text-body-lg font-bold text-accent-on">
              {busy === "accept" ? "Accepting…" : total != null ? `Accept · ${formatPhpShort(total)}` : "Accept"}
            </Text>
          </Pressable>
        </View>
      ) : (
        <View className="flex-row gap-3">
          <View className="flex-1">
            {/* As tall as Accept beside it, which carries its Bisaya line. */}
            <DeclineButton busy={busy} onPress={() => void decline()} />
          </View>
          <View className="flex-[2]">
            <PrimaryButton
              label={busy === "accept" ? "Accepting…" : total != null ? `Accept · ${formatPhpShort(total)}` : "Accept"}
              hint="Dawaton"
              disabled={busy != null}
              onPress={() => void accept()}
              testID="express-alert-accept"
            />
          </View>
        </View>
      )}
    </View>
  );
}

/** As tall as the buttons beside it. One tap, no question: a decline carries no warning. */
function DeclineButton({ busy, onPress }: { busy: string | null; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy != null}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy != null }}
      className={busy != null ? "gg-btn-secondary gg-disabled h-auto min-h-14" : "gg-btn-secondary h-auto min-h-14"}
      style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
      testID="express-alert-decline"
    >
      <Text className="text-body-lg font-bold text-text-primary">{busy === "decline" ? "Declining…" : "Decline"}</Text>
    </Pressable>
  );
}

const OUTCOME_TITLE: Record<Outcome, string> = {
  priced: "",
  accepted: "Accepted",
  declined: "Declined",
  timed_out: "Time's up",
  gone: "No longer yours",
};

const OUTCOME_LINE: Record<Outcome, string> = {
  priced: "",
  accepted: "It's on To do. The client pays, then you print.",
  declined: "It went to the next shop.",
  timed_out: "It went to the next shop.",
  gone: "Someone on your team answered it, or it went to another shop.",
};

/** Nothing remembered yet; one shared empty map, so the store selector stays stable. */
const NO_AGREEMENTS: Record<string, string> = {};
