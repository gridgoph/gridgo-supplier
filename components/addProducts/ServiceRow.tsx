import { Check, Zap } from "lucide-react-native";
import { Text, View } from "react-native";

import { AddProductsSymbol } from "@/components/addProducts/AddProductsSymbol";
import { SoonPill } from "@/components/addProducts/SoonPill";
import { Pressable } from "@/components/Pressable";
import { useThemeColors } from "@/hooks/useTheme";
import {
  ADD_PRODUCTS_COPY,
  editsSavedService,
  expressPairLabel,
  type AddProductsService,
} from "@/lib/addProducts";

type Props = {
  service: AddProductsService;
  ticked: boolean;
  onToggle?: () => void;
  /** Opened from Home to change prices or times: a saved service ticks and loads its table (Q5, 7 Dec 2026). */
  editSaved?: boolean;
};

/**
 * One service on the Services step: a tick for an open service, "Added" for
 * one the shop already sells (editable when opened from Home with `editSaved`),
 * and a greyed SOON row for one GRIDGO has not opened.
 */
export function ServiceRow({ service, ticked, onToggle, editSaved = false }: Props) {
  const colors = useThemeColors();
  const soon = service.status === "soon";
  // An added Plans table still ticks, as does any saved service opened from Home:
  // it opens with its current prices (never a second listing).
  const editsExisting = editsSavedService(service, editSaved);
  const added = !soon && service.addedItemIds.length > 0 && !editsExisting;
  const subtitle = editsExisting ? ADD_PRODUCTS_COPY.services.pairExistingHint : service.subtitle;
  const testID = `add-products-service-${service.id}`;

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
        {subtitle ? (
          <Text className={soon ? "text-body text-text-muted" : "text-body text-text-secondary"}>{subtitle}</Text>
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

/**
 * The single CEO-approved extra choice on the Documents Services screen (Q5):
 * offered ticked by default under Document printing so the Express pair
 * (Document printing + Plans) pages "1 of 2, 2 of 2" as drawn.
 */
export function ExpressPairChoice({
  companion,
  checked,
  onToggle,
  unavailableReason = null,
}: {
  companion: AddProductsService;
  checked: boolean;
  /** Absent while GRIDGO says the shop cannot save Plans: the row stays unticked. */
  onToggle?: () => void;
  /** Why the shop cannot save Plans (GRIDGO's service-line answer), shown instead of the hint. */
  unavailableReason?: string | null;
}) {
  const colors = useThemeColors();
  const label = expressPairLabel(companion);
  const existing = companion.addedItemIds.length > 0;
  const disabled = !onToggle;
  const hint = unavailableReason ?? (existing ? ADD_PRODUCTS_COPY.services.pairExistingHint : companion.subtitle);

  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="checkbox"
      disabled={disabled}
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={hint ? `${label}. ${hint}` : label}
      testID={`add-products-pair-${companion.id}`}
      className={
        checked
          ? "gg-touch ml-4 flex-row items-center gap-3 rounded-card border border-brand bg-surface px-3.5 py-2.5"
          : "gg-touch ml-4 flex-row items-center gap-3 rounded-card border border-outline bg-surface px-3.5 py-2.5"
      }
      style={({ pressed }) => (pressed ? { opacity: 0.8 } : undefined)}
    >
      <View className="min-w-0 flex-1">
        <Text className="text-body font-bold text-text-primary">{label}</Text>
        {/* The reason is something to act on (contact GRIDGO support): secondary ink, so it meets contrast in light. */}
        {hint ? <Text className="text-caption text-text-secondary">{hint}</Text> : null}
      </View>
      <View
        className={
          checked
            ? "h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-action-yellow"
            : "h-6 w-6 shrink-0 rounded-sm border-2 border-outline"
        }
      >
        {checked ? <Check size={15} color={colors.actionYellowOn} strokeWidth={3} aria-hidden /> : null}
      </View>
    </Pressable>
  );
}
