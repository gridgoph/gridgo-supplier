import { moneyOwnerKey, useSession } from "@/store/session";
import { useEarnings } from "@/store/money";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { Pressable } from "@/components/Pressable";
import { ChevronDown, ChevronRight } from "lucide-react-native";
import { router, useFocusEffect } from "expo-router";

import { EmptyState } from "@/components/EmptyState";
import { LATE_PRODUCTION_HREF } from "@/components/LatenessPanel";
import { MilestoneList } from "@/components/MilestoneList";
import { SettlementPayoutList } from "@/components/SettlementPayoutList";
import { PayoutReceipt } from "@/components/PayoutReceipt";
import { SkeletonBlock } from "@/components/Skeleton";
import { StatusChip } from "@/components/StatusChip";
import { SegmentedControl } from "@/components/controls/SegmentedControl";
import * as api from "@/lib/api";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import { addSplits } from "@/lib/milestones";
import {
  matchesPayoutFilter,
  payoutRows,
  PAYOUT_FILTERS,
  sortPayoutRows,
  statementLines,
  statementMonths,
  unreleasedMinor,
  type PayoutFilter,
} from "@/lib/payout";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { useThemeColors } from "@/hooks/useTheme";

/**
 * What the shop has earned, and where each part of it is stuck.
 *
 * Every figure is the shop's own money. GRIDGO's charge on top and the delivery
 * fee are not the shop's to see or to count, and the client's total says
 * nothing about what this shop is paid.
 *
 * There is no filter for "pending proof" versus "awaiting release" because
 * those are properties of a *part* of a job, not of a job — one job routinely
 * has one part released, one with GRIDGO and one still owing evidence. The
 * separation lives inside each row, which is where it is true.
 */
/**
 * How much of the ledger this screen carries.
 *
 * A statement is for checking what arrived, not for auditing a year. Past these
 * the phone is scrolling records a shop would open a job to read anyway.
 */
const NO_JOBS: api.Order[] = [];
const MONTHS_SHOWN = 6;
const LINES_SHOWN = 20;

/** The day the money landed, in Davao time. The shop banks on that calendar. */
function formatReleasedOn(releasedAt: string): string {
  const parsed = Date.parse(releasedAt);
  if (Number.isNaN(parsed)) return "date not recorded";
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(parsed));
}

export default function PayoutScreen() {
  return <PayoutView />;
}

/**
 * The statement itself, shared by this pushed screen and the Money tab
 * (gridgo-supplier#269), which draws its own masthead above it.
 */
export function PayoutView({
  masthead,
  header,
  refreshMoney,
  moneyFailed,
}: {
  masthead?: ReactNode;
  header?: ReactNode;
  refreshMoney?: () => Promise<void>;
  moneyFailed?: boolean;
}) {
  const colors = useThemeColors();
  const owner = useSession(moneyOwnerKey);
  const { jobs: cached, error, load } = useEarnings();
  const jobs = owner && cached ? cached : NO_JOBS;
  const loaded = cached !== null;
  const [filter, setFilter] = useState<PayoutFilter>("unsettled");
  const [explained, setExplained] = useState(false);
  const reload = useCallback(async () => {
    if (owner) await load().catch(() => undefined);
  }, [owner, load]);

  useLiveRefresh(["payouts", "jobs", "orders", "claims"], reload);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const allRows = useMemo(() => sortPayoutRows(payoutRows(jobs)), [jobs]);
  const rows = useMemo(
    () => allRows.filter((row) => matchesPayoutFilter(row, filter)),
    [allRows, filter],
  );
  const { refreshing, onRefresh } = usePullToRefresh(() => Promise.all([reload(), refreshMoney?.()]));

  const total = useMemo(() => addSplits(allRows.map((row) => row.split)), [allRows]);
  const lines = useMemo(() => statementLines(jobs), [jobs]);
  const months = useMemo(() => statementMonths(lines), [lines]);
  const outstanding = unreleasedMinor(total);
  const firstLoad = !error && !loaded;
  if (!owner) return null;

  return (
    <View className="gg-screen">
      <ScrollView
        className="flex-1"
        contentContainerClassName={header ? "gg-page pb-16" : "gg-page pb-16 pt-4"}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.textMuted}
          />
        }
      >
        {masthead}
        {moneyFailed || (error && loaded) ? (
          <Text className="mb-4 text-body text-text-secondary" accessibilityLiveRegion="polite">
            Couldn’t refresh Money. Figures may be out of date. Pull down to retry.
          </Text>
        ) : null}
        {header}
        <View className="gap-2">
          <Text className="text-overline text-text-muted">STILL TO REACH YOU</Text>
          {loaded ? (
            <Text testID="payout-outstanding" selectable className="text-display text-text-primary">
              {api.formatPhp(outstanding)}
            </Text>
          ) : firstLoad ? (
            <SkeletonBlock className="h-9 w-2/5" />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: explained }}
            onPress={() => setExplained(!explained)}
            className="gg-touch flex-row items-center gap-2 self-start"
          >
            <Text className="text-body font-medium text-text-secondary">How payouts work</Text>
            {explained ? (
              <ChevronDown size={18} color={colors.textSecondary} aria-hidden />
            ) : (
              <ChevronRight size={18} color={colors.textSecondary} aria-hidden />
            )}
          </Pressable>
          {explained ? (
            <Text className="text-body text-text-secondary">
              What you earn adds up as your jobs move. For Regular jobs, each part can be paid
              once its evidence is in or the client’s window to report a problem has closed.
              GRIDGO sends what is ready from Express and Regular jobs to your payout QR in one
              transfer. Money shows when your next payout is.
            </Text>
          ) : null}
        </View>

        {outstanding > 0 ? (
          <View className="gg-card mt-4 gap-3">
            <SplitRow
              label="Waiting on your evidence"
              amountMinor={total.needsProofMinor}
              hint="Add a photo of the work to the stage that needs it."
            />
            <View className="gg-divider" />
            <SplitRow
              label="With GRIDGO"
              amountMinor={total.awaitingReleaseMinor}
              hint="GRIDGO checks what can go into your next payout."
            />
            {total.heldMinor > 0 ? (
              <>
                <View className="gg-divider" />
                <SplitRow
                  label="Held by a client report"
                  amountMinor={total.heldMinor}
                  hint="Operations settles the report before this moves."
                  tone="error"
                />
              </>
            ) : null}
            {total.pausedMinor > 0 ? (
              <>
                <View className="gg-divider" />
                <SplitRow
                  label="Paused for a refund review"
                  amountMinor={total.pausedMinor}
                  hint="Operations agrees with you what you keep. Money already released stays yours."
                />
              </>
            ) : null}
            {total.laterMinor > 0 ? (
              <>
                <View className="gg-divider" />
                {/*
                  Parts the job has not reached, and the rider's delivered
                  share. Counted separately because nothing here is work the
                  shop can do today — folding it into the row above turned a
                  real prompt into a number that never went down.
                */}
                <SplitRow
                  label="Later in the job"
                  amountMinor={total.laterMinor}
                  hint="Not reached yet, or waiting on the rider. Nothing for you to file."
                />
              </>
            ) : null}
          </View>
        ) : null}

        {/*
          Said beside the figures, never subtracted from them again: every
          amount above is already net. It opens the record that explains it.
        */}
        {total.lateDeductionMinor > 0 ? (
          <Pressable
            onPress={() => router.push(LATE_PRODUCTION_HREF)}
            accessibilityRole="button"
            accessibilityLabel="Late production deductions"
            accessibilityHint="Opens your late jobs and how each deduction was worked out"
            className="gg-touch gg-card mt-4 flex-row items-center gap-3"
            style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
          >
            <View className="min-w-0 flex-1 gap-0.5">
              <View className="flex-row items-baseline justify-between gap-3">
                <Text className="min-w-0 flex-1 text-body text-text-secondary">
                  Taken off for late production
                </Text>
                <Text className="text-body-lg font-medium text-text-primary">
                  −{api.formatPhp(total.lateDeductionMinor)}
                </Text>
              </View>
              <Text className="text-caption text-text-muted">
                Already out of the figures here. Never more than what was still owed on each job.
              </Text>
            </View>
            <ChevronRight size={20} color={colors.textMuted} aria-hidden />
          </Pressable>
        ) : null}

        {months.length ? (
          <View className="mt-8 gap-3">
            <Text className="text-overline text-text-muted">WHAT GRIDGO SENT YOU</Text>
            {/*
              By month, in Davao time, because the only use of this figure is
              handing it to whoever keeps the books — and a rolling window means
              something different every day it is opened.
            */}
            <View className="gg-card gap-3">
              {months.slice(0, MONTHS_SHOWN).map((month, index) => (
                <View key={month.key}>
                  {index > 0 ? <View className="gg-divider mb-3" /> : null}
                  <View className="flex-row items-baseline justify-between gap-3">
                    <View className="min-w-0 flex-1">
                      <Text className="text-body text-text-primary">{month.label}</Text>
                      <Text className="text-caption text-text-muted">
                        {month.releaseCount === 1
                          ? "1 release"
                          : `${month.releaseCount} releases`}
                      </Text>
                    </View>
                    <Text className="text-body font-medium text-text-primary">
                      {api.formatPhp(month.totalMinor)}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {lines.length ? (
          <View className="mt-8 gap-3">
            <Text className="text-overline text-text-muted">EVERY RELEASE</Text>
            <View className="gg-card gap-3">
              {lines.slice(0, LINES_SHOWN).map((line, index) => (
                <View key={line.key}>
                  {index > 0 ? <View className="gg-divider mb-3" /> : null}
                  <View className="flex-row items-baseline justify-between gap-3">
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text className="text-body text-text-primary" numberOfLines={1}>
                        {line.title}
                      </Text>
                      <Text className="text-caption text-text-muted">
                        {line.label} · {formatReleasedOn(line.releasedAt)}
                        {line.reference && !line.receiptFileId
                          ? ` · ref ${line.reference}`
                          : ""}
                      </Text>
                    </View>
                    <Text className="text-body font-medium text-text-primary">
                      {api.formatPhp(line.amountMinor)}
                    </Text>
                  </View>
                  {/*
                    The wallet's own confirmation, when Operations kept it.
                    This is what a shop holds up against its GCash history
                    when a figure does not match.
                  */}
                  {line.receiptFileId ? (
                    <View className="mt-2">
                      <PayoutReceipt
                        fileId={line.receiptFileId}
                        reference={line.reference}
                        label={`${line.label} on ${line.title}`}
                      />
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
            {lines.length > LINES_SHOWN ? (
              <Text className="text-caption text-text-muted">
                The {LINES_SHOWN} most recent. Older releases stay on their own job.
              </Text>
            ) : null}
          </View>
        ) : null}

        <View className="mt-8">
          <Text className="text-overline text-text-muted mb-3">BY JOB</Text>
          <SegmentedControl
            options={PAYOUT_FILTERS}
            value={filter}
            onChange={setFilter}
            accessibilityLabel="Earnings filter"
          />
        </View>

        {firstLoad ? (
          <View className="mt-6 gap-3" accessible accessibilityLabel="Loading your earnings">
            {[0, 1].map((key) => (
              <View key={key} className="gg-card gap-3">
                <SkeletonBlock className="h-5 w-1/2" />
                <SkeletonBlock className="h-3 w-2/3" />
                <View className="gg-divider" />
                {[0, 1, 2].map((stage) => (
                  <View key={stage} className="flex-row items-center justify-between">
                    <SkeletonBlock className="h-4 w-1/2" />
                    <SkeletonBlock className="h-4 w-16" />
                  </View>
                ))}
              </View>
            ))}
          </View>
        ) : null}

        {error && !loaded ? (
          <View className="mt-6">
            <EmptyState
              title="Your earnings are not reachable"
              body={humanizeApiError(error, offlineMessage("load your earnings"))}
              actionLabel="Try again"
              onAction={() => void Promise.all([reload(), refreshMoney?.()])}
            />
          </View>
        ) : null}

        {loaded && !rows.length ? (
          <View className="mt-6">
            <EmptyState
              title={allRows.length ? "Nothing in this view" : "No earnings yet"}
              body={
                allRows.length
                  ? "Switch to All to see every job you have been paid for."
                  : "When a client orders from your board and you accept the job, your earnings appear here as the job moves along."
              }
              actionLabel={allRows.length ? "Show all" : "Open jobs"}
              onAction={() =>
                allRows.length ? setFilter("all") : router.navigate("/(tabs)/jobs")
              }
            />
          </View>
        ) : null}

        <View className="mt-6 gap-3">
          {rows.map((row) => (
            <Pressable
              key={row.orderId}
              onPress={() =>
                router.push({ pathname: "/job/[id]", params: { id: row.orderId } })
              }
              accessibilityRole="button"
              accessibilityLabel={`Open ${row.title}`}
              className="gg-touch gg-card gap-4"
              style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
            >
              <View className="flex-row items-start justify-between gap-3">
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="text-body font-medium text-text-primary">{row.title}</Text>
                  <Text className="text-caption text-text-muted">
                    {row.split.supersededMinor > 0
                      ? `${api.formatPhp(row.split.releasedMinor)} released of ${api.formatPhp(row.split.totalMinor)} agreed in settlement`
                      : `${api.formatPhp(row.split.releasedMinor)} of ${api.formatPhp(row.split.totalMinor)} released`}
                  </Text>
                  {row.split.lateDeductionMinor > 0 ? (
                    <Text className="text-caption text-text-secondary">
                      {api.formatPhp(row.split.lateDeductionMinor)} off for late production
                    </Text>
                  ) : null}
                </View>
                {row.holdReason === "refund" ? (
                  <StatusChip tone="warning" label="Paused" icon="clock" />
                ) : row.held ? (
                  <StatusChip tone="error" label="Held" icon="triangle-alert" />
                ) : (
                  <ChevronRight
                    size={20}
                    color={colors.textMuted}
                    aria-hidden
                  />
                )}
              </View>

              <View className="gg-divider" />
              <MilestoneList milestones={row.milestones} />
              <SettlementPayoutList payouts={row.settlementPayouts} />
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function SplitRow({
  label,
  amountMinor,
  hint,
  tone = "neutral",
}: {
  label: string;
  amountMinor: number;
  hint: string;
  tone?: "neutral" | "error";
}) {
  return (
    <View className="gap-0.5">
      <View className="flex-row items-baseline justify-between gap-3">
        <Text
          className={
            tone === "error"
              ? "min-w-0 flex-1 text-body font-medium text-error"
              : "min-w-0 flex-1 text-body text-text-secondary"
          }
        >
          {label}
        </Text>
        <Text className="text-body-lg font-medium text-text-primary">
          {api.formatPhp(amountMinor)}
        </Text>
      </View>
      <Text className="text-caption text-text-muted">{hint}</Text>
    </View>
  );
}
