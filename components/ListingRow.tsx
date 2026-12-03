import { Text, View } from "react-native";
import { Pressable } from "@/components/Pressable";

import { HuntedName } from "@/components/HuntedName";
import { SamplePhoto } from "@/components/SamplePhoto";
import { StatusChip } from "@/components/StatusChip";
import { StandingChips, standingCaption } from "@/components/listing/StandingChips";
import { expressLayoutNotice } from "@/lib/express";
import { formatPhp } from "@/lib/api";
import {
  boardContextFor,
  boardStanding,
  effectiveMinimumTurnaround,
  effectiveTurnaround,
  fromPriceMinor,
  hasPriceRange,
  firstPhotoUrl,
  priceLine,
  readyInLine,
  subcategoryName,
  unitLine,
  type Listing,
  type ServiceLine,
} from "@/lib/listings";
import { PRODUCTION_TIME_REVIEW_TITLE } from "@/lib/productionDays";
import type { ListingReadiness } from "@/lib/readiness";
import type { ServiceCatalog } from "@/lib/taxonomy";

type Props = {
  listing: Listing;
  catalog: ServiceCatalog | null;
  services: ServiceLine[];
  shopApproved: boolean;
  /** GRIDGO's matching verdict for this listing; decides the chip when known. */
  readiness?: ListingReadiness | null;
  onPress: () => void;
  onRemove?: () => void;
  /** The hunt this strip came back for, so the matching run can be marked. */
  hunt?: string;
};

/**
 * One listing as a quote strip.
 *
 * The wall is for looking; this is for scanning. Sample on the left, what it is
 * in the middle, the peso amount *and how it is sold* on the right — per piece
 * or per pack is the difference between a ₱300 flyer and a ₱300 pack of a
 * hundred, and a quote that drops the unit is not a quote a shop can stand by.
 */
export function ListingRow({
  listing,
  catalog,
  services,
  shopApproved,
  readiness,
  onPress,
  onRemove,
  hunt,
}: Props) {
  const context = boardContextFor(listing, services);
  const standing = boardStanding(listing, context, shopApproved, readiness);
  const caption = standingCaption(standing);
  const turnaround = effectiveTurnaround(listing, context.inheritedTurnaround);
  const first = listing.photos[0];
  const money = formatPhp(fromPriceMinor(listing));
  const checkTime = listing.productionTimeReview?.required === true;
  const expressNotice = expressLayoutNotice(listing);

  return (
    <View
      collapsable={false}
      className="flex-row items-start gap-3 rounded-card border border-outline bg-surface py-1 pr-4"
    >
      <View className="w-28 shrink-0">
        <SamplePhoto
          fileId={first?.fileId}
          url={firstPhotoUrl(listing)}
          altText={first?.altText ?? listing.name}
          emptyLabel="No sample yet"
          gutter="tight"
        />
      </View>
      <Pressable
        onPress={onPress}
        onLongPress={onRemove}
        accessibilityRole="button"
        accessibilityLabel={`${listing.name || "Untitled listing"}. ${priceLine(listing)}.${checkTime ? ` ${PRODUCTION_TIME_REVIEW_TITLE}.` : ""}${expressNotice ? ` ${expressNotice}.` : ""} ${standing.label}.${standing.revision ? ` ${standing.revision.label}.` : ""}`}
        accessibilityHint={onRemove ? "Press and hold to remove this listing." : undefined}
        accessibilityActions={onRemove ? [{ name: "remove", label: "Remove this listing" }] : undefined}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "remove") onRemove?.();
        }}
        className="min-w-0 flex-1 flex-row items-start gap-3"
        style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
      >
        <View className="min-w-0 flex-1 gap-1 py-3">
          <HuntedName
            name={listing.name || "Untitled listing"}
            hunt={hunt ?? ""}
            className="text-body font-medium text-text-primary"
            numberOfLines={2}
          />
          <Text className="text-caption text-text-muted" numberOfLines={1}>
            {subcategoryName(catalog, listing.subcategoryCode)}
          </Text>
          <Text className="text-caption text-text-muted" numberOfLines={2}>
            {readyInLine(turnaround, effectiveMinimumTurnaround(listing))}
          </Text>
          {checkTime ? (
            <View className="flex-row">
              <StatusChip tone="warning" icon="triangle-alert" label={PRODUCTION_TIME_REVIEW_TITLE} wrap />
            </View>
          ) : null}
          {expressNotice ? (
            <View className="flex-row">
              <StatusChip tone="warning" icon="triangle-alert" label={expressNotice} wrap />
            </View>
          ) : null}
          <View className="mt-0.5">
            <StandingChips standing={standing} />
          </View>
          {/* The exact step it lacks, or GRIDGO's reason, so the chip is never a dead end. */}
          {caption ? (
            <Text className="text-caption text-text-secondary" numberOfLines={3}>
              {caption}
            </Text>
          ) : null}
        </View>
        <View className="max-w-[42%] shrink-0 items-end gap-0.5 py-3">
          <Text className="text-body font-medium text-text-primary" numberOfLines={1}>
            {hasPriceRange(listing) ? `From ${money}` : money}
          </Text>
          <Text className="text-right text-caption text-text-secondary" numberOfLines={2}>
            {unitLine(listing)}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}
