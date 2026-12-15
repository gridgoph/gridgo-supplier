import { offersAnyExpress } from "@/lib/express";
import { type Listing, type SpeedTier } from "@/lib/listings";
import { choiceWindow, speedTimeFields, timeMinutes, type ProductionTime } from "@/lib/productionDays";

export function supportsFinishing(item: Listing) {
  return !item.suspendedAt && !item.suspendReason && !item.template?.mergedInto
    && !item.template?.addProductsExpress && !item.express && !offersAnyExpress(item);
}

export function usualMinimum(item: Listing) {
  return item.productionTime ? choiceWindow(item.productionTime).min : item.minimumTurnaround ?? item.turnaround;
}

export function rushTimeProblem(item: Listing, time: ProductionTime) {
  const day = item.productionDayMinutes ?? undefined;
  const min = usualMinimum(item);
  if (!min) return "Set your usual production time first.";
  const minutes = timeMinutes(time, day);
  if (minutes >= timeMinutes(min, day)) return "Choose a speed faster than your shortest usual time.";
  if (item.speedTiers.some(tier => timeMinutes(tier.turnaround, day) === minutes)) {
    return "There’s already a price for this speed.";
  }
  if (item.speedTiers.length >= 6) return "Remove a speed before adding another.";
  return null;
}

// The API replaces the entire set. Keep untouched IDs, units and pricing modes.
export function rushPatch(item: Listing, speeds: SpeedTier[]) {
  return {
    speedTiers: speeds.map(({ turnaround, ...tier }) => ({
      ...tier, ...speedTimeFields(turnaround, item.productionDayMinutes ?? undefined),
    })),
  };
}

export type PriceEditorProps = {
  item: Listing;
  busy: boolean;
  visible: boolean;
  save: (write: () => Promise<import("@/lib/listingsApi").BoardOutcome<unknown>>) => Promise<boolean>;
};
