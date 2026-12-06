import { Check, Zap } from "lucide-react-native";
import { Text, View } from "react-native";

import { AddProductsSymbol } from "@/components/addProducts/AddProductsSymbol";
import { SoonPill } from "@/components/addProducts/SoonPill";
import { Pressable } from "@/components/Pressable";
import { useThemeColors } from "@/hooks/useTheme";
import { ADD_PRODUCTS_COPY, type AddProductsService } from "@/lib/addProducts";

type Props = {
  service: AddProductsService;
  ticked: boolean;
  onToggle?: () => void;
};

/**
 * One service on the Services step: a tick for an open service, "Added" for
 * one the shop already sells (editing it is a later release), and a greyed
 * SOON row for one GRIDGO has not opened.
 */
export function ServiceRow({ service, ticked, onToggle }: Props) {
  const colors = useThemeColors();
  const soon = service.status === "soon";
  const added = !soon && service.addedItemIds.length > 0;
  const testID = `add-products-service-${service.templateId}`;

  const body = (
    <>
      <AddProductsSymbol symbol={service.symbol} muted={soon} />
      <View className="min-w-0 flex-1">
        <View className="flex-row flex-wrap items-center gap-1.5">
          <Text className={soon ? "text-body-lg font-bold text-text-muted" : "text-body-lg font-bold text-text-primary"}>
            {service.name}
          </Text>
          {service.express && !soon ? (
            <View
              className="flex-row items-center gap-0.5 rounded-pill bg-action-yellow px-2 py-0.5"
              testID={`${testID}-express`}
            >
              <Zap size={11} color={colors.actionYellowOn} fill={colors.actionYellowOn} aria-hidden />
              <Text className="text-caption font-bold text-action-yellow-on">{ADD_PRODUCTS_COPY.services.express}</Text>
            </View>
          ) : null}
        </View>
        {service.subtitle ? (
          <Text className={soon ? "text-body text-text-muted" : "text-body text-text-secondary"}>{service.subtitle}</Text>
        ) : null}
      </View>
      {soon ? <SoonPill /> : null}
      {added ? (
        <View className="gg-chip shrink-0" testID={`${testID}-added`}>
          <Check size={14} color={colors.success} strokeWidth={3} aria-hidden />
          <Text className="text-caption font-bold text-text-primary">{ADD_PRODUCTS_COPY.services.added}</Text>
        </View>
      ) : null}
      {!soon && !added ? (
        <View
          className={
            ticked
              ? "h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-action-yellow"
              : "h-7 w-7 shrink-0 rounded-sm border-2 border-outline"
          }
        >
          {ticked ? <Check size={16} color={colors.actionYellowOn} strokeWidth={3} aria-hidden /> : null}
        </View>
      ) : null}
    </>
  );

  if (soon || added) {
    return (
      <View
        className={
          soon
            ? "flex-row items-center gap-3 rounded-card border border-dashed border-outline bg-canvas px-3.5 py-3"
            : "flex-row items-center gap-3 rounded-card border border-outline bg-surface px-3.5 py-3"
        }
        accessibilityLabel={`${service.name}, ${soon ? "soon" : "added"}`}
        accessibilityState={{ disabled: true }}
        testID={testID}
      >
        {body}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: ticked }}
      accessibilityLabel={service.express ? `${service.name}, Express` : service.name}
      testID={testID}
      className={
        ticked
          ? "flex-row items-center gap-3 rounded-card border border-brand bg-surface px-3.5 py-3"
          : "flex-row items-center gap-3 rounded-card border border-outline bg-surface px-3.5 py-3"
      }
      style={({ pressed }) => (pressed ? { opacity: 0.8 } : undefined)}
    >
      {body}
    </Pressable>
  );
}
