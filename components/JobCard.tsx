import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { ExpressChip } from "@/components/ExpressChip";
import { GroupOrderChip } from "@/components/GroupOrderChip";
import { OrderReference } from "@/components/OrderReference";
import { SampleTagChip } from "@/components/SampleTagChip";
import { orderReferenceSpoken } from "@/lib/orderReference";
import { SchedulingNotice } from "@/components/SchedulingNotice";
import { StatusChip } from "@/components/StatusChip";
import { paymentLineBeside } from "@/lib/todo";
import { formatDeadlineFull, shopDueAt } from "@/lib/dates";
import { formatPhp, type Order } from "@/lib/api";
import { presentJobStatus } from "@/lib/jobState";
import { stillDue } from "@/lib/jobBoard";
import { deadlineUrgency } from "@/lib/urgency";
import { jobFinish } from "@/lib/jobFinish";
import { acceptWindow, acceptWindowLine } from "@/lib/acceptWindow";
import { isExpressOrder } from "@/lib/express";
import { SAMPLE_TAG_LABEL, sampleTagOf } from "@/lib/sampleFirst";
import { isTightBeforeAccepting, sameDayReadyLine, TIGHT_DEADLINE_LABEL } from "@/lib/scheduling";
import { orderSpecSummary } from "@/lib/productionSpecs";
import { useNow } from "@/hooks/useNow";
import { isShopStaff, useSession } from "@/store/session";
import { expressGroup } from "@/lib/expressOrder";

type Props = {
  job: Order;
  onPress?: () => void;
  /** Optional footer (actions live on the detail screen to protect the yellow budget). */
  footer?: ReactNode;
  /** Show the agreed spec under the title. */
  showSpec?: boolean;
  /**
   * Under "Needs you", the chip names what the shop has to do ("Photo
   * needed") instead of the job's state, which there can read "Completed"
   * (UX review S-05). Null or absent keeps the state chip.
   */
  needsTag?: string | null;
};

/**
 * One assigned job in a list.
 *
 * Three lines in a fixed order: what it is, when it is due, and what it takes to
 * make — with the status chip carrying icon, label and colour so the row reads
 * at a glance and in greyscale. The spec is a single dense line rather than four
 * labelled rows: a shop reads "500 × A5, 130gsm gloss" as one fact, and four
 * evenly spaced rows of the same size read as a form to fill in.
 *
 * Yellow never repeats across a list of cards — the CTA lives on the job
 * workspace.
 */
export function JobCard({ job, onPress, footer, showSpec = true, needsTag = null }: Props) {
  const status = needsTag
    ? ({ label: needsTag, tone: "warning", icon: "square-pen" } as const)
    : presentJobStatus(job);
  // Staff work the order; what the shop earns on it is the Owner's.
  const staff = useSession((s) => isShopStaff(s.user));
  // Keep the answer clock separate from the production date.
  const ticking = acceptWindow(job).kind !== "none";
  const now = useNow(ticking ? 30_000 : null);
  const window = acceptWindow(job, now);
  const answerLine = acceptWindowLine(window, now);
  const dueAt = shopDueAt(job);
  // Keep the recorded date, but finished or released work is no longer due.
  const urgency = deadlineUrgency(stillDue(job) ? dueAt : null, now);
  // Delivered, collected or cancelled work says when, never the date it was due by.
  const finish = jobFinish(job);
  const spec = orderSpecSummary(job);
  const express = isExpressOrder(job);
  const group = expressGroup(job);
  const sampleTag = sampleTagOf(job);
  const tight = isTightBeforeAccepting(job);
  const sameDay = sameDayReadyLine(job);
  const price = job.supplierPriceMinor != null
    ? formatPhp(job.supplierPriceMinor)
    : "Price not recorded yet";

  const content = (
    <View className="gg-card gap-3">
      {/* The chip sits beside the title while both fit and drops under it when they do not:
          at text 2.0 on 320, "Paid in full" squeezed "Standard flyer" into two fragments
          and an ellipsis (Astra, dev-finished-20261218). The title keeps at least half the row. */}
      <View className="flex-row flex-wrap items-start justify-between gap-x-3 gap-y-2" testID="job-card-head">
        <Text
          className="min-w-0 shrink grow basis-1/2 text-body-lg font-medium text-text-primary"
          numberOfLines={2}
        >
          {job.title}
        </Text>
        <StatusChip tone={status.tone} label={status.label} icon={status.icon} />
      </View>

      <View className="flex-row">
        <OrderReference id={job.id} />
      </View>

      <View className="gap-0.5">
        {answerLine ? (
          <Text
            className={
              window.kind === "expired" || (window.kind === "running" && window.closing)
                ? "text-body font-medium text-error"
                : "text-body font-medium text-warning"
            }
          >
            {answerLine}
          </Text>
        ) : null}
        {finish ? (
          <Text className="text-body text-text-secondary" testID="job-card-finished">
            {finish.label}
          </Text>
        ) : (
          <Text
            className={
              urgency.level === "overdue"
                ? "text-body font-medium text-error"
                : urgency.level === "urgent"
                  ? "text-body font-medium text-warning"
                  : "text-body text-text-secondary"
            }
          >
            {dueAt ? "Ready by " : ""}{formatDeadlineFull(dueAt)}
            {urgency.level === "undated" ? "" : ` · ${urgency.label}`}
          </Text>
        )}
        {paymentLineBeside(job, status.label) ? (
          <Text className="text-caption text-text-muted">{paymentLineBeside(job, status.label)}</Text>
        ) : null}
        {express || sampleTag ? (
          <View className="flex-row flex-wrap gap-2 py-1">
            {express ? <ExpressChip /> : null}
            {group ? <GroupOrderChip group={group} /> : null}
            {sampleTag ? <SampleTagChip tag={sampleTag} /> : null}
          </View>
        ) : null}
        {tight || sameDay ? (
          <View className="py-1">
            <SchedulingNotice order={job} compact />
          </View>
        ) : null}
        {showSpec ? (
          <Text className="text-caption text-text-muted" numberOfLines={2}>
            {staff ? spec : `${spec} · ${price}`}
          </Text>
        ) : null}
      </View>

      {footer}
    </View>
  );

  if (!onPress) return content;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${job.title}, ${orderReferenceSpoken(job.id) ?? `order ${job.id}`}, ${status.label}${
        urgency.level === "overdue" ? ", late" : ""
      }${express ? ", Express" : ""}${sampleTag ? `, ${SAMPLE_TAG_LABEL[sampleTag]}` : ""}${tight ? `, ${TIGHT_DEADLINE_LABEL}` : ""}`}
      className="gg-touch"
    >
      {({ pressed }) => (
        <View className={pressed ? "opacity-90" : undefined}>{content}</View>
      )}
    </Pressable>
  );
}
