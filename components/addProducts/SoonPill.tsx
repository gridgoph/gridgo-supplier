import { Text, View } from "react-native";

import { ADD_PRODUCTS_COPY } from "@/lib/addProducts";

/** Not open yet. The greyed, dashed card around it says the same without colour. */
export function SoonPill() {
  return (
    <View className="shrink-0 rounded-pill bg-surface-variant px-3 py-1">
      <Text className="text-caption font-bold text-text-muted">{ADD_PRODUCTS_COPY.category.soon}</Text>
    </View>
  );
}
