import { Text, View } from "react-native";

import { AddProductsSymbol } from "@/components/addProducts/AddProductsSymbol";
import { SoonPill } from "@/components/addProducts/SoonPill";
import { Pressable } from "@/components/Pressable";
import { openCountLabel, type AddProductsCategory } from "@/lib/addProducts";

type Props = {
  category: AddProductsCategory;
  onPress?: () => void;
};

/** One category on the Category step. A SOON category is greyed and cannot be opened. */
export function CategoryCard({ category, onPress }: Props) {
  const soon = category.status === "soon";
  const body = (
    <>
      <AddProductsSymbol symbol={category.symbol} muted={soon} />
      <View className="min-w-0 flex-1">
        <Text className={soon ? "text-body-lg font-bold text-text-muted" : "text-body-lg font-bold text-text-primary"}>
          {category.name}
        </Text>
        {category.subtitle ? (
          <Text className={soon ? "text-body text-text-muted" : "text-body text-text-secondary"}>{category.subtitle}</Text>
        ) : null}
      </View>
      {soon ? (
        <SoonPill />
      ) : (
        <Text className="shrink-0 text-body font-bold text-brand">{openCountLabel(category.openCount)}</Text>
      )}
    </>
  );

  if (soon) {
    return (
      <View
        className="flex-row items-center gap-3.5 rounded-card border border-dashed border-outline bg-canvas px-4 py-3.5"
        accessibilityLabel={`${category.name}, soon`}
        accessibilityState={{ disabled: true }}
        testID={`add-products-category-${category.code}`}
      >
        {body}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${category.name}, ${openCountLabel(category.openCount)}`}
      testID={`add-products-category-${category.code}`}
      className="flex-row items-center gap-3.5 rounded-card border border-outline bg-surface px-4 py-3.5"
      style={({ pressed }) => (pressed ? { opacity: 0.8 } : undefined)}
    >
      {body}
    </Pressable>
  );
}
