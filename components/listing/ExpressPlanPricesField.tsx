import { useState } from "react";
import { Text, View } from "react-native";

import { MoneyField } from "@/components/controls/MoneyField";
import { SegmentedControl } from "@/components/controls/SegmentedControl";
import {
  EXPRESS_PLAN_PRICES_INTRO,
  EXPRESS_PLAN_PRICES_REQUIRED,
  PLAN_INKS,
  PLAN_INK_LABEL,
  PLAN_SIZES,
  PLAN_SIZE_LABEL,
  PLAN_TYPES,
  PLAN_TYPE_LABEL,
  PLAN_TYPE_SHORT,
  planKey,
  planPricesSummary,
  readPlanDraft,
  type PlanPriceDraft,
  type PlanType,
} from "@/lib/expressPlanPricing";

type Props = {
  value: PlanPriceDraft;
  onChange: (next: PlanPriceDraft) => void;
  /** Why the prices cannot be saved as typed, or null. */
  problem: string | null;
  /** Whether saving waits on review, said before the shop saves. */
  reviewNote: string | null;
  disabled?: boolean;
};

const TYPE_CHOICES = PLAN_TYPES.map((type) => ({ value: type, label: PLAN_TYPE_SHORT[type] }));

const TYPE_HINT: Record<PlanType, string> = {
  whiteprint: "Black or colour lines on white paper.",
  blue_ink: "Every line printed in blue ink on white paper.",
  blue_paper: "Every line printed in blue ink on blue paper.",
};

/**
 * Express plan prices: one plan type at a time, its six sizes down the side
 * and the price per sheet for each ink across. A blank is a size the shop
 * does not print, and clients are never offered it.
 */
export function ExpressPlanPricesField({ value, onChange, problem, reviewNote, disabled }: Props) {
  const read = readPlanDraft(value);
  const firstPriced = read.ok ? PLAN_TYPES.find((type) => read.plans[type]) : undefined;
  const [type, setType] = useState<PlanType>(firstPriced ?? "whiteprint");
  const inks = PLAN_INKS[type];
  const summary = read.ok ? planPricesSummary(read.plans) : null;
  const required = problem === EXPRESS_PLAN_PRICES_REQUIRED;

  return (
    <View className="gap-3" testID="express-plan-prices">
      <View className="gap-1">
        <Text className="text-body font-medium text-text-primary">Express plan prices</Text>
        <Text
          className={required ? "text-caption text-error" : "text-caption text-text-muted"}
          accessibilityLiveRegion="polite"
        >
          {required ? EXPRESS_PLAN_PRICES_REQUIRED : EXPRESS_PLAN_PRICES_INTRO}
        </Text>
      </View>

      <SegmentedControl
        options={TYPE_CHOICES}
        value={type}
        onChange={setType}
        accessibilityLabel="Plan type"
      />
      <Text className="text-caption text-text-secondary">
        {PLAN_TYPE_LABEL[type]}. {TYPE_HINT[type]}
      </Text>

      <View className="rounded-field border border-outline-subtle">
        <View className="flex-row items-center gap-2 px-3 pt-3">
          <Text className="w-20 text-caption text-text-muted">Size</Text>
          {inks.map((ink) => (
            <Text key={ink} className="flex-1 text-caption text-text-muted">
              {PLAN_INK_LABEL[ink]}
            </Text>
          ))}
        </View>
        {PLAN_SIZES.map((size) => (
          <View key={size} className="flex-row items-center gap-2 px-3 py-2">
            <Text className="w-20 text-body font-medium text-text-primary">{PLAN_SIZE_LABEL[size]}</Text>
            {inks.map((ink) => {
              const key = planKey(type, size, ink);
              const name = inks.length > 1
                ? `${PLAN_TYPE_LABEL[type]}, ${PLAN_SIZE_LABEL[size]}, ${PLAN_INK_LABEL[ink]}`
                : `${PLAN_TYPE_LABEL[type]}, ${PLAN_SIZE_LABEL[size]}`;
              return (
                <View key={ink} className="min-w-0 flex-1">
                  <MoneyField
                    value={value[key] ?? ""}
                    onChange={(next) => onChange({ ...value, [key]: next })}
                    placeholder="–"
                    editable={!disabled}
                    accessibilityLabel={`${name}, your price per sheet. Blank is not offered.`}
                  />
                </View>
              );
            })}
          </View>
        ))}
        <View className="h-1" />
      </View>

      {problem && !required ? (
        <Text className="text-body text-error" accessibilityRole="alert">
          {problem}
        </Text>
      ) : null}
      {summary ? <Text className="text-caption text-text-secondary">Offered: {summary}</Text> : null}
      {reviewNote ? <Text className="text-caption text-text-muted">{reviewNote}</Text> : null}
    </View>
  );
}
