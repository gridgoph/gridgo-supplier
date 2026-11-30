import { Text, View } from "react-native";
import { Check } from "lucide-react-native";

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

type Props = {
  tracker: Tracker;
  delivery: boolean;
  /** "Update progress" under Printing; left out when the count cannot be saved now. */
  onUpdateProgress?: () => void;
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
export function TrackerSteps({ tracker, delivery, onUpdateProgress }: Props) {
  // "Sent" is the client's step; the shop's record starts at its own answer.
  const steps = tracker.steps.filter((step) => step.key !== "sent");
  return (
    <View className="gg-card gap-0" testID="tracker-steps">
      {steps.map((step, index) => (
        <StepRow
          key={step.key}
          step={step}
          title={stepTitle(step, delivery)}
          last={index === steps.length - 1}
          onUpdateProgress={step.key === "printing" && step.status === "current" ? onUpdateProgress : undefined}
        />
      ))}
    </View>
  );
}

function StepRow({
  step,
  title,
  last,
  onUpdateProgress,
}: {
  step: TrackerStep;
  title: string;
  last: boolean;
  onUpdateProgress?: () => void;
}) {
  const colors = useThemeColors();
  const detail = stepDetail(step);
  const done = step.status === "done";
  const current = step.status === "current";
  const state = done ? "done" : current ? "now" : step.status === "cancelled" ? "cancelled" : "not yet";
  return (
    <View className="flex-row gap-3" accessible accessibilityLabel={[title, state, detail].filter(Boolean).join(", ")}>
      <View className="items-center">
        {done ? (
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
          className={done || current ? "text-body-lg font-bold text-text-primary" : "text-body-lg text-text-muted"}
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
