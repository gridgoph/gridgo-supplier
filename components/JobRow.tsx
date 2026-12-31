import { useEffect, useState, type ReactNode } from "react";
import { Text, View, type LayoutChangeEvent } from "react-native";
import { Pressable } from "@/components/Pressable";

import { ExpressChip } from "@/components/ExpressChip";
import { GroupOrderChip } from "@/components/GroupOrderChip";
import { SampleTagChip } from "@/components/SampleTagChip";
import { OrderReference } from "@/components/OrderReference";
import { orderReferenceSpoken } from "@/lib/orderReference";
import { StatusChip } from "@/components/StatusChip";
import { TextMeasure, type TextWidths } from "@/components/TextMeasure";
import { fitsBeside } from "@/lib/fitsBeside";
import type { Order } from "@/lib/api";
import { formatDeadlineTime, shopDueAt } from "@/lib/dates";
import { isExpressOrder } from "@/lib/express";
import { SAMPLE_TAG_LABEL, sampleTagOf } from "@/lib/sampleFirst";
import { presentJobStatus, primaryAction } from "@/lib/jobState";
import { deadlineUrgency } from "@/lib/urgency";
import { expressGroup } from "@/lib/expressOrder";
import { stillDue } from "@/lib/jobBoard";
import { hasProductSelection, orderSpecSummary } from "@/lib/productionSpecs";

/** The time column beside the job: Tailwind `w-16` and the row's `gap-3`. */
const TIME_COLUMN = 64 + 12;

type Props = {
  job: Order;
  now?: Date;
  onPress: () => void;
};

/**
 * One dense agenda line: when, what, and whose move it is.
 *
 * The job's name gets the full width of the row rather than competing with the
 * status chip for it — a title clipped to "School event flye…" is not something
 * a shop can pick out of a day. Time anchors the left edge, the status and the
 * spec sit underneath. On a preview product the next step has a line of its own.
 *
 * A row is a destination, never an action — accepting or advancing a job always
 * happens on that job's own screen.
 */
export function JobRow({ job, now = new Date(), onPress }: Props) {
  const status = presentJobStatus(job);
  const urgency = deadlineUrgency(stillDue(job) ? shopDueAt(job) : null, now);
  const next = primaryAction(job);
  // Preview selections carry the long specs. Every other row keeps its layout and spoken label.
  const preview = hasProductSelection(job);
  const time = formatDeadlineTime(shopDueAt(job));
  const late = urgency.level === "overdue";
  const express = isExpressOrder(job);
  const group = expressGroup(job);
  const sampleTag = sampleTagOf(job);
  // The row's inner width, worked out from the job column's: beside the time it is that
  // column plus the time column, and once the time is above the job it is the column itself.
  const [rowWidth, setRowWidth] = useState(0);
  const [titleWidths, setTitleWidths] = useState<TextWidths | null>(null);
  const [widestChip, setWidestChip] = useState(0);
  // The time moves above the job when the title does not fit whole on one line beside it, or
  // a chip is wider than the space there: at text 2.0 on 320 the title was cut to "Stan…" and
  // the Express chip ran past the row (dev-layout-20261219). Measured, not guessed; before
  // everything is measured, the row is laid out as it always was.
  const beside = rowWidth - TIME_COLUMN;
  const stacked =
    rowWidth > 0 && titleWidths != null && widestChip > 0 &&
    (widestChip > beside || !fitsBeside({ space: beside, ...titleWidths, lines: 1 }));

  const statusChip = late ? (
    <StatusChip tone="error" label="Late" icon="triangle-alert" />
  ) : (
    <StatusChip tone={status.tone} label={status.label} icon={status.icon} />
  );
  const chips = [
    <OrderReference key="reference" id={job.id} />,
    statusChip,
    express ? <ExpressChip key="express" /> : null,
    group ? <GroupOrderChip key="group" group={group} /> : null,
    sampleTag ? <SampleTagChip key="sample" tag={sampleTag} /> : null,
  ];

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${job.title}, ${orderReferenceSpoken(job.id) ?? `order ${job.id}`}, ${status.label}${late ? ", late" : ""}${express ? ", Express" : ""}${sampleTag ? `, ${SAMPLE_TAG_LABEL[sampleTag]}` : ""}${preview && next ? `, next: ${next.label}` : ""}`}
      className={`gg-touch ${stacked ? "gap-1.5" : "flex-row items-start gap-3"} rounded-field border border-outline bg-surface px-3 py-3`}
      testID="job-row"
      style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
    >
      <Text
        className={[
          stacked ? null : "w-16 pt-0.5",
          late ? "text-caption font-medium text-error" : "text-caption text-text-muted",
        ].filter(Boolean).join(" ")}
      >
        {time || "No time"}
      </Text>

      <View
        className={stacked ? "gap-1.5" : "min-w-0 flex-1 gap-1.5"}
        onLayout={(event) => setRowWidth(event.nativeEvent.layout.width + (stacked ? 0 : TIME_COLUMN))}
        testID="job-row-job"
      >
        {/* Beside the time it fits one line by the rule above; above it, it wraps between words. */}
        <Text className="text-body font-medium text-text-primary" numberOfLines={stacked ? undefined : 1}>
          {job.title}
        </Text>
        <TextMeasure
          text={job.title}
          className="text-body font-medium"
          onMeasure={setTitleWidths}
          testID="job-row-title-measure"
        />
        <View className="flex-row">
          <OrderReference id={job.id} />
        </View>
        <ChipMeasure onMeasure={setWidestChip} testID="job-row-chip-measure">
          {chips}
        </ChipMeasure>
        <View className="flex-row flex-wrap items-center gap-2">
          {statusChip}
          {express ? <ExpressChip /> : null}
          {group ? <GroupOrderChip group={group} /> : null}
          {sampleTag ? <SampleTagChip tag={sampleTag} /> : null}
          <Text className="min-w-0 flex-1 text-caption text-text-muted" numberOfLines={1}>
            {preview ? orderSpecSummary(job) : `${job.quantity} × ${job.size || "size not set"}`}
            {!preview && next ? ` · ${next.label}` : ""}
          </Text>
        </View>
        {/* On its own line: after a long spec it was the part cut off the end. */}
        {preview && next ? <Text className="text-caption text-text-secondary">{next.label}</Text> : null}
      </View>
    </Pressable>
  );
}

/**
 * The widest of the row's chips at their natural size, measured out of sight: on screen a
 * chip squeezed beside the time reports its squeezed width ("In pr…"), which says nothing
 * about whether it fits.
 */
function ChipMeasure({ children, onMeasure, testID }: { children: ReactNode[]; onMeasure: (width: number) => void; testID?: string }) {
  const present = children.filter(Boolean);
  const [widths, setWidths] = useState<Record<number, number>>({});
  const measured = present.map((_, index) => widths[index]);
  const widest = measured.every((width) => width != null) ? Math.max(...measured) : 0;

  useEffect(() => {
    if (widest > 0) onMeasure(widest);
    // onMeasure is a state setter in practice; re-reporting on its identity would add nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widest]);

  const measure = (index: number) => (event: LayoutChangeEvent) => {
    const width = Math.ceil(event.nativeEvent.layout.width);
    setWidths((previous) => (previous[index] === width ? previous : { ...previous, [index]: width }));
  };

  return (
    <View
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", left: 0, top: 0, height: 0, opacity: 0, overflow: "hidden" }}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", width: 4000 }}>
        {present.map((child, index) => (
          <View key={index} onLayout={measure(index)} testID={testID ? `${testID}-${index}` : undefined}>
            {child}
          </View>
        ))}
      </View>
    </View>
  );
}
