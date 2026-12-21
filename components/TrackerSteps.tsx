import { Text, View } from "react-native";
import { Check, TriangleAlert } from "lucide-react-native";

import { Pressable } from "@/components/Pressable";
import { useThemeColors } from "@/hooks/useTheme";
import {
  progressLine,
  progressShare,
  stepDetail,
  stepTitle,
  type Tracker,
  type TrackerStep,
} from "@/lib/tracker";
import { VOUCHER_CASH_ON_HOLD } from "@/lib/voucherCashBlocked";

type Props = {
  tracker: Tracker;
  delivery: boolean;
  /** "Update progress" under Printing; left out when the count cannot be saved now. */
  onUpdateProgress?: () => void;
  /** A voucher order that cannot be paid in cash: the ready step is on hold, never "Ready for pickup". */
  held?: boolean;
};

/**
 * Who did what on this job (report 83C6494A): Accepted · by Joan, Printing ·
 * Started 2:50 PM · Antonette with the press count, Ready. The same steps the
 * client follows on their tracker, in the same order, from GRIDGO's record —
 * so a shop with several people can see who took each step.
 *
 * A done step is a green check, the current one a yellow dot, the rest an
 * empty ring; every step also says its state in words.
 */
export function TrackerSteps({ tracker, delivery, onUpdateProgress, held = false }: Props) {
  // "Sent" is the client's step; the shop's record starts at its own answer.
  const steps = tracker.steps.filter((step) => step.key !== "sent");
  return (
    <View className="gg-card gap-0" testID="tracker-steps">
      {steps.map((step, index) => {
        const onHold = held && step.key === "ready" && step.status !== "upcoming";
        return (
        <StepRow
          key={step.key}
          step={step}
          held={onHold}
          title={onHold ? VOUCHER_CASH_ON_HOLD : stepTitle(step, delivery)}
          last={index === steps.length - 1}
          onUpdateProgress={step.key === "printing" && step.status === "current" ? onUpdateProgress : undefined}
        />
        );
      })}
    </View>
  );
}

function StepRow({
  step,
  title,
  last,
  onUpdateProgress,
  held = false,
}: {
  held?: boolean;
  step: TrackerStep;
  title: string;
  last: boolean;
  onUpdateProgress?: () => void;
}) {
  const colors = useThemeColors();
  const detail = held ? null : stepDetail(step);
  const done = step.status === "done" && !held;
  const current = step.status === "current" && !held;
  const state = held ? "on hold" : done ? "done" : current ? "now" : step.status === "cancelled" ? "cancelled" : "not yet";
  return (
    <View className="flex-row gap-3" accessible accessibilityLabel={[title, state, detail].filter(Boolean).join(", ")}>
      <View className="items-center">
        {held ? (
          <View className="h-6 w-6 items-center justify-center rounded-pill border-2 border-warning" testID={`tracker-held-${step.key}`}>
            <TriangleAlert size={12} color={colors.warning} strokeWidth={2.5} />
          </View>
        ) : done ? (
          <View className="h-6 w-6 items-center justify-center rounded-pill bg-success">
            <Check size={14} color={colors.accentOn} strokeWidth={3} />
          </View>
        ) : current ? (
          <View className="h-6 w-6 items-center justify-center rounded-pill bg-action-yellow">
            <View className="h-2.5 w-2.5 rounded-pill bg-action-yellow-on" />
          </View>
        ) : (
          <View className="h-6 w-6 rounded-pill border-2 border-outline" />
        )}
        {last ? null : <View className={done ? "w-0.5 flex-1 bg-success" : "w-0.5 flex-1 bg-outline"} />}
      </View>
      <View className={last ? "min-w-0 flex-1 gap-0.5" : "min-w-0 flex-1 gap-0.5 pb-4"}>
        <Text
          className={held || done || current ? "text-body-lg font-bold text-text-primary" : "text-body-lg text-text-muted"}
          testID={`tracker-step-${step.key}`}
        >
          {title}
        </Text>
        {detail ? (
          <Text className="text-body text-text-secondary" testID={`tracker-detail-${step.key}`}>
            {detail}
          </Text>
        ) : null}
        {step.progress ? (
          <View className="mt-1.5 gap-1">
            <View className="h-1.5 overflow-hidden rounded-pill bg-surface-variant">
              <View
                className="h-1.5 rounded-pill bg-action-yellow"
                style={{ width: `${Math.round(progressShare(step.progress) * 100)}%` }}
              />
            </View>
            <Text className="text-body text-text-secondary" testID="tracker-progress">
              {progressLine(step.progress)}
            </Text>
          </View>
        ) : null}
        {onUpdateProgress ? (
          <Pressable
            onPress={onUpdateProgress}
            accessibilityRole="button"
            hitSlop={8}
            className="gg-touch justify-center self-start"
            style={({ pressed }) => (pressed ? { opacity: 0.6 } : undefined)}
            testID="tracker-update-progress"
          >
            <Text className="text-body font-medium text-text-primary underline">
              {step.progress ? "Update progress" : "Add progress"}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
