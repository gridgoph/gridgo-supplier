import { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from "expo-router";

import { AcceptWindowPanel } from "@/components/AcceptWindowPanel";
import { ChangeRequestPanel } from "@/components/ChangeRequestPanel";
import { ClientChatRow } from "@/components/ClientChatRow";
import { CounterCheckPanel } from "@/components/CounterCheckPanel";
import { DangerButton } from "@/components/DangerButton";
import { DeadlineRequestPanel } from "@/components/DeadlineRequestPanel";
import { DispatchClosedNotice } from "@/components/DispatchClosedNotice";
import { EmptyState } from "@/components/EmptyState";
import { ExpressChip } from "@/components/ExpressChip";
import { FileReplacementPanel } from "@/components/express/FileReplacementPanel";
import { ExpressOffer } from "@/components/express/ExpressOffer";
import { OnTheWayCard } from "@/components/express/OnTheWayCard";
import { VoucherCashBlockedNotice } from "@/components/express/VoucherCashBlockedNotice";
import { voucherCashBlocked } from "@/lib/voucherCashBlocked";
import { ExpressPrintList } from "@/components/ExpressPrintList";
import { GroupOrderChip } from "@/components/GroupOrderChip";
import { SchedulingNotice } from "@/components/SchedulingNotice";
import { ForcedStepNotice } from "@/components/ForcedStepNotice";
import { JobActionBar } from "@/components/JobActionBar";
import { JobBrief } from "@/components/JobBrief";
import { JourneyTrack } from "@/components/JourneyTrack";
import { LatenessPanel } from "@/components/LatenessPanel";
import { PackagingChecklist } from "@/components/PackagingChecklist";
import { MissedCallNotice } from "@/components/MissedCallNotice";
import { PickupCallRow } from "@/components/PickupCallRow";
import { PickupChatRow } from "@/components/PickupChatRow";
import { PrimaryButton } from "@/components/PrimaryButton";
import { PushEnableCard } from "@/components/PushEnableCard";
import { RefundNoticePanel } from "@/components/RefundNoticePanel";
import { RiderApproachPanel } from "@/components/RiderApproachPanel";
import { RiderPackingPanel } from "@/components/RiderPackingPanel";
import { SampleDecisionPanel } from "@/components/SampleDecisionPanel";
import { SampleTagChip } from "@/components/SampleTagChip";
import { SkeletonBlock } from "@/components/Skeleton";
import { TrackerSteps } from "@/components/TrackerSteps";
import { SecondaryButton } from "@/components/SecondaryButton";
import { ShopReleasePanel } from "@/components/ShopReleasePanel";
import { SpecialInstructionsPanel } from "@/components/SpecialInstructionsPanel";
import { StatusChip } from "@/components/StatusChip";
import { OrderReference } from "@/components/OrderReference";
import { counterWorkLine, fulfilmentLine, paymentLine, paymentLineBeside } from "@/lib/todo";
import { heldPaymentView } from "@/lib/payment";
import { canReportProgress, trackerOf } from "@/lib/tracker";
import { acceptWindow } from "@/lib/acceptWindow";
import { formatDueFull, shopDueAt } from "@/lib/dates";
import { waitsForDispatch } from "@/lib/dispatchHours";
import { EXPRESS_JOB_NOTE, isExpressOrder } from "@/lib/express";
import { clientOnTheWay, expressView, fileReplacement, pinHandover } from "@/lib/expressOrder";
import { SAMPLE_JOB_NOTE, sampleTagOf, showsSampleDecision } from "@/lib/sampleFirst";
import { defaultBriefSection, hasHandoff, workspaceBriefSections } from "@/lib/jobBrief";
import {
  actionsForJob,
  presentJobStatus,
  routeForAction,
  waitingOnJob,
  type SupplierAction,
} from "@/lib/jobState";
import { keptAfterSettlement, payoutPlanOf } from "@/lib/milestones";
import {
  canRequestChange,
  changeMoneyContext,
  changeRequestsOf,
  changeWindowOpen,
  currentChangeRequest,
  instructionsReadAt,
  itemInstructions,
} from "@/lib/orderChanges";
import { correctableColourLines, readColourQuote } from "@/lib/colourPricing";
import { expressReadyNow, packagingCheck } from "@/lib/packagingReadiness";
import { lapseForOrder, lapseNotice } from "@/lib/productionLapse";
import { refundNotice, refundStanding } from "@/lib/refund";
import { canRequestNewDeadline, rescheduleNotice } from "@/lib/reschedule";
import { canCancelJob, shopRelease } from "@/lib/shopRecovery";
import { counterCheck, countTargets } from "@/lib/pickupCheck";
import {
  finishedStage,
  forcedSteps,
  handoverFlowOf,
  isForcedByGridgo,
  riderPacking,
  shopFinish,
} from "@/lib/shopHandover";
import { pickupChatHref, pickupChatOf } from "@/lib/pickupChat";
import { clientChatHref, clientChatOf, showsClientChat } from "@/lib/clientChat";
import { callsSupported } from "@/lib/callRuntime";
import { callHref, latestMissedCall, pickupCallAvailability } from "@/lib/orderCall";
import { deadlineUrgency } from "@/lib/urgency";
import { jobFinish } from "@/lib/jobFinish";
import { stillDue } from "@/lib/jobBoard";
import { useViewing } from "@/store/toasts";
import { useDispatchHours } from "@/hooks/useDispatchHours";
import { useJob } from "@/hooks/useJob";
import { useReplacementResult } from "@/hooks/useReplacementResult";
import { ReplacementResultScreen } from "@/components/express/ReplacementResultScreen";
import { useLastExpressJob } from "@/hooks/useLastExpressJob";
import { useOrderCalls } from "@/hooks/useOrderCalls";
import { useProductionLapses } from "@/hooks/useProductionLapses";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { useThemeColors } from "@/hooks/useTheme";
import { isShopStaff, useSession } from "@/store/session";

/**
 * The job workspace: what was agreed, where the job stands, what happened, and
 * the one step the shop can take next. Every step opens its own screen.
 */
export default function JobWorkspaceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const colors = useThemeColors();
  const { job: live, revoked, loading, error, reload } = useJob(id);
  // An Express order that ran out of time goes to the next shop; it still reads "Time's up" here.
  const job = useLastExpressJob(live);
  const replacementResult = useReplacementResult(id, live, revoked);
  // Staff work the order; its money, record, calls and Operations chat are the Owner's.
  const staff = useSession((s) => isShopStaff(s.user));
  const lapses = useProductionLapses(!staff);
  // Riders cannot see a ready job while GRIDGO's dispatch is closed.
  const dispatch = useDispatchHours(Boolean(job && waitsForDispatch(job)));
  const refreshDispatch = dispatch.refresh;
  // Calling is open only while the rider is on the way; read the shop's calls only then.
  const callWindowOpen = pickupCallAvailability(job).kind === "open";
  const calls = useOrderCalls(id, callWindowOpen && !staff);
  const [proofReloadVersion, setProofReloadVersion] = useState(0);
  // Bumped when the hour to answer runs out on screen, so the steps go with it.
  const [, setExpiredAt] = useState(0);
  const onAnswerExpired = useCallback(() => setExpiredAt(Date.now()), []);
  const reloadLapses = lapses.reload;
  const { refreshing, onRefresh } = usePullToRefresh(useCallback(async () => {
    await Promise.all([reload(), reloadLapses(), refreshDispatch()]);
    setProofReloadVersion((version) => version + 1);
  }, [reload, reloadLapses, refreshDispatch]));

  // Coming back from a flow screen must show the state the flow produced.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  /*
    Declare which job is on screen, so a live alert about this one does not
    interrupt with news the shop is already reading. Alerts about other jobs
    still toast.
  */
  useFocusEffect(
    useCallback(() => {
      useViewing.getState().setOrder(id ?? null);
      return () => useViewing.getState().setOrder(null);
    }, [id]),
  );

  useEffect(() => {
    if (job) navigation.setOptions({ title: job.title });
  }, [job, navigation]);

  if (replacementResult) return <ReplacementResultScreen {...replacementResult} />;

  if (loading && !job) {
    return (
      <View
        className="gg-screen gg-page pt-4"
        accessibilityRole="progressbar"
        accessibilityLabel="Opening this job"
      >
        <View className="gap-3">
          <SkeletonBlock className="h-6 w-32 rounded-pill" />
          <SkeletonBlock className="h-8 w-3/4" />
          <SkeletonBlock className="h-5 w-1/2" />
        </View>
        <View className="mt-8 gap-2">
          <SkeletonBlock className="h-3 w-28" />
          <SkeletonBlock className="h-1 w-full rounded-pill" />
        </View>
        <View className="mt-8 gap-4">
          <SkeletonBlock className="h-40 w-full rounded-card" />
          <SkeletonBlock className="h-24 w-full rounded-card" />
        </View>
      </View>
    );
  }

  if (!job || (error && live)) {
    return (
      <View className="gg-screen gg-page justify-center">
        <EmptyState
          title="This job is not reachable"
          body={error || "It is no longer on your floor. GRIDGO may have rematched it."}
          actionLabel="Try again"
          onAction={() => void reload()}
          secondaryLabel="Back to jobs"
          onSecondary={() => router.navigate("/(tabs)/jobs")}
        />
      </View>
    );
  }


  const status = presentJobStatus(job);
  const paymentDetail = heldPaymentView(job)?.detail;
  // An Express document order: its offer and print list lead the screen.
  const express = expressView(job);
  const sampleTag = sampleTagOf(job);
  // The shop's own date only; a job without one is undated here, never dated by the client.
  const dueAt = shopDueAt(job);
  // Proof of Fulfilment releases the Owner's money; Staff are not asked for it.
  const actions = actionsForJob(job).filter((a) => !(staff && a.kind === "add_proof"));
  const primary = actions.find((a) => a.primary) ?? null;
  const secondary = actions.filter((a) => !a.primary);
  // A job the shop let go keeps its state while the client chooses; it is not the shop's any more.
  const release = shopRelease(job);
  // A voucher order that cannot be paid in cash: GRIDGO closes it, so nothing is due, asked or cancelled here.
  const cashBlocked = voucherCashBlocked(job);
  const deadlineRequest = job.rescheduleRequest ?? null;
  const requestStopped = deadlineRequest ? rescheduleNotice(deadlineRequest).stopped : false;
  // Delivered, collected or cancelled: say when, never what it was due by.
  const finish = jobFinish(job);
  // A job finished, stopped or closed by a refund, let go, or paused by a declined deadline is not due anywhere.
  const urgency = deadlineUrgency(
    stillDue(job) && refundStanding(job) === "none" && !release && !requestStopped && !cashBlocked ? dueAt : null,
  );
  const waiting = waitingOnJob(job, payoutPlanOf(job));
  // The newer handover: GRIDGO's review of the finished photos, and the counter once a rider is there.
  const flow = handoverFlowOf(job);
  const finished = finishedStage(job);
  const reviewPaused = Boolean(shopFinish(job)?.pending);
  // A refund stops the job and speaks over whose move it is.
  const refund = refundNotice(job, keptAfterSettlement(job));
  const handoff = hasHandoff(job) && refundStanding(job) === "none" && !release && !requestStopped;
  const hasSteps = Boolean(primary) || secondary.length > 0 || handoff;
  // A counter check that stopped the pickup, or is waiting to be repeated.
  const check = job.state === "rider_assigned" ? counterCheck(job) : null;
  // A refund outranks it: the pickup is not happening while the job is stopped.
  const counterIssue = check && check.stage !== "passed" && refundStanding(job) === "none" ? check : null;
  // GRIDGO's late-production record for this job, if it has one.
  const lapse = lapseForOrder(lapses.lapses, job.id);
  // A held job's late card yields its next step to the hold; a job the shop let go has no late card here.
  const lateness = lapse && !release ? lapseNotice(lapse, job, undefined, requestStopped || refundStanding(job) !== "none") : null;

  /*
    The rider collecting this job: where they are on the way, and the
    conversation with them. The map is drawn only while they are travelling to
    the shop — GRIDGO stops sharing the position at pick-up, and so does this.
    The conversation outlives the Pickup row by a day after delivery, so once
    that row is gone its entry moves down beside the other ways out.
  */
  const pickupChat = pickupChatOf(job);
  const riderOnTheWay = job.state === "rider_assigned" && !counterIssue && !release && refundStanding(job) === "none";
  const counter = riderOnTheWay ? riderPacking(job) : null;
  const chatRow = pickupChat ? (
    <PickupChatRow chat={pickupChat} onPress={() => router.push(pickupChatHref(job.id))} />
  ) : null;
  /*
    A call with the rider, beside the messages, from the moment they accept
    the pickup until they collect it (`lib/orderCall.ts`). A stopped or
    released job has nobody coming, so nothing is offered.
  */
  const callable = callWindowOpen && !release && refundStanding(job) === "none" && !staff;
  const callRider = () =>
    router.push(callHref({ orderId: job.id, mode: "start", name: pickupChat?.riderFirstName ?? null }));
  const callRow = callable ? (
    <PickupCallRow riderFirstName={pickupChat?.riderFirstName ?? null} supported={callsSupported()} onPress={callRider} />
  ) : null;
  const missedCall = callable ? latestMissedCall(calls) : null;
  const handoffExtra =
    riderOnTheWay || chatRow ? (
      <>
        {riderOnTheWay ? (
          <RiderApproachPanel
            orderId={job.id}
            arrived={Boolean(job.riderArrivedAtShopAt)}
            shopPin={job.pickup ?? null}
            riderFirstName={pickupChat?.riderFirstName ?? null}
            onPickedUp={() => void reload()}
          />
        ) : null}
        {chatRow ? (
          <View className={riderOnTheWay ? "border-t border-outline-subtle pt-1" : undefined}>{chatRow}</View>
        ) : null}
        {callRow ? <View className="border-t border-outline-subtle pt-1">{callRow}</View> : null}
      </>
    ) : null;

  const tracker = trackerOf(job);
  const comingHandover = clientOnTheWay(job) ? pinHandover(job) : null;

  // The conversation with the client, from acceptance until the issue window closes, then kept to read.
  const clientChat = clientChatOf(job);

  // What GRIDGO still needs before packaging, shown before the button is pressed.
  const packaging = packagingCheck(job);
  // A replacement under review or on hold leaves the job readable, but GRIDGO refuses changes to it.
  const replacementHeld = Boolean(fileReplacement(job)?.stopsWork);
  const canAskForTime = !replacementHeld && !cashBlocked && canRequestNewDeadline(job);
  const canCancel = !replacementHeld && !cashBlocked && canCancelJob(job);
  /*
    The client's special instructions, in front of the work from the offer
    until the job is ready; after that they live under each item in the
    docket. A job that is stopped or let go has no work to put them in front of.
  */
  const notes = itemInstructions(job);
  const stopped = Boolean(release) || refundStanding(job) !== "none";
  const showNotes = notes.some((note) => note.text) && changeWindowOpen(job) && !stopped;
  const canChange = !replacementHeld && !cashBlocked && canRequestChange(job);
  const change = release ? null : currentChangeRequest(job);
  const earlierChanges = change ? changeRequestsOf(job).filter((row) => row.id !== change.id) : [];
  const requestChange = () => router.push({ pathname: "/job/[id]/change", params: { id: job.id } });
  // A colour correction is a change request, so it opens exactly when one may be asked.
  const colourLines = canChange ? correctableColourLines(job) : [];
  const correctColour = () => router.push({ pathname: "/job/[id]/colour", params: { id: job.id } });

  function messageOperations() {
    router.push({ pathname: "/report", params: { orderId: job!.id, title: job!.title } });
  }

  function openStep(action: SupplierAction) {
    // Express is marked ready where its card does it: one tap, no photo step.
    if (express && action.kind === "ready_for_pickup") {
      router.push({ pathname: "/job/[id]/print", params: { id: job!.id } });
      return;
    }
    router.push({
      pathname: routeForAction(action.kind),
      params: {
        id: job!.id,
        action: action.kind,
        ...(action.milestoneCode ? { milestone: action.milestoneCode } : {}),
      },
    });
  }

  return (
    <View className="gg-screen">
      <ScrollView
        className="flex-1"
        contentContainerClassName="gg-page pb-8 pt-4"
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
          This header does not animate, deliberately. It used to enter from
          below on a state change — the only content in the app that arrived
          from the bottom, and keyed so that merely opening a job ran it too.
          The chip and the journey track already say the state in words, so the
          motion carried nothing the screen does not state. Do not put it back.
        */}
        <View className="gap-3">
          <View className="flex-row">
            <StatusChip tone={status.tone} label={status.label} icon={status.icon} />
          </View>
          <Text className="text-h1 text-text-primary">{job.title}</Text>
          <View className="flex-row">
            <OrderReference id={job.id} />
          </View>
          {paymentLine(job) ? (
            <Text className="text-body text-text-secondary" testID="job-paid-line">
              {[fulfilmentLine(job), paymentLineBeside(job, status.label)].filter(Boolean).join(" · ")}
            </Text>
          ) : null}
          {paymentDetail ? <Text className="text-body text-text-secondary">{paymentDetail}</Text> : null}
          {express ? (
            <View className="flex-row flex-wrap gap-2">
              <ExpressChip />
              {express.group ? <GroupOrderChip group={express.group} /> : null}
            </View>
          ) : isExpressOrder(job) ? (
            <View className="gap-1.5">
              <View className="flex-row">
                <ExpressChip />
              </View>
              <Text className="text-body text-text-secondary">{EXPRESS_JOB_NOTE}</Text>
            </View>
          ) : null}
          {sampleTag ? (
            <View className="gap-1.5">
              <View className="flex-row">
                <SampleTagChip tag={sampleTag} />
              </View>
              <Text className="text-body text-text-secondary">{SAMPLE_JOB_NOTE[sampleTag]}</Text>
            </View>
          ) : null}
          <FileReplacementPanel job={job} reload={reload} />
          <SchedulingNotice order={job} />
          {finish ? (
            <Text className="text-body-lg text-text-secondary" testID="job-finished-at">
              {finish.label}
            </Text>
          ) : dueAt ? (
            <Text className="text-body-lg text-text-secondary">
              Ready by {formatDueFull(dueAt)}
            </Text>
          ) : null}
          {reviewPaused ? (
            <Text className="text-body text-text-muted">Production time paused while GRIDGO reviews</Text>
          ) : urgency.level !== "undated" ? (
            <Text
              className={
                urgency.level === "overdue"
                  ? "text-body font-medium text-error"
                  : urgency.level === "urgent"
                    ? "text-body font-medium text-warning"
                    : "text-body text-text-muted"
              }
            >
              {urgency.label}
            </Text>
          ) : null}
        </View>

        {/*
          A new job's clock, above everything else on it: the one thing here
          that costs the shop if it is missed.
        */}
        {express && job.state === "supplier_assigned" ? (
          <View className="mt-6">
            <ExpressOffer order={job} view={express} hideEarnings={staff} onExpire={onAnswerExpired} />
          </View>
        ) : acceptWindow(job).kind !== "none" ? (
          <View className="mt-6">
            <AcceptWindowPanel order={job} onExpire={onAnswerExpired} />
          </View>
        ) : null}

        {/* The rider tried to reach the shop: said before anything else on the job. */}
        {missedCall ? (
          <View className="mt-6">
            <MissedCallNotice missed={missedCall} arrived={Boolean(job.riderArrivedAtShopAt)} onCallBack={callRider} />
          </View>
        ) : null}

        {/* A blocked job is not on its way to pickup: no step count, no "Pickup & packing". */}
        {cashBlocked ? null : (
          <View className="mt-6">
            <JourneyTrack state={job.state} flow={flow} />
          </View>
        )}

        {/* A voucher order that cannot be paid in cash: GRIDGO's message, nothing to hand over. */}
        {cashBlocked ? (
          <View className="mt-6">
            <VoucherCashBlockedNotice blocked={cashBlocked} />
          </View>
        ) : null}

        {/* The client is walking over (report 83C6494A): who, how far, and the cash to take. */}
        {comingHandover?.onTheWay ? (
          <View className="mt-6">
            <OnTheWayCard handover={comingHandover} work={counterWorkLine(job)} />
          </View>
        ) : null}

        {/* Who on the team took each step, and the press count on a long job. */}
        {tracker ? (
          <View className="mt-6">
            <TrackerSteps
              tracker={tracker}
              delivery={job.fulfillmentMode === "delivery"}
              held={Boolean(cashBlocked)}
              onUpdateProgress={
                canReportProgress(job)
                  ? () => router.push({ pathname: "/job/[id]/progress", params: { id: job.id } })
                  : undefined
              }
            />
          </View>
        ) : null}

        {/*
          Whose move it is, said before the detail. A screen that only says
          "nothing to do" leaves a supplier guessing; this one names the
          person or the clock the job is waiting on, in two lines, where the
          eye lands after the track. A stopped pickup outranks it: that is the
          one thing on this job the shop has to fix.
        */}
        {counterIssue ? (
          <View className="mt-6">
            <CounterCheckPanel check={counterIssue} onMessageOperations={staff ? undefined : messageOperations} />
          </View>
        ) : refund ? (
          <View className="mt-6">
            <RefundNoticePanel notice={refund} />
          </View>
        ) : release ? (
          <View className="mt-6">
            <ShopReleasePanel release={release} />
          </View>
        ) : deadlineRequest && requestStopped ? (
          <View className="mt-6">
            <DeadlineRequestPanel request={deadlineRequest} />
          </View>
        ) : packaging && (!packaging.allowed || (flow === "rider_packs" && !expressReadyNow(job))) ? (
          <View className="mt-6">
            <PackagingChecklist
              check={packaging}
              stage={finished}
              onMessageOperations={staff ? undefined : messageOperations}
            />
          </View>
        ) : counter ? (
          <View className="mt-6">
            <RiderPackingPanel
              counter={counter}
              title={waiting.title}
              body={waiting.body}
              targets={countTargets(job)}
            />
          </View>
        ) : dispatch.closedLine ? (
          <View className="mt-6">
            <DispatchClosedNotice line={dispatch.closedLine} />
          </View>
        ) : cashBlocked ? null : !primary ? (
          <View className="gg-panel mt-6 gap-1">
            <Text className="text-body font-medium text-text-primary">{waiting.title}</Text>
            <Text className="text-body text-text-secondary">{waiting.body}</Text>
          </View>
        ) : null}

        {express && job.state !== "supplier_assigned" && ["accepted", "printing", "ready"].includes(express.status) ? (
          <View className="mt-6">
            <ExpressPrintList view={express} />
          </View>
        ) : null}

        {showNotes && !express ? (
          <View className="mt-6">
            <SpecialInstructionsPanel
              notes={notes}
              readAt={instructionsReadAt(job)}
              offer={job.state === "supplier_assigned"}
              onRequestChange={canChange && !staff ? requestChange : undefined}
            />
          </View>
        ) : null}

        {/*
          Sample First: on a batch, the approved sample is the standard the
          work is held to; on a sample, what the client decided and why.
        */}
        {showsSampleDecision(job) ? (
          <View className="mt-6">
            <SampleDecisionPanel
              job={job}
              onOpenJob={(orderId) => router.push({ pathname: "/job/[id]", params: { id: orderId } })}
            />
          </View>
        ) : null}

        {/* The job's change request, and where the client's answer stands. */}
        {change ? (
          <View className="mt-6">
            <ChangeRequestPanel
              request={change}
              finished={Boolean(finish)}
              earlier={earlierChanges}
              originalColour={readColourQuote(
                job.productionItems?.find((item) => item.id === change.lineItemId)?.colourPricing,
              )}
              money={changeMoneyContext(job)}
            />
          </View>
        ) : null}

        {/* A step GRIDGO forced past a missing check, with its reason. */}
        {isForcedByGridgo(job) ? (
          <View className="mt-6">
            <ForcedStepNotice steps={forcedSteps(job)} />
          </View>
        ) : null}

        {/*
          A late job, beside whose move it is rather than instead of it: the
          next step still belongs to the job, and the warning says what the
          lateness means for the shop's money and record.
        */}
        {lateness && lapse ? (
          <View className="mt-6">
            <LatenessPanel notice={lateness} closed={lapse.status === "closed"} />
          </View>
        ) : null}

        {/* The job's one deadline request, while the job carries on. */}
        {deadlineRequest && !requestStopped && !release ? (
          <View className="mt-6">
            <DeadlineRequestPanel request={deadlineRequest} />
          </View>
        ) : null}

        {/*
          The whole job as one docket. The specification, the files, the
          date, the money and the history each stated on their own closed row,
          with the row the next step is about already open. Stacked flat these
          put the shop's one action a fourth screen down; folded, the job reads
          in one, and the action never moves.
        */}
        <View className="mt-6 gap-3">
          <Text className="text-overline text-text-muted">THE JOB</Text>
          <JobBrief
            key={job.state}
            order={job}
            sections={workspaceBriefSections(job).filter((section) => !(staff && section === "earnings"))}
            defaultOpen={staff && defaultBriefSection(job) === "earnings" ? "make" : defaultBriefSection(job)}
            proofReloadVersion={proofReloadVersion}
            handoffExtra={handoffExtra}
            dispatchClosed={Boolean(dispatch.closedLine)}
            onAddProof={(code) =>
              router.push({ pathname: "/job/[id]/fulfilment", params: { id: job.id, milestone: code } })
            }
          />
        </View>

        {/*
          Questions about the work go to the client here, through GRIDGO, with
          names and contact details kept out. Under the docket, because what is
          asked is about what the docket says.
        */}
        {showsClientChat(clientChat) ? (
          <View className="gg-card mt-6 py-2">
            <ClientChatRow
              orderId={job.id}
              chat={clientChat}
              onPress={() => router.push(clientChatHref(job.id))}
            />
          </View>
        ) : null}

        {/*
          The moment the ask earns itself: a job with nothing for the shop to
          do, waiting on a client's payment or a rider at the door. "We will
          tell your phone" is the answer to the question the panel above has
          just raised. When there *is* an action the screen belongs to it, so
          nothing is offered.
        */}
        {!primary ? <PushEnableCard spacing="above" /> : null}

        {/* Delivered, the Pickup row is gone; the day the messages stay readable starts here. */}
        {chatRow && !hasHandoff(job) ? <View className="gg-card mt-6 py-2">{chatRow}</View> : null}

        {/*
          Last, and charcoal: the way out when the job itself is what is wrong.
          The report carries this job's reference, so Operations starts from it.
        */}
        {counterIssue || release || staff ? null : (
          <View className="mt-8 gap-3">
            {canAskForTime || canCancel || (canChange && !showNotes) || colourLines.length ? (
              <Text className="text-overline text-text-muted">RUNNING INTO TROUBLE?</Text>
            ) : null}
            {/* Beside the notes when they are on screen; here when the job has none. */}
            {canChange && !showNotes ? (
              <View className="gap-1">
                <SecondaryButton label="Request a change" onPress={requestChange} />
                <Text className="text-caption text-text-muted">
                  Ask the client to approve a different spec or an extra. Nothing changes until they do.
                </Text>
              </View>
            ) : null}
            {colourLines.length ? (
              <View className="gap-1">
                <SecondaryButton label="Correct the colour price" onPress={correctColour} />
                <Text className="text-caption text-text-muted">
                  A page clearly in another colour tier? Ask the client to approve the corrected price before you
                  print it.
                </Text>
              </View>
            ) : null}
            {canAskForTime ? (
              <View className="gap-1">
                <SecondaryButton
                  label="Request a new deadline"
                  onPress={() => router.push({ pathname: "/job/[id]/reschedule", params: { id: job.id } })}
                />
                <Text className="text-caption text-text-muted">
                  You can ask the client once on this job. Nothing changes until they agree.
                </Text>
              </View>
            ) : null}
            <SecondaryButton label="Report a problem with this job" onPress={messageOperations} />
            {canCancel ? (
              <DangerButton
                label="Cancel this job"
                onPress={() => router.push({ pathname: "/job/[id]/cancel", params: { id: job.id } })}
              />
            ) : null}
          </View>
        )}
      </ScrollView>

      {hasSteps ? (
        <JobActionBar consequence={primary?.consequence}>
          {primary ? <PrimaryButton label={primary.label} onPress={() => openStep(primary)} /> : null}
          {secondary.map((action) => (
            <SecondaryButton key={action.kind} label={action.label} onPress={() => openStep(action)} />
          ))}
          {handoff ? (
            <SecondaryButton
              label="Open pickup handoff"
              onPress={() => router.push({ pathname: "/job/[id]/handoff", params: { id: job.id } })}
            />
          ) : null}
        </JobActionBar>
      ) : null}
    </View>
  );
}
