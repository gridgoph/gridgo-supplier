import { Zap } from "lucide-react-native";
import { Text, View } from "react-native";

import { SwitchRow } from "@/components/controls/SwitchRow";
import { ExpressPlanPricesField } from "@/components/listing/ExpressPlanPricesField";
import { PrintLayoutField } from "@/components/listing/PrintLayoutField";
import { useExpressAcceptSeconds } from "@/hooks/useExpressAcceptSeconds";
import { useThemeColors } from "@/hooks/useTheme";
import {
  EXPRESS_LAYOUT_FIX,
  EXPRESS_LAYOUT_REQUIRED,
  EXPRESS_SWITCH_LABEL,
  expressLayoutNotice,
  expressSwitchHint,
  offersPlanExpress,
} from "@/lib/express";
import { EXPRESS_PLAN_PRICES_FIX, planDraftFrom, planPricesReviewNote, pricedPlans, samePlanDraft } from "@/lib/expressPlanPricing";
import { colourOn, type ListingDraft } from "@/lib/listingDraft";
import { awaitsFirstApproval, type Listing } from "@/lib/listings";
import { printLayoutsNote, samePrintLayouts } from "@/lib/printLayout";

type Props = {
  listing: Listing;
  working: ListingDraft;
  /** The value on its way, or null. */
  pending?: boolean | null;
  disabled?: boolean;
  error?: string | null;
  onChange: (next: boolean) => void;
  onLayoutsChange: (next: ListingDraft["printLayouts"]) => void;
  /** Why the plan prices cannot be saved (`planPricesHold`), or null. */
  planProblem?: string | null;
  onPlanPricesChange?: (next: ListingDraft["expressPlanPrices"]) => void;
};

/**
 * The shop's Express opt-in on a per-page Document printing listing, or on a
 * blueprint and CAD plotting listing for Express Plans.
 *
 * Show the layout choices alongside the switch while it needs layout setup,
 * and a plans listing's own prices per plan type and size beneath it.
 */
export function ExpressField({
  listing,
  working,
  pending,
  disabled,
  error,
  onChange,
  onLayoutsChange,
  planProblem = null,
  onPlanPricesChange,
}: Props) {
  const colors = useThemeColors();
  const acceptSeconds = useExpressAcceptSeconds();
  const layoutsChanged = !samePrintLayouts(working.printLayouts, listing.printLayouts);
  const availability = working.express ? expressLayoutNotice(listing) : null;
  const showLayouts = working.express && (!listing.express || availability != null || layoutsChanged);
  const layoutsMissing = showLayouts && !working.printLayouts.length;
  const savedPlans = planDraftFrom(listing.expressPricing?.plans);
  const showPlanPrices =
    onPlanPricesChange != null &&
    offersPlanExpress({ ...working, pricedByColour: colourOn(working) }) &&
    (working.express || pricedPlans(listing.expressPricing?.plans).length > 0);
  return (
    <View className="gg-card gap-2" testID="express-field">
      <View className="flex-row items-center gap-2">
        <Zap size={18} color={colors.info} strokeWidth={2} />
        <View className="min-w-0 flex-1">
          <SwitchRow
            value={pending ?? working.express}
            onChange={onChange}
            label={EXPRESS_SWITCH_LABEL}
            hint={expressSwitchHint(acceptSeconds)}
            disabled={disabled || pending != null}
          />
        </View>
      </View>
      {availability && availability !== EXPRESS_LAYOUT_FIX && availability !== EXPRESS_PLAN_PRICES_FIX ? (
        <Text className="text-caption text-text-muted">{availability}</Text>
      ) : null}
      {showLayouts ? (
        <View className="gap-2">
          <Text
            className={layoutsMissing ? "text-caption text-error" : "text-caption text-text-muted"}
            accessibilityLiveRegion="polite"
          >
            {EXPRESS_LAYOUT_REQUIRED}
          </Text>
          <PrintLayoutField
            value={working.printLayouts}
            onChange={onLayoutsChange}
            note={layoutsMissing ? [] : printLayoutsNote({
              layouts: working.printLayouts,
              changed: layoutsChanged,
              hasApprovedVersion: !awaitsFirstApproval(listing),
              pendingReview: listing.reviewStatus === "pending",
            }).slice(1)}
            disabled={disabled}
          />
        </View>
      ) : null}
      {showPlanPrices ? (
        <View className="mt-2 gap-3 border-t border-outline-subtle pt-4">
          <ExpressPlanPricesField
            value={working.expressPlanPrices}
            onChange={onPlanPricesChange}
            problem={planProblem}
            reviewNote={planPricesReviewNote({
              changed: !samePlanDraft(working.expressPlanPrices, savedPlans),
              hasApprovedVersion: !awaitsFirstApproval(listing),
              pendingReview: listing.reviewStatus === "pending",
            })}
            disabled={disabled}
          />
        </View>
      ) : null}
      {pending != null ? (
        <Text className="text-caption text-text-muted" accessibilityLiveRegion="polite">
          Saving…
        </Text>
      ) : null}
      {error && !(layoutsMissing && error === EXPRESS_LAYOUT_REQUIRED) ? (
        <Text className="text-caption text-error" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}
