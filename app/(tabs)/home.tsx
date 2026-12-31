import { NewOrders } from "@/components/NewOrders";
import type { WorkCheck } from "@/hooks/usePrintRequests";
import { useReadVersion } from "@/hooks/useReadVersion";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { usePhotoLinkRefresh } from "@/hooks/usePhotoLinkRefresh";
import { useUser } from "@clerk/expo";
import { useTourAutoStart, useTourScreen } from "@/hooks/useTourScreen";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, RefreshControl, ScrollView, Text, View } from "react-native";
import { Pressable } from "@/components/Pressable";
import { ChevronDown, ChevronRight, Zap } from "lucide-react-native";
import { router, useFocusEffect, type Href } from "expo-router";

import { AlertsBell } from "@/components/AlertsBell";
import { ChatButton } from "@/components/ChatButton";
import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { ExpressJobCard } from "@/components/express/ExpressJobCard";
import { HomePlayOptInCard } from "@/components/HomePlayOptInCard";
import { SamplePhoto } from "@/components/SamplePhoto";
import { SchedulingNotice } from "@/components/SchedulingNotice";
import { PrimaryButton } from "@/components/PrimaryButton";
import { LinkPill } from "@/components/LinkPill";
import { LegalNoticeCard } from "@/components/legal/LegalNoticeCard";
import { PushEnableCard } from "@/components/PushEnableCard";
import { ScreenHeader } from "@/components/ScreenHeader";
import { SecondaryButton } from "@/components/SecondaryButton";
import { ShopNotReadyCard, ShopReadyLine, ShopSetupGaps } from "@/components/ShopReadiness";
import { SkeletonBlock } from "@/components/Skeleton";
import { StatusChip } from "@/components/StatusChip";
import { GroupOrderChip } from "@/components/GroupOrderChip";
import { ThemeToggle } from "@/components/ThemeToggle";
import { TodoRow } from "@/components/TodoRow";
import { TourTarget } from "@/components/TourTarget";
import * as api from "@/lib/api";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import { clerkDisplayName } from "@/lib/clerk";
import { buildTodo, greeting, homeHeadline, type Obligation } from "@/lib/homeBoard";
import { expressStage, quickAction, todoTitle } from "@/lib/todo";
import { boardCountLine, boardPrompt, photoViewUrl, type Listing, type ServiceLine } from "@/lib/listings";
import { loadBoard } from "@/lib/listingsApi";
import { isTightBeforeAccepting } from "@/lib/scheduling";
import { expressStalled, missedJobsPaused, statusPillLabel } from "@/lib/shopStatus";
import { MissedJobsPaused } from "@/components/jobs/MissedJobsPaused";
import { shopAccountKey } from "@/lib/shopContext";
import { useAlertsStore } from "@/store/alerts";
import { actingContextKey, canRunShop, isMatchable, isShopOwner, isShopStaff, moneyOwnerKey, productPreviewOwner, setupOwner, useSession } from "@/store/session";
import { KnockEntry } from "@/components/home/KnockEntry";
import { ShopSetupCard } from "@/components/home/ShopSetupCard";
import { useExpressAlert } from "@/store/expressAlert";
import { useToasts } from "@/store/toasts";
import { jobNotice } from "@/hooks/useShopSetup";
import { stillSetupOwner, useSetupShop } from "@/hooks/useSetupShop";
import { waitingJob } from "@/lib/shopSetup";
import { useSetupNudgeCheck } from "@/hooks/useSetupNudgeCheck";
import { useSetupResume } from "@/hooks/useSetupResume";
import { useGuidedSignup } from "@/store/guidedSignup";
import { setupComplete } from "@/lib/guidedSignup";
import { VerifyNoticeCard } from "@/components/verify/VerifyNoticeCard";
import { useShopVerification } from "@/hooks/useShopVerification";
import { missingPapers, todoVerifyNotice } from "@/lib/shopVerification";
import { useVerifyOffer } from "@/store/verifyOffer";
import { HomeSwitchCard } from "@/components/home/HomeSwitchCard";
import { MoreOrdersCard } from "@/components/home/MoreOrdersCard";
import { PaperReminder } from "@/components/paper/PaperReminder";
import { AskPriceBanner } from "@/components/home/AskPriceBanner";
import { PrintRequestsEntry } from "@/components/PrintRequestsEntry";
import { useHomeSettings, useSavedAddProducts } from "@/hooks/useHomeSettings";
import { ADD_PRODUCTS_COPY, savedAddProductsOnBoard } from "@/lib/addProducts";
import { documentsSetupHref } from "@/lib/askPrice";
import { expressDocumentsStanding, onlyExpressDocuments } from "@/lib/productNudge";
import {
  EXPRESS_LAYOUT_FIX,
  EXPRESS_LAYOUT_REQUIRED,
  EXPRESS_LAYOUT_REVIEW,
  expressLayoutNotice,
  expressNeedsPrintLayouts,
  expressSettingsHref,
} from "@/lib/express";
import { EXPRESS_PLAN_PRICES_FIX, EXPRESS_PLAN_PRICES_REQUIRED } from "@/lib/expressPlanPricing";
import { useHomeLocationFixes } from "@/hooks/useHomeLocationFixes";
import { useHomePrinter } from "@/store/homePrinter";
import { usePlayOptIn } from "@/store/playOptIn";
import { useEarnings } from "@/store/money";
import { useShopStatus } from "@/store/shopStatus";
import { useExpressReach } from "@/store/expressReach";
import { loadServiceLines } from "@/hooks/useBoard";
import { loadReadiness } from "@/hooks/useReadiness";
import type { Readiness } from "@/lib/readiness";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { useThemeColors } from "@/hooks/useTheme";
import { expressGroup } from "@/lib/expressOrder";
import { voucherCashBlocked } from "@/lib/voucherCashBlocked";

type QuietRead = { loading: boolean; error: string | null };

/**
 * To do: the floor at a glance (gridgo-supplier#269).
 *
 * A count of what needs the shop, then the work in the order it should be
 * done: Express cards on top — a five-minute offer to accept, or an accepted
 * job to mark ready — then every other job as a row whose next step (Ready,
 * Code, Photos) is a button on the row. All jobs and Schedule open from here.
 *
 * The Owner's figure — the shop's own money that has stopped moving, see
 * `lib/homeBoard` — sits under the work as one line into Money. Staff work the
 * same screen without it, and without the board, readiness or team cards,
 * which are the Owner's.
 */
export default function HomeScreen() {
  const actor = useSession(s => setupOwner(s) ? actingContextKey(s) : null);
  return <Floor key={actor} />;
}

function Floor() {
  const candidate = useSession(setupOwner);
  const productOwner = useSession(productPreviewOwner);
  const [attempt, setAttempt] = useState(0);
  const retryQueues = useCallback(() => {
    if (candidate) setAttempt(n => n + 1);
  }, [candidate]);
  useLiveRefresh(["settings"], retryQueues);
  const { user, refresh } = useSession();
  const staff = isShopStaff(user);
  const { user: clerkUser } = useUser();
  const colors = useThemeColors();
  const refreshAlerts = useAlertsStore((s) => s.refresh);
  const [jobs, setJobs] = useState<api.Order[]>([]);
  const [listings, setListings] = useState<Listing[]>([]);
  const [services, setServices] = useState<ServiceLine[]>([]);
  const [boardTotal, setBoardTotal] = useState<number | undefined>(undefined);
  // GRIDGO's matching verdict. Null on an API that predates it: Home then
  // draws exactly what it drew before.
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  // False while GRIDGO has no board routes: nothing to nag a shop about.
  const [boardOpen, setBoardOpen] = useState(false);
  // Optional failures stay with their own read, never the floor's error.
  // They remain quiet: the board is absent and the bell keeps its last count.
  const [boardRead, setBoardRead] = useState<QuietRead>({ loading: false, error: null });
  const [alertsRead, setAlertsRead] = useState<QuietRead>({ loading: false, error: null });
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // People who joined the team and wait on the Owner's answer.
  const [joining, setJoining] = useState<string[]>([]);
  const waitingOnOps = !isMatchable(user);

  /**
   * The board rides along with the floor.
   *
   * It is a second, quieter question — is there anything for a client to
   * choose? — and it must never delay or break the first one, so it is loaded
   * beside the jobs and its failures are simply an absent card rather than an
   * error on a screen about work.
   */
  const loadBoardQuietly = useCallback(async (current: () => boolean) => {
    setBoardRead({ loading: true, error: null });
    try {
      const [board, lines, verdict] = await Promise.all([
        loadBoard(),
        loadServiceLines(),
        loadReadiness(),
      ]);
      if (!current()) return;
      setServices(lines);
      setListings(board.status === "ok" ? board.value.listings : []);
      setBoardTotal(board.status === "ok" ? board.value.total : undefined);
      setBoardOpen(board.status === "ok");
      setBoardRead({ loading: false, error: board.status === "failed" ? board.message : null });
      // Whether a product takes Express, from this same read (UX review S-02).
      if (canRunShop(useSession.getState().user)) {
        void (board.status === "ok" ? useExpressReach.getState().loadFrom(board.value) : useExpressReach.getState().load());
      }
      // Keep the last verdict through a failed read rather than blanking it.
      if (verdict) setReadiness(verdict);
    } catch (e) {
      if (!current()) return;
      setBoardOpen(false);
      setBoardRead({
        loading: false,
        error: humanizeApiError(e, offlineMessage("load your board")),
      });
    }
  }, []);

  const loadAlertsQuietly = useCallback(async (current: () => boolean) => {
    setAlertsRead({ loading: true, error: null });
    try {
      await refreshAlerts();
      if (current()) setAlertsRead({ loading: false, error: null });
    } catch (e) {
      if (!current()) return;
      setAlertsRead({
        loading: false,
        error: humanizeApiError(e, offlineMessage("load your alerts")),
      });
    }
  }, [refreshAlerts]);

  const beginRead = useReadVersion();
  const loadJoining = useCallback(async (current: () => boolean) => {
    try {
      const { members } = await api.getShopTeam();
      if (current()) setJoining(members.filter((m) => m.status === "pending").map((m) => m.name));
    } catch {
      // A quiet extra: the Team screen still lists them.
    }
  }, []);
  const reload = useCallback(async () => {
    const current = beginRead();
    // The board, readiness and team are the Owner's; GRIDGO refuses them to Staff.
    if (!staff) void loadJoining(current);
    const boardTask = staff ? Promise.resolve() : loadBoardQuietly(current);
    if (waitingOnOps) {
      await Promise.all([refresh(), boardTask]);
      return;
    }
    const alertsTask = loadAlertsQuietly(current);
    setLoading(true);
    try {
      const owner = moneyOwnerKey(useSession.getState());
      const list = await (owner ? useEarnings.getState().load() : api.listJobs());
      if (!current()) return;
      setJobs(list);
      setError(null);
      setLoaded(true);
    } catch (e) {
      if (!current()) return;
      setError(humanizeApiError(e, offlineMessage("load your floor")));
    } finally {
      if (current()) setLoading(false);
      // Publish the floor first, but keep reload pending for refresh/SSE
      // serialization until the optional work has also settled.
      await Promise.all([boardTask, alertsTask]);
    }
  }, [beginRead, loadBoardQuietly, loadAlertsQuietly, loadJoining, refresh, waitingOnOps, staff]);

  useLiveRefresh(["jobs", "orders", "payouts", "identity", "approvals", "catalog", "services", "availability"], reload);
  // The board strip's photo links expire in five minutes; a resume re-reads
  // only the board, not the floor.
  const beginBoardRead = useReadVersion();
  usePhotoLinkRefresh(boardOpen ? listings : null, () => loadBoardQuietly(beginBoardRead()));

  useFocusEffect(
    useCallback(() => {
      void reload();
      if (!candidate) return;
      const sub = AppState.addEventListener("change", state => {
        if (state === "active") {
          retryQueues();
          void reload();
        }
      });
      return () => sub.remove();
    }, [candidate, reload, retryQueues]),
  );

  // The status pill's answer, shared with My shop and the status sheet.
  const shopStatus = useShopStatus((s) => s.status);
  const expressReach = useExpressReach((s) => s.reach);
  const loadStatus = useCallback(async () => {
    // Whether a product takes Express, so "Express on" is said only when true
    // (UX review S-02). Only those who run the board read it; Staff see the plain pill.
    // An Owner's comes with Home's board read; a Manager's floor reads no board.
    if (staff && canRunShop(useSession.getState().user)) void useExpressReach.getState().load();
    await useShopStatus.getState().load();
  }, [staff]);
  useFocusEffect(
    useCallback(() => {
      void loadStatus();
    }, [loadStatus]),
  );
  // A missed job, a pause or an opening changes the status behind the floor.
  useLiveRefresh(["availability", "notifications"], loadStatus);

  // A Play install reports its channel here. Eligible APK shops get the opt-in card.
  const loadPlayOptIn = useCallback(() => {
    void usePlayOptIn.getState().load(useSession.getState().user?.id ?? null);
  }, []);
  useFocusEffect(loadPlayOptIn);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") loadPlayOptIn();
    });
    return () => subscription.remove();
  }, [loadPlayOptIn]);

  const refreshSetup = useRef<(() => Promise<void>) | null>(null);
  const firstLoad = loading && !loaded;
  const verification = useShopVerification();
  // A home printer's switch, level and weekly count (gridgo-api#412). Owner only:
  // GRIDGO refuses /me/home-printer to Staff, which reads as "not a home printer".
  const home = useHomePrinter((st) => st.home);
  const loadHome = useCallback(async () => {
    if (!staff) await useHomePrinter.getState().load();
  }, [staff]);
  useFocusEffect(
    useCallback(() => {
      void loadHome();
    }, [loadHome]),
  );
  useLiveRefresh(["availability", "catalog", "identity", "jobs"], loadHome);
  const shopKindError = useHomePrinter(st => st.error);
  const { refreshing, onRefresh } = usePullToRefresh(() => Promise.all([
    reload(), retryQueues(), refreshSetup.current?.(), shopKindError ? loadHome() : undefined,
  ]));
  useHomeLocationFixes(Boolean(home) && !staff);
  // The shop's papers card names a business permit; a home printer's levels live on its own card.
  const verifyNotice =
    verification.read && !home
      ? todoVerifyNotice(verification.read.verification, missingPapers(verification.read.files))
      : null;
  // Sign-up's last, skippable step: Get verified opens once over To do.
  const offerVerify = useVerifyOffer((st) => st.open);
  useEffect(() => {
    if (!offerVerify || home === null || !verification.read || verification.read.verification.verified) return;
    useVerifyOffer.getState().consume();
    router.push((home ? "/home-printer?first=1" : "/verify?first=1") as Href);
  }, [home, offerVerify, verification.read]);

  const headline = homeHeadline(jobs);
  const todo = buildTodo(jobs);
  // With an actionable Express card on top, the card owns the yellow; an
  // awaiting-payment card carries only a secondary chat action, so the first
  // real obligation still keeps its hero card and primary action.
  // A blocked voucher order's card asks for nothing, so it never takes the yellow.
  const expressOwnsYellow = todo.express.some((job) => expressStage(job) !== "awaiting_payment" && !voucherCashBlocked(job));
  const first: Obligation | undefined = expressOwnsYellow ? undefined : todo.after[0];
  const rest = expressOwnsYellow ? todo.after : todo.after.slice(1);
  const thingsToDo = todo.express.length + todo.after.length;
  /*
    The first-run tour starts here, once, for a shop with no job on its books
    (`lib/tour.ts`). A shop still with Operations has none by definition. Its
    Home step lights the Jobs tab, so the floor only has to have arrived.
  */
  // A new Express offer has a minute on it: nothing may cover it, the tour included.
  const offerPending = todo.express.some((job) => expressStage(job) === "offer");
  useTourScreen("home", (waitingOnOps || !firstLoad) && !offerPending);
  /*
    "Change prices or times" (CEO answer of 7 December 2026, Q5): the Owner's
    way back into Add products, which Review promises. Decided from the board
    page this screen already read and the settings read it already makes; only
    a board longer than that page, with the switch on, asks GRIDGO once more.
    A shop with Operations makes no settings read today: it makes one only
    when its board page shows an Add products listing or cannot tell (the
    board is longer than the page), because Review told it it could change
    prices from Home. A complete page with none still asks nothing.
  */
  const savedOnBoard = boardOpen ? savedAddProductsOnBoard(listings, boardTotal) : boardRead.error ? null : false;
  // No live Documents price yet (gridgo-api#530): the Owner is invited to set them.
  const { noPricesYet: askPriceBanner, addProductsOn, requestsOn, newOrdersOn, knocksOn, checkingOrders, settingsFailed } = useHomeSettings(
    isShopOwner(user) && !waitingOnOps,
    // A page that cannot tell (a longer board, or a failed read) asks once, for a shop with Operations too:
    // its first saved table can sit beyond the page Home reads, and Review promised it this entry.
    isShopOwner(user) && !staff && savedOnBoard !== false,
    attempt,
  );
  const changePrices = useSavedAddProducts(addProductsOn, savedOnBoard);
  // Not over a half-finished sign-up: its card is the one thing to do first.
  const guided = useGuidedSignup((st) => st.signup);
  const shopRead = useGuidedSignup((st) => st.shopRead);
  // The tour waits until GRIDGO has said whether guided setup is finished:
  // a shop mid-way through it is shown the setup card, not a tour of a floor
  // it cannot use yet.
  const setupPending =
    (canRunShop(user) && !shopRead) || Boolean(guided?.supplierId && !setupComplete(guided));
  // The onboarding line left after the shop opened goes back to its step;
  // an older shop gets one missing item at a time (report 2EBCAAF0).
  useSetupResume(canRunShop(user));
  const setupShop = useSetupShop();
  const showChecklist = Boolean(setupShop && !setupPending);
  const [setupCheck, setSetupCheck] = useState<WorkCheck>("checking");
  const awaitingSetupCheck = !!candidate && !setupPending && (!!shopKindError || (showChecklist ? setupCheck !== "clear" : !home));
  // Home printers also need clear queues before any setup reminder opens.
  const [orders, setOrders] = useState<WorkCheck>("checking");
  const [requests, setRequests] = useState<WorkCheck>("checking");
  const [knocks, setKnocks] = useState<WorkCheck>("checking");
  const checkKnocks = !!candidate && knocksOn;
  const previousKnocks = useRef<WorkCheck>(knocks);
  useEffect(() => {
    const prior = previousKnocks.current;
    previousKnocks.current = knocks;
    if (prior === "waiting" && knocks === "clear" && showChecklist) void refreshSetup.current?.();
  }, [knocks, showChecklist]);
  const queues = [newOrdersOn && orders, requestsOn && requests, checkKnocks && knocks];
  const queuesFailed = !!candidate && (settingsFailed || queues.includes("failed"));
  const incomingWork = queuesFailed || checkingOrders || queues.includes("checking") || queues.includes("waiting");
  const pendingJob = jobs.some(waitingJob);
  const jobWaiting = incomingWork || pendingJob || (!waitingOnOps && (!loaded || loading || !!error));
  // The headline and empty card must agree even when only the checklist sees a job.
  const workPendingOrUnknown = !!candidate && (jobWaiting || awaitingSetupCheck);
  const workTitle = (newOrdersOn && orders === "waiting") || (requestsOn && requests === "waiting")
    ? "Check print requests"
    : checkKnocks && knocks === "waiting" ? "Check Knocks"
    : queuesFailed || error || shopKindError || setupCheck === "failed" || setupCheck === "waiting" || pendingJob
      ? "Check incoming work" : "Checking incoming work…";
  // Preview home printers still use the older reminder. Give incoming work
  // the same priority here as on the storefront checklist.
  const expressAlert = useExpressAlert(s => !!candidate && !!(s.pending || s.open));
  const notice = useToasts(s => !!candidate && jobNotice(s));
  const offerProduct = setupShop && productOwner && !setupPending && !expressAlert && !notice;
  const allowNextStep = !candidate || (!!home && !workPendingOrUnknown && !expressAlert && !notice);
  useSetupNudgeCheck(readiness, shopAccountKey(user), allowNextStep && isShopOwner(user) && !setupPending && !offerPending && !askPriceBanner);
  useTourAutoStart(!setupPending && (waitingOnOps || (loaded && !error && jobs.length === 0)));

  const board = boardOpen ? boardPrompt(listings, services, !waitingOnOps) : null;
  const needsBoardWork = board != null && board.kind !== "ready";
  /*
    Ready or not is GRIDGO's matching verdict and nothing else — never the
    approval checklist, never setup completion. A shop whose listings match
    must not read "Not ready" (gridgoph/gridgo-supplier#100).
  */
  const notReady = readiness != null && !readiness.ready;
  const listingNames = Object.fromEntries(listings.map((l) => [l.id, l.name]));
  const expressRepair = !staff && boardOpen
    ? listings.find(expressNeedsPrintLayouts) ?? listings.find(expressLayoutNotice)
    : null;
  const expressNotice = expressRepair ? expressLayoutNotice(expressRepair) : null;
  // Express documents and nothing else: "More orders waiting" (report 32D616D3).
  const expressOnly =
    !staff && boardOpen && onlyExpressDocuments(listings, boardTotal)
      ? expressDocumentsStanding(listings, services, !waitingOnOps, readiness)
      : null;
  const nudgeTakesYellow = !expressOwnsYellow && !first && !notReady;
  // Only a listing whose editor has the Express switch; any other Documents listing goes through the add flow.
  const documentsSetup = documentsSetupHref(listings);
  // With Not ready up, setting prices is its first step: one card, not two that disagree.
  const askInNotReady = askPriceBanner && notReady;

  function addProduct() {
    const alert = useExpressAlert.getState();
    if (!setupShop || !stillSetupOwner(setupShop) || !productOwner || productPreviewOwner(useSession.getState()) !== productOwner ||
        alert.pending || alert.open || jobNotice(useToasts.getState())) return;
    router.push("/preview-products/pick" as Href);
  }

  function openChangePrices() {
    router.push({ pathname: "/shop/add-products", params: { from: "home" } } as unknown as Href);
  }

  function openJob(orderId: string) {
    router.push({ pathname: "/job/[id]", params: { id: orderId } });
  }

  function open(obligation: Obligation) {
    router.push({
      pathname: obligation.route,
      params: obligation.actionKind
        ? { id: obligation.orderId, action: obligation.actionKind }
        : { id: obligation.orderId },
    });
  }

  /*
    Paused for missed jobs (report 8CBA54AF, screen J1): until the Owner
    answers, Jobs is that question. Staff cannot answer it, so they keep the
    floor, where the status pill reads "Paused".
  */
  if (isShopOwner(user) && !user?.worker && missedJobsPaused(shopStatus) && shopStatus?.performance) {
    return (
      <MissedJobsPaused
        shopName={user?.supplierName || "Your shop"}
        performance={shopStatus.performance}
      />
    );
  }

  return (
    <View className="gg-screen">
      <ScrollView
        className="flex-1"
        contentContainerClassName="gg-page pb-10"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.textMuted}
          />
        }
      >
        {/*
          The mark is not here on purpose. A shop on its own floor knows whose
          app this is; what it does not know is what today looks like. So the
          header carries the shop's own name, and the corner carries the inbox.
          The lockup lives at the door: sign-in, onboarding, accreditation.

          What used to sit in that corner was a chip counting today's jobs. It
          was not alerts and it read as alerts, which is the worst of both — so
          the corner is now a real bell, on this masthead and every other one in
          the bar. What is due and what is late is said properly below, on the
          obligations this screen is built around, and again on Schedule.
        */}
        <ScreenHeader
          eyebrow={greeting(clerkDisplayName(clerkUser) || user?.name)}
          title={
            waitingOnOps || !loaded ? user?.supplierName || "Your shop"
              : !thingsToDo && workPendingOrUnknown ? workTitle
              : todoTitle(thingsToDo)
          }
          right={
            <View className="flex-row items-center gap-1" accessibilityState={{ busy: alertsRead.loading }}>
              <ThemeToggle />
              {staff ? null : <ChatButton />}
              <AlertsBell />
            </View>
          }
        />

        {/*
          The status pill (gridgo-supplier#267): what clients can send this
          shop right now, in a few words, opening the status sheet. It replaced
          the old "Express on" pill that sent a shop to Products to find a
          switch. Staff see it too; the sheet holds its controls still for them.
        */}
        {shopStatus ? (
          <Pressable
            onPress={() => router.push("/shop-status" as Href)}
            accessibilityRole="button"
            accessibilityLabel={`${statusPillLabel(shopStatus, new Date(), expressReach)}. Open shop status.`}
            className="gg-touch mb-4 flex-row items-center gap-1.5 self-start rounded-pill border border-outline bg-surface px-3"
            style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
            testID="shop-status-pill"
          >
            <Zap
              size={14}
              color={
                expressStalled(shopStatus, expressReach)
                  ? colors.warning
                  : shopStatus.expressEnabled
                    ? colors.info
                    : colors.textMuted
              }
              strokeWidth={2.25}
            />
            <Text className="text-caption font-medium text-text-primary">
              {statusPillLabel(shopStatus, new Date(), expressReach)}
            </Text>
            <ChevronDown size={14} color={colors.textMuted} aria-hidden />
          </Pressable>
        ) : null}

        {/*
          An editorial change to a legal document: read once, never asked to
          agree to. Under the masthead because it is rare and closes for good
          with one tap; it draws nothing once seen on this phone.
        */}
        <LegalNoticeCard className="mb-4" />
        {queuesFailed ? (
          <View className="mb-4">
            <ErrorNotice announce message="Couldn’t check incoming work." retryLabel="Retry incoming work" onRetry={retryQueues} />
          </View>
        ) : null}
        {checkKnocks ? <KnockEntry onCheck={setKnocks} /> : null}
        {newOrdersOn && !staff ? <NewOrders onCheck={candidate ? setOrders : undefined} /> : null}
        {requestsOn && !staff ? (
          <PrintRequestsEntry onCheck={candidate ? setRequests : undefined} verifyFor={home ? candidate : null} />
        ) : null}

        {/* Printing from home: the switch is the floor's first question (gridgo-api#412),
            unless an Express job is on the clock — then the job comes first. */}
        {home && !staff && !todo.express.length ? (
          <View className="mb-6">
            <HomeSwitchCard home={home} />
          </View>
        ) : null}

        {joining.length ? (
          <Pressable
            onPress={() => router.push("/team")}
            accessibilityRole="button"
            accessibilityLabel={`${joinLine(joining)}. Open your team.`}
            className="gg-card mb-4 flex-row items-center gap-3"
            style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
          >
            <View className="min-w-0 flex-1 gap-1">
              <StatusChip tone="warning" icon="clock" label="Waiting" />
              <Text className="text-body font-medium text-text-primary" numberOfLines={2}>
                {joinLine(joining)}
              </Text>
            </View>
            <ChevronRight size={20} color={colors.textMuted} aria-hidden />
          </Pressable>
        ) : null}

        {/*
          Shaped to the screen that replaces it — the figure, the card with its
          action, two rows — so the floor does not grow under the shop's thumb
          the moment it lands.
        */}
        {waitingOnOps && notReady && readiness ? (
          <View className="mt-2">
            {/*
              A shop with Operations sees its whole list, approval included,
              instead of a single "being reviewed": what it can do while it
              waits is usually a listing, and the list says which one.
            */}
            <ShopNotReadyCard
              readiness={readiness}
              listingNames={listingNames}
              listingCount={boardTotal}
              takesYellow
            />
            {!showChecklist ? (
              <View className="mt-4">
                <ShopSetupGaps readiness={readiness} />
              </View>
            ) : null}
            <HomePlayOptInCard />
            <PushEnableCard spacing="above" quietAfterExplainer />
          </View>
        ) : null}

        {waitingOnOps && !notReady ? (
          <View className="mt-2">
            <EmptyState
              title="Operations is reviewing your shop"
              body="The floor stays empty until they approve."
              actionLabel="Open accreditation"
              onAction={() => router.push("/accreditation")}
              {...(board
                ? {
                    secondaryLabel: "Build your board while you wait",
                    onSecondary: () => router.push("/catalogues"),
                  }
                : {})}
            />
            {/*
              Operations' answer is the notification a waiting shop most wants
              with GRIDGO closed. Draws nothing once the phone allows them.
            */}
            <HomePlayOptInCard />
            <PushEnableCard spacing="above" quietAfterExplainer />
          </View>
        ) : null}

        {waitingOnOps && changePrices ? (
          <View className="mt-4 flex-row flex-wrap gap-2">
            <LinkPill label={ADD_PRODUCTS_COPY.home.entry} onPress={openChangePrices} testID="home-change-prices" />
          </View>
        ) : null}

        <PaperReminder />
        {askPriceBanner && !askInNotReady ? (
          <AskPriceBanner takesYellow={nudgeTakesYellow} href={documentsSetup} />
        ) : null}

        {expressRepair && expressNotice ? (
          <View className="gg-card mb-4 gap-2">
            <Text className="text-body-lg font-medium text-text-primary">{expressRepair.name}</Text>
            {expressNotice === EXPRESS_LAYOUT_REVIEW ? (
              <Text className="text-caption text-text-secondary">{expressNotice}</Text>
            ) : (
              <>
                {expressNotice === EXPRESS_LAYOUT_FIX || expressNotice === EXPRESS_PLAN_PRICES_FIX ? (
                  <Text className="text-caption text-text-secondary">
                    {expressNotice === EXPRESS_LAYOUT_FIX ? EXPRESS_LAYOUT_REQUIRED : EXPRESS_PLAN_PRICES_REQUIRED}
                  </Text>
                ) : null}
                <SecondaryButton
                  label={expressNotice}
                  onPress={() => router.push(expressSettingsHref(expressRepair.id))}
                />
              </>
            )}
          </View>
        ) : null}

        {firstLoad && !waitingOnOps ? (
          <View accessibilityRole="progressbar" accessibilityLabel="Loading your floor">
            <View className="gg-card gap-2">
              <SkeletonBlock className="h-4 w-40" />
              <SkeletonBlock className="h-10 w-2/3" />
              <SkeletonBlock className="h-4 w-full" />
              <SkeletonBlock className="h-4 w-4/5" />
            </View>
            <View className="mt-6 gap-2">
              <SkeletonBlock className="h-4 w-16" />
              <View className="gg-card gap-5">
                <View className="gap-3">
                  <View className="flex-row items-center justify-between gap-3">
                    <SkeletonBlock className="h-4 w-28" />
                    <SkeletonBlock className="h-6 w-24 rounded-pill" />
                  </View>
                  <SkeletonBlock className="h-7 w-3/4" />
                  <SkeletonBlock className="h-5 w-2/3" />
                </View>
                <SkeletonBlock className="h-11 w-full" />
              </View>
              <SkeletonBlock className="h-16 w-full rounded-card" />
              <SkeletonBlock className="h-16 w-full rounded-card" />
            </View>
          </View>
        ) : null}

        {error && !loaded && !waitingOnOps ? (
          <EmptyState
            title="Your floor is not reachable"
            body={error}
            actionLabel="Try again"
            onAction={() => void reload()}
          />
        ) : null}

        {!waitingOnOps && !firstLoad && !(error && !loaded) ? (
          <>
            {/*
              Above the figure: a shop GRIDGO cannot match is not getting new
              work, which outranks how much money is waiting. The yellow stays
              with the day's work when there is any.
            */}
            {/*
              Getting verified (report F318781A): short, and only for the
              Owner. A countdown appears only in the last seven days.
              Above Not ready: when new orders pause, this card says why
              and what is owed, which GRIDGO's matching steps do not.
            */}
            {verifyNotice ? (
              <View className="mb-6">
                <VerifyNoticeCard notice={verifyNotice} testID="todo-verify-card" />
              </View>
            ) : null}
            {notReady && readiness ? (
              <View className="mb-6">
                <ShopNotReadyCard
                  readiness={readiness}
                  listingNames={listingNames}
                  listingCount={boardTotal}
                  takesYellow={!first && !askInNotReady}
                  lead={
                    askInNotReady ? (
                      <AskPriceBanner embedded takesYellow={!first} href={documentsSetup} />
                    ) : undefined
                  }
                />
              </View>
            ) : null}
            {todo.express.length ? (
              <View className="gap-3" testID="express-cards">
                {todo.express.map((job) => (
                  <ExpressJobCard key={job.id} job={job} reload={reload} staff={staff} />
                ))}
                {home && !staff ? (
                  <View className="mt-3">
                    <HomeSwitchCard home={home} />
                  </View>
                ) : null}
              </View>
            ) : null}

            {first || rest.length ? (
              <View className={todo.express.length ? "mt-6 gap-2" : "gap-2"}>
                <Text className="text-body font-medium text-text-secondary">
                  {todo.express.length ? "After that" : "Today"}
                </Text>
                {first ? (
                  <NextCard
                    obligation={first}
                    job={jobs.find((job) => job.id === first.orderId)}
                    hideMoney={staff}
                    onPress={() => open(first)}
                  />
                ) : null}
                {rest.map((obligation) => {
                  const job = jobs.find((row) => row.id === obligation.orderId);
                  const quick = job ? quickAction(job) : null;
                  return (
                    <TodoRow
                      key={obligation.id}
                      obligation={obligation}
                      job={job}
                      quick={quick}
                      hideMoney={staff}
                      onOpen={() => openJob(obligation.orderId)}
                      onQuick={() =>
                        quick &&
                        router.push({
                          pathname: quick.route,
                          params: { id: obligation.orderId, action: quick.kind },
                        })
                      }
                      onAlsoOwed={() =>
                        obligation.alsoOwed &&
                        router.push({
                          pathname: obligation.alsoOwed.route,
                          params: { id: obligation.orderId, action: obligation.alsoOwed.actionKind },
                        })
                      }
                    />
                  );
                })}
              </View>
            ) : !todo.express.length && expressOnly ? (
              <MoreOrdersCard documents={expressOnly} takesYellow={nudgeTakesYellow} />
            ) : !todo.express.length && !workPendingOrUnknown ? (
              <EmptyState
                title="Nothing to do right now"
                body={offerProduct ? "We’ll alert you when a job arrives." : "No job is waiting on you. A new one lands here with a sound, and Express jobs come first."}
                {...(offerProduct
                  ? { secondaryLabel: "Add a product", onSecondary: addProduct }
                  : needsBoardWork || notReady || staff
                  ? {}
                  : {
                      secondaryLabel: "Open schedule",
                      onSecondary: () => router.push("/(tabs)/schedule"),
                    })}
              />
            ) : null}

            {/* Every job and the week, one tap from the floor. */}
            <View className="mt-4 flex-row flex-wrap gap-2">
              <TourTarget step="home.jobsTab">
                <LinkPill label="All jobs" onPress={() => router.push("/(tabs)/jobs")} testID="todo-all-jobs" />
              </TourTarget>
              {expressOnly && !first && !rest.length && !todo.express.length && !workPendingOrUnknown && offerProduct ? (
                <LinkPill label="Add a product" onPress={addProduct} />
              ) : null}
              {staff ? null : (
                <LinkPill label="Schedule" onPress={() => router.push("/(tabs)/schedule")} testID="todo-schedule" />
              )}
              {changePrices ? (
                <LinkPill label={ADD_PRODUCTS_COPY.home.entry} onPress={openChangePrices} testID="home-change-prices" />
              ) : null}
            </View>

            {/*
              The Owner's one figure: money that has stopped moving, as a line
              under the work rather than above it. Staff never see it.
            */}
            {staff ? null : (
              <Pressable
                onPress={() => router.push("/(tabs)/money")}
                accessibilityRole="button"
                accessibilityLabel={`${headline.label}: ${api.formatPhp(headline.amountMinor)}. Open Money.`}
                className="gg-touch mt-6 flex-row items-center gap-3 rounded-card bg-surface-variant px-4 py-3"
                style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
                testID="todo-money-line"
              >
                <View className="min-w-0 flex-1">
                  <Text className="text-caption text-text-muted">{headline.label}</Text>
                  <Text className="text-h3 text-text-primary" numberOfLines={1} adjustsFontSizeToFit>
                    {api.formatPhp(headline.amountMinor)}
                  </Text>
                </View>
                <ChevronRight size={20} color={colors.textMuted} aria-hidden />
              </Pressable>
            )}

            {/* With work on the floor, the nudge waits under it and leaves the yellow alone. */}
            {expressOnly && (todo.express.length || first || rest.length) ? (
              <View className="mt-8">
                <MoreOrdersCard documents={expressOnly} takesYellow={false} />
              </View>
            ) : null}

            <HomePlayOptInCard />

            {/*
              Under the day's work, above the board: the way back to phone
              notifications for a shop that said "Not now" to the explainer.
              Draws nothing once the phone allows them.
            */}
            <PushEnableCard spacing="above" quietAfterExplainer />

            {/*
              While "Clients cannot be matched with your shop yet" is up, it
              already names every listing that needs work and the button for
              each, in GRIDGO's words. The older board card would say the same
              thing again below it from the phone's own checklist, so it is
              left out until the shop can be matched.
            */}
            {/* The nudge already says what students see of the board. */}
            {board && !expressOnly && !(notReady && board.kind !== "ready") ? (
              <View className="mt-8 gap-2" accessibilityState={{ busy: boardRead.loading }}>
                <Text className="text-overline text-text-muted">YOUR BOARD</Text>
                {readiness?.ready ? <ShopReadyLine readiness={readiness} /> : null}
                {board.kind === "ready" ? (
                  <SampleStrip listings={listings} />
                ) : (
                  <BoardCard prompt={board} quiet={Boolean(first)} />
                )}
              </View>
            ) : null}

            {readiness && !showChecklist ? (
              <View className="mt-6">
                <ShopSetupGaps readiness={readiness} />
              </View>
            ) : null}

            {error && candidate ? (
              <ErrorNotice announce message="Couldn’t refresh jobs. These figures may be behind." retryLabel="Retry jobs" onRetry={reload} />
            ) : error ? (
              <Text className="mt-4 text-caption text-text-muted">
                Last refresh did not reach GRIDGO, so these figures may be behind. Pull down to
                try again.
              </Text>
            ) : null}
          </>
        ) : null}
        {candidate && shopKindError && !setupPending ? (
          <ErrorNotice message="Couldn’t check shop setup." retryLabel="Retry shop setup" onRetry={loadHome} />
        ) : null}
        {showChecklist && setupShop ? (
          <ShopSetupCard refreshRef={refreshSetup} key={setupShop} shopId={setupShop}
            jobWaiting={jobWaiting} onCheck={setSetupCheck} />
        ) : null}
      </ScrollView>
    </View>
  );
}

/**
 * The one thing to do next, with the screen's only yellow.
 *
 * It states the job, where the job stands, what is owed, and what pressing the
 * button commits the shop to — the same sentence the flow screen will repeat,
 * so nothing is a surprise on the other side of the tap.
 */
function NextCard({
  obligation,
  job,
  hideMoney,
  onPress,
}: {
  obligation: Obligation;
  job?: api.Order;
  hideMoney: boolean;
  onPress: () => void;
}) {
  return (
    <View className="gg-card gap-5">
      <View className="gap-3">
        {/*
          The overline and the state chip share a row only while both fit. A
          long state ("Client can still report") beside the long overline was
          pushed clean off the card, so the row wraps and the chip drops under
          the overline instead of being clipped.
        */}
        <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <Text className="shrink text-overline text-text-muted">
            {obligation.kind === "proof" ? "MONEY WAITING ON YOU" : "NEEDS YOU NEXT"}
          </Text>
          <StatusChip
            tone={obligation.status.tone}
            icon={obligation.status.icon}
            label={obligation.status.label}
          />
        </View>
        <Text className="text-h2 text-text-primary">{obligation.title}</Text>
        <GroupTag job={job} />
        {/* The same Tight badge the job screen shows: it is why the shop may decline. */}
        {job && isTightBeforeAccepting(job) ? <SchedulingNotice order={job} compact /> : null}
        {obligation.kind === "proof" && obligation.amountMinor != null && !hideMoney ? (
          <Text className="text-body-lg font-medium text-text-primary">
            {api.formatPhp(obligation.amountMinor)} waits on this photo
          </Text>
        ) : null}
        <Text className="text-body text-text-secondary">{obligation.detail}</Text>
        {obligation.urgency === "overdue" ? (
          <Text className="text-body font-medium text-error">Past the promised time</Text>
        ) : null}
      </View>
      <PrimaryButton label={obligation.actionLabel} onPress={onPress} />
      {obligation.alsoOwed ? <AlsoOwed orderId={obligation.orderId} owed={obligation.alsoOwed} hideMoney={hideMoney} /> : null}
    </View>
  );
}

/**
 * A proof still owed on a job whose next step leads: one line and a quiet
 * button under the step, so the photo that releases money is not lost and the
 * rider is not kept waiting for it.
 */
function AlsoOwed({
  orderId,
  owed,
  hideMoney,
}: {
  orderId: string;
  owed: NonNullable<Obligation["alsoOwed"]>;
  hideMoney: boolean;
}) {
  return (
    <View className="gap-3 border-t border-outline-subtle pt-4" testID="next-card-also-owed">
      <Text className="text-body text-text-secondary">
        {owed.amountMinor != null && !hideMoney
          ? `Also: ${api.formatPhp(owed.amountMinor)} waits on a photo from you.`
          : "Also: a photo from you is still owed on this job."}
      </Text>
      <SecondaryButton
        label={owed.label}
        onPress={() => router.push({ pathname: owed.route, params: { id: orderId, action: owed.actionKind } })}
      />
    </View>
  );
}

/** A group order's tag under the title: the person at the counter collects every bundle. */
function GroupTag({ job }: { job?: api.Order }) {
  const group = job ? expressGroup(job) : null;
  return group ? (
    <View className="flex-row">
      <GroupOrderChip group={group} />
    </View>
  ) : null;
}

/**
 * The board, when it still needs something.
 *
 * It takes the screen's yellow only when the floor has no obligation to carry
 * it — a shop with a proof owed on a delivered job should not be pulled into
 * writing product copy, and two yellows on one screen means neither of them is
 * the next thing to do.
 */
function BoardCard({
  prompt,
  quiet,
}: {
  prompt: NonNullable<ReturnType<typeof boardPrompt>>;
  quiet: boolean;
}) {
  return (
    <View className="gg-card gap-3">
      <Text className="text-h3 text-text-primary">{prompt.title}</Text>
      <Text className="text-body text-text-secondary">{prompt.body}</Text>
      {quiet ? (
        <SecondaryButton label={prompt.actionLabel} onPress={() => router.push("/catalogues")} />
      ) : (
        <PrimaryButton label={prompt.actionLabel} onPress={() => router.push("/catalogues")} />
      )}
    </View>
  );
}

/**
 * The finished board, at a glance.
 *
 * Deliberately not a second ranking: it is the shop's own board order, cropped
 * to what fits on one row, and its only job is to be a door. The samples here
 * do not open the loupe — on web that would nest a button in this one. A shop
 * that wants to read its board opens its board.
 */
function SampleStrip({ listings }: { listings: Listing[] }) {
  const colors = useThemeColors();

  return (
    <Pressable
      onPress={() => router.push("/catalogues")}
      accessibilityRole="button"
      accessibilityLabel={`Open your board. ${boardCountLine(listings.length)}.`}
      className="gg-card-flush px-3 py-3"
      style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
    >
      <View className="flex-row items-center gap-3">
        <View className="min-w-0 flex-1 flex-row">
          {listings.slice(0, 4).map((listing) => (
            <View key={listing.id} className="w-1/4">
              <SamplePhoto
                fileId={listing.photos[0]?.fileId}
                url={photoViewUrl(listing.photos[0])}
                altText={listing.name}
                gutter="tight"
                emptyLabel=""
                enlarge={false}
              />
            </View>
          ))}
        </View>
        <ChevronRight size={20} color={colors.textMuted} aria-hidden />
      </View>
      <Text className="mt-2 text-caption text-text-muted">
        {listings.length === 1
          ? "1 listing on your board"
          : `${listings.length} listings on your board`}
      </Text>
    </Pressable>
  );
}

/** "Sam wants to join your team", or "Sam and 2 more want to join". */
function joinLine(names: string[]): string {
  if (names.length === 1) return `${names[0]} wants to join your team`;
  return `${names[0]} and ${names.length - 1} more want to join your team`;
}
