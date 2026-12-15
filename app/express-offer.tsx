import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowLeft, MessageSquare, X } from "lucide-react-native";

import { DesignLinkChip } from "@/components/DesignLinks";
import { ErrorNotice } from "@/components/ErrorNotice";
import { CountdownPill, EXPIRED_RETRY_MS, MAX_RETRIES as EXPIRED_RETRY_LIMIT } from "@/components/express/CountdownPill";
import { PrimaryButton } from "@/components/PrimaryButton";
import { Pressable } from "@/components/Pressable";
import { SkeletonBlock } from "@/components/Skeleton";
import { RESEND_TITLE, ResentOfferArtwork } from "@/components/express/ExpressArtwork";
import { CheckboxRow } from "@/components/controls/CheckboxRow";
import { AskPriceOffer } from "@/components/express/AskPriceOffer";
import { useChatAgreement } from "@/hooks/useChatAgreement";
import { useJob } from "@/hooks/useJob";
import { useReplacementResult, recordReplacementResult } from "@/hooks/useReplacementResult";
import { ReplacementResultScreen } from "@/components/express/ReplacementResultScreen";
import { useLastExpressJob } from "@/hooks/useLastExpressJob";
import { useServerNow } from "@/hooks/useNow";
import { useOrderFlowEnabled } from "@/hooks/useOrderFlowEnabled";
import { serverClockKnown } from "@/lib/serverClock";
import { usePriceDiscussion } from "@/hooks/usePriceDiscussion";
import { useThemeColors } from "@/hooks/useTheme";
import { useUploadedNames } from "@/hooks/useUploadedNames";
import { liveGeneration } from "@/lib/live";
import * as api from "@/lib/api";
import { acceptWindow, acceptWindowTickMs, formatCountdown } from "@/lib/acceptWindow";
import { isAwaitingPrices } from "@/lib/askPrice";
import { apiErrorCode, expressExtrasError, humanizeApiError, offlineMessage, priceDiscussionError } from "@/lib/apiErrors";
import {
  ALERT_DECLINE_REASON,
  expressAlertSummary,
  expressPrintRows,
  goesToNextShop,
  handoffLine,
} from "@/lib/expressAlert";
import { EXTRAS_NOTE, acceptTotalMinor, canEditExtras, extraCountLine, nextExtras, shopExtrasOf } from "@/lib/expressExtras";
import { orderDesignLinks } from "@/lib/designLink";
import { expressView, isAcceptFirstExpress, isFixedPriceExpress, unpaidReplacementOutcome } from "@/lib/expressOrder";
import { formatPhp, formatPhpShort } from "@/lib/money";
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
 * back to the chat; when it ends it says how, without blame. The layout is
 * that report's: a back header, the minute on a charcoal panel, what the shop
 * earns beside the page count, then the files to print.
 *
 * Coming back to it (from the chat, most often) reads the job and the
 * discussion again, and no action is drawn until GRIDGO has answered: the
 * client may have agreed, or walked away, while the shop was in the chat.
 */
export default function ExpressOfferScreen() {
  const params = useLocalSearchParams<{ orderId?: string }>();
  const orderId = typeof params.orderId === "string" ? params.orderId : "";
  const insets = useSafeAreaInsets();
  const { job: live, revoked, loading, error, reload, refresh } = useJob(orderId || undefined);
  // An offer that timed out or was declined leaves this shop at once; keep it for the outcome.
  const job = useLastExpressJob(live);
  const replacementResult = useReplacementResult(orderId, live, revoked);
  const user = useSession((s) => s.user);
  const staff = isShopStaff(user);
  const view = job ? expressView(job) : null;
  const unpaidOutcome = job ? unpaidReplacementOutcome(job) : null;
  const fileIds = useMemo(
    () => (view?.prints ?? []).map((print) => print.fileId).filter((id): id is string => Boolean(id)),
    [view],
  );
  const names = useUploadedNames(fileIds);
  const now = useServerNow(job ? acceptWindowTickMs(acceptWindow(job)) : null);
  const window = job ? acceptWindow(job, now) : ({ kind: "none" } as const);
  // Without GRIDGO's time (a browser) the phone's clock only guesses: the
  // minute is over when GRIDGO says so, never on this phone's say alone.
  const clockKnown = serverClockKnown();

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
  const {
    discussion: heldDiscussion,
    settled: heldSettled,
    failed: heldFailed,
    reload: reloadDiscussion,
  } = usePriceDiscussion(orderId || undefined, !loading && !live);

  // Back on this screen: read both again, and hold every action until GRIDGO
  // has answered. A read that does not get through keeps them held — the job
  // on screen is then the one from before the chat — and offers to try again.
  const [confirming, setConfirming] = useState(false);
  const [confirmFailed, setConfirmFailed] = useState(false);
  const focusedBefore = useRef(false);
  const confirmRun = useRef(0);
  const readAgain = useRef({ refresh, reloadDiscussion });
  useEffect(() => {
    readAgain.current = { refresh, reloadDiscussion };
  }, [refresh, reloadDiscussion]);
  const confirm = useCallback(async () => {
    const run = ++confirmRun.current;
    setConfirming(true);
    setConfirmFailed(false);
    const [answered] = await Promise.all([readAgain.current.refresh(), readAgain.current.reloadDiscussion()]);
    if (run !== confirmRun.current) return;
    if (answered) setConfirming(false);
    else setConfirmFailed(true);
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (!focusedBefore.current) {
        focusedBefore.current = true;
        return;
      }
      void confirm();
      return () => {
        // Leaving again: whatever that read says is for a screen nobody sees.
        confirmRun.current += 1;
      };
    }, [confirm]),
  );
  // A live refresh that gets through after a failed check answers it as well.
  const recovered = confirmFailed && !loading && !error;
  const holding = confirming && !recovered;
  const discussion = live ? priceDiscussionOf(live) : (heldDiscussion ?? priceDiscussionOf(job));
  // A job that left this shop mid-discussion: its result comes from the
  // discussion's own route, so nothing is said until that route has answered.
  const awaitingHeld = !live && !loading && Boolean(priceDiscussionOf(job)) && !heldSettled;
  const checkFailed = (holding && confirmFailed) || (awaitingHeld && heldFailed);
  const withheld = holding || awaitingHeld;
  // Only a live read says a discussion is still running; a held job may be stale.
  const discussing = !withheld && isDiscussing(discussion) && live?.state === "supplier_assigned";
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
        : window.kind === "expired" && clockKnown
          ? "timed_out"
          : null;
  const ended = answered ?? (busy || withheld ? null : settled);
  const orderFlow = useOrderFlowEnabled(ended === "gone" || ended === "timed_out");
  const outcome = orderFlow && ended === "gone" && job?.shopAcceptance?.status === "timed_out"
    ? "timed_out" : ended;

  // Past the minute on this phone's guess while GRIDGO still says pending:
  // keep every answer open and ask GRIDGO again, a few times, a few seconds apart.
  const askGridgo = !clockKnown && pending && window.kind === "expired" && !outcome;
  const readJobAgain = useRef(reload);
  useEffect(() => {
    readJobAgain.current = reload;
  }, [reload]);
  useEffect(() => {
    if (!askGridgo) return;
    let reads = 1;
    void readJobAgain.current();
    const timer = setInterval(() => {
      if (reads >= EXPIRED_RETRY_LIMIT) {
        clearInterval(timer);
        return;
      }
      reads += 1;
      void readJobAgain.current();
    }, EXPIRED_RETRY_MS);
    return () => clearInterval(timer);
  }, [askGridgo]);

  const needsTick = job ? hasSpecialInstructions(job) : false;
  const notes = job && needsTick ? itemInstructions(job).map((note) => note.text).filter(Boolean).join("\n") : "";
  const summary = job ? expressAlertSummary(job, names) : null;
  const price = staff ? null : (summary?.printingMinor ?? null);
  const acceptFirst = job ? isAcceptFirstExpress(job) : false;
  const colors = useThemeColors();
  // Extras agreed in chat (report 2F969819 screen 2.0.3): accept-first jobs, before answering.
  const fixed = isFixedPriceExpress(job);
  const extrasOpen = canEditExtras(job) && !outcome;
  const chatOpen = extrasOpen || (fixed && pending && !outcome);
  const extras = shopExtrasOf(job);
  const { candidates } = useChatAgreement(orderId || undefined, chatOpen);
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
  const discussable = Boolean(job && !outcome && !withheld && canDiscussPrice(job, { staff, now }));
  const rows = job ? expressPrintRows(job, names) : [];
  const hasDesignLinks = job ? orderDesignLinks(job).length > 0 : false;
  const product = expressProductOf(job);
  const unitCount = product?.unitCount ?? view?.totalPages ?? null;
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
    const generation = liveGeneration();
    setBusy("decline");
    setActionError(null);
    const before = (job.expressOrder as { currentSupplierId?: string | null } | null | undefined)?.currentSupplierId ?? null;
    try {
      const expressOrder = (await api.declineExpress(job.id, ALERT_DECLINE_REASON))?.expressOrder;
      if (unpaidOutcome) {
        recordReplacementResult(job.id, { title: "Offer refused", body: unpaidOutcome }, generation);
        return;
      }
      // Said only when GRIDGO's answer shows the job with another shop.
      const after = expressOrder?.currentSupplierId ?? null;
      const movedOn = Boolean(after && before && after !== before && !expressOrder?.repickRequired);
      useToasts.getState().show({
        id: `express-declined-${job.id}`,
        title: "Declined",
        body: movedOn ? "It went to the next shop." : unpaidOutcome ?? "",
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

  // Ask price (gridgo-api#530): a shop with no live rate names its prices
  // instead of accepting. Once the form is up it stays, through its own outcome.
  const askOpen = isAwaitingPrices(live);
  const [askLatched, setAskLatched] = useState(false);
  if (askOpen && !askLatched) setAskLatched(true);

  if (replacementResult) return <ReplacementResultScreen {...replacementResult} />;
  if (job && (askOpen || askLatched)) {
    return <AskPriceOffer job={job} live={live} liveLoading={loading} reload={reload} refresh={refresh} rows={rows} staff={staff} onLeave={leave} />;
  }

  const running =
    window.kind === "running" || window.kind === "spans_closed" || (!clockKnown && pending && window.kind === "expired");
  const remainingMs = window.kind === "running" || window.kind === "spans_closed" ? window.deadlineAt.getTime() - now.getTime() : 0;
  const acceptLabel = busy === "accept" ? "Accepting…" : total != null ? `Accept · ${formatPhp(total)}` : "Accept";

  return (
    <View className="flex-1 bg-canvas" style={{ paddingBottom: insets.bottom + 16 }} testID="express-alert">
      <View
        className="flex-row items-center gap-2 border-b border-outline-subtle bg-surface px-2 pb-2"
        style={{ paddingTop: insets.top + 8 }}
      >
        <Pressable
          onPress={leave}
          accessibilityRole="button"
          accessibilityLabel="Back"
          className="gg-touch items-center justify-center"
          style={({ pressed }) => (pressed ? { opacity: 0.6 } : undefined)}
          testID="express-alert-back"
        >
          <ArrowLeft size={24} color={colors.textPrimary} strokeWidth={2} aria-hidden />
        </Pressable>
        <Text className="min-w-0 flex-1 text-h3 font-bold text-text-primary" accessibilityRole="header" numberOfLines={1}>
          {live && unpaidReplacementOutcome(live) ? RESEND_TITLE : "New Express order"}
        </Text>
      </View>

      <ScrollView className="flex-1" contentContainerClassName="gap-3 px-4 pt-4 pb-4" showsVerticalScrollIndicator={false}>
        {running && !outcome && !discussing && !withheld ? (
          <View className="flex-row items-center gap-3 rounded-card bg-accent px-4 py-3" testID="express-alert-timer">
            <View className="min-w-0 flex-1">
              <Text className="text-body text-accent-on" style={{ opacity: 0.8, lineHeight: TIGHT_LINE }}>
                Answer within
              </Text>
              <Text
                className="text-display font-bold text-accent-on"
                style={{ fontVariant: ["tabular-nums"], lineHeight: 34 }}
                accessibilityRole="timer"
                accessibilityLabel={clockKnown ? `${formatCountdown(remainingMs)} left to accept` : "Checking the time left with GRIDGO"}
                testID="express-alert-clock"
              >
                {clockKnown ? formatCountdown(remainingMs) : "Checking…"}
              </Text>
            </View>
            {job && !unpaidOutcome && goesToNextShop(job) ? (
              <Text className="text-body text-accent-on" style={{ opacity: 0.8 }} testID="express-alert-next-shop">
                Next shop at 0:00
              </Text>
            ) : null}
          </View>
        ) : null}

        {!job && loading ? (
          <SkeletonBlock className="h-44 w-full rounded-card" />
        ) : !job ? (
          result || awaitingHeld ? null : (
            <ErrorNotice message={error ?? "This job is not open to your shop any more."} onRetry={() => void reload()} />
          )
        ) : summary ? (
          <>
            <View className="flex-row gap-3">
              {price != null ? (
                <View className="min-w-0 flex-1 rounded-card bg-surface px-4 py-3" testID="express-alert-earn">
                  <Text className="text-body text-text-secondary" style={CARD_LINE}>
                    {fixed && pending ? "Your listed price" : "You earn"}
                  </Text>
                  <Text className="text-h1 font-bold text-text-primary" style={CARD_FIGURE} numberOfLines={1}>
                    {formatPhp(price)}
                  </Text>
                  {perUnit ? (
                    <Text className="text-body text-text-secondary" style={CARD_LINE} testID="express-alert-per-unit">
                      {perUnit}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              <View className="min-w-0 flex-1 rounded-card bg-surface px-4 py-3" testID="express-alert-pages">
                <Text className="text-body text-text-secondary" style={CARD_LINE}>
                  {product?.unit === "sheet" ? "Sheets" : "Pages"}
                </Text>
                <Text className="text-h1 font-bold text-text-primary" style={CARD_FIGURE} numberOfLines={1}>
                  {unitCount != null ? String(unitCount) : "—"}
                </Text>
                <Text className="text-body text-text-secondary" style={CARD_LINE}>
                  {handoffLine(job)}
                </Text>
              </View>
            </View>

            <View className="gap-2 rounded-card bg-surface p-4" testID="express-alert-job">
              <Text className="text-overline text-text-secondary">TO PRINT</Text>
              {live ? <ResentOfferArtwork order={live} /> : null}
              {rows.length ? (
                rows.map((row) => (
                  <View key={row.key} className="flex-row items-center gap-3">
                    <View className="h-14 w-11 rounded-sm border border-outline bg-surface-variant" aria-hidden />
                    <View className="min-w-0 flex-1">
                      <FileName name={row.name} />
                      <Text className="text-body text-text-secondary" style={CARD_LINE} testID="express-alert-specs">
                        {row.specs}
                      </Text>
                      {row.colour ? (
                        <Text className="text-body text-text-secondary" style={CARD_LINE} testID="express-alert-colour">
                          {row.colour}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                ))
              ) : (
                <View className="min-w-0">
                  {summary.title ? (
                    <Text className="text-body-lg font-bold text-text-primary" testID="express-alert-title">
                      {summary.title}
                    </Text>
                  ) : null}
                  {summary.specs ? (
                    <Text className="text-body text-text-secondary" testID="express-alert-specs">
                      {summary.specs}
                    </Text>
                  ) : null}
                </View>
              )}
              {hasDesignLinks ? (
                <View className="flex-row pt-1">
                  <DesignLinkChip />
                </View>
              ) : null}
            </View>
          </>
        ) : null}

        {discussable ? (
          <View className="rounded-card border border-action-yellow bg-action-yellow-soft px-3.5 py-3" testID="express-alert-discuss-tip">
            {/* P1-R1's tip: 15pt type on 19pt lines, three lines in an 82pt panel. */}
            <Text className="text-body text-text-primary" style={{ fontSize: 15, lineHeight: 19 }}>
              {DISCUSS_PRICE_TIP.before}
              <Text className="font-bold">{DISCUSS_PRICE_TIP.bold}</Text>
              {DISCUSS_PRICE_TIP.after}
            </Text>
          </View>
        ) : null}

        {extrasOpen && !withheld ? (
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
          </View>
        ) : null}
        {chatOpen && !withheld ? (
          <Pressable
            onPress={openChat}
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
        ) : null}

        {job && needsTick && !outcome && !withheld ? (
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

        {outcome ? (
          <View className="gg-card gap-1" accessibilityLiveRegion="polite" testID="express-alert-outcome">
            <Text className="text-h3 text-text-primary">
              {outcome === "priced" && result ? result.title : OUTCOME_TITLE[outcome]}
            </Text>
            {outcome === "priced" ? (
              result?.line ? <Text className="text-body text-text-secondary">{result.line}</Text> : null
            ) : (outcome === "timed_out" || outcome === "declined") && unpaidOutcome ? (
              <Text className="text-body text-text-secondary">{unpaidOutcome}</Text>
            ) : orderFlow && (outcome === "timed_out" || outcome === "gone") ? (
              <Text className="text-body text-text-secondary">
                {outcome === "timed_out" ? "The time to answer this offer ran out." : "This offer is no longer available."}
              </Text>
            ) : (outcome === "timed_out" || outcome === "declined") && job && !goesToNextShop(job) ? null : (
              <Text className="text-body text-text-secondary">
                {outcome === "accepted" && !acceptFirst ? "It's on To do." : OUTCOME_LINE[outcome]}
              </Text>
            )}
          </View>
        ) : null}

        {actionError ? (
          <Text className="text-body text-error" accessibilityRole="alert">
            {actionError}
          </Text>
        ) : null}
      </ScrollView>

      <View className="px-4 pt-3">
        {withheld && checkFailed ? (
          <View testID="express-alert-check-failed">
            <ErrorNotice
              message="Could not check this job with GRIDGO. Check your connection and try again."
              onRetry={() => void (confirmFailed ? confirm() : reloadDiscussion())}
            />
          </View>
        ) : withheld ? (
          <View testID="express-alert-confirming" accessibilityLabel="Checking this job with GRIDGO">
            <SkeletonBlock className="h-14 w-full rounded-card" />
          </View>
        ) : outcome || !job ? (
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
              <View className="min-w-0 flex-1">
                <DeclineButton busy={busy} onPress={() => void decline()} />
              </View>
              <View className="min-w-0 flex-1">
                <Pressable
                  onPress={() => void discuss()}
                  disabled={busy != null}
                  accessibilityRole="button"
                  accessibilityLabel="Discuss price"
                  accessibilityState={{ disabled: busy != null }}
                  className={
                    busy != null
                      ? "gg-disabled min-h-14 flex-row items-center justify-center gap-2 rounded-card border-2 border-accent bg-action-yellow px-2"
                      : "min-h-14 flex-row items-center justify-center gap-2 rounded-card border-2 border-accent bg-action-yellow px-2"
                  }
                  style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
                  testID="express-alert-discuss"
                >
                  <MessageSquare size={18} color={colors.actionYellowOn} strokeWidth={2} aria-hidden />
                  <Text className="text-body-lg font-bold text-action-yellow-on" numberOfLines={1}>
                    {busy === "discuss" ? "Opening…" : "Discuss price"}
                  </Text>
                </Pressable>
              </View>
            </View>
            <Pressable
              onPress={() => void accept()}
              disabled={busy != null}
              accessibilityRole="button"
              accessibilityLabel={acceptLabel}
              accessibilityState={{ disabled: busy != null }}
              className={
                busy != null
                  ? "gg-disabled min-h-14 flex-row items-center justify-center rounded-card bg-accent px-4"
                  : "min-h-14 flex-row items-center justify-center rounded-card bg-accent px-4"
              }
              style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
              testID="express-alert-accept"
            >
              <Text className="text-h3 font-bold text-accent-on">{acceptLabel}</Text>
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
    </View>
  );
}

/**
 * A file's name on one line. A name with no spaces would otherwise break
 * anywhere, splitting ".pdf" onto a line of its own at 360 dp; the base
 * shortens and the extension always shows.
 */
/**
 * P1-R1 sets its cards closer than the type scale's own leading: the figure
 * on a 30pt line between two 16pt lines makes an 86pt card, not 114.
 */
const TIGHT_LINE = 18;
const CARD_LINE = { lineHeight: 16 } as const;
const CARD_FIGURE = { lineHeight: 30 } as const;
const NAME_LINE = { lineHeight: 20 } as const;

function FileName({ name }: { name: string }) {
  const dot = name.lastIndexOf(".");
  const split = dot > 0 && name.length - dot <= 6;
  const base = split ? name.slice(0, dot) : name;
  const extension = split ? name.slice(dot) : "";
  return (
    <View className="flex-row" accessible accessibilityLabel={name} testID="express-alert-title">
      <Text className="shrink text-body-lg font-bold text-text-primary" style={NAME_LINE} numberOfLines={1}>
        {base}
      </Text>
      {extension ? (
        <Text className="text-body-lg font-bold text-text-primary" style={NAME_LINE}>
          {extension}
        </Text>
      ) : null}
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
      className={
        busy != null
          ? "gg-disabled min-h-14 flex-row items-center justify-center rounded-card border border-outline bg-surface px-2"
          : "min-h-14 flex-row items-center justify-center rounded-card border border-outline bg-surface px-2"
      }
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
