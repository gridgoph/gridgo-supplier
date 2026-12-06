import { Text, View } from "react-native";

import { ADD_PRODUCTS_COPY } from "@/lib/addProducts";

type Props = {
  /** 1-based step. The bar has three parts, as drawn (report 58944121). */
  step: number;
  label: string;
};

/**
 * The Add products step bar: steps behind are ink, this step takes the yellow
 * (the active stepper step is one of the yellow's allowances), steps ahead
 * stay outline.
 */
export function AddProductsProgress({ step, label }: Props) {
  const max = ADD_PRODUCTS_COPY.stepCount;
  return (
    <View className="gap-2.5">
      <View
        className="flex-row gap-2"
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        accessibilityValue={{ min: 1, max, now: step }}
      >
        {Array.from({ length: max }, (_, position) => (
          <View
            key={position}
            className={
              position + 1 < step
                ? "h-1 flex-1 rounded-pill bg-accent"
                : position + 1 === step
                  ? "h-1 flex-1 rounded-pill bg-action-yellow"
                  : "h-1 flex-1 rounded-pill bg-outline"
            }
          />
        ))}
      </View>
      <Text className="text-body text-text-muted">{label}</Text>
    </View>
  );
}
