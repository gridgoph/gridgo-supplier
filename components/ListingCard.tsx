import { Pressable, Text, View } from "react-native";

import { HuntedName } from "@/components/HuntedName";
import { SamplePhoto } from "@/components/SamplePhoto";
import { StatusChip } from "@/components/StatusChip";
import { StandingChips, standingCaption } from "@/components/listing/StandingChips";
import { expressLayoutNotice } from "@/lib/express";
import {
  boardContextFor,
  boardStanding,
  firstPhotoUrl,
  priceLine,
  printerCapLine,
  subcategoryName,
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
  /** Press and hold. Absent while another tile is being removed. */
  onRemove?: () => void;
  /** The hunt this tile came back for, so the matching run can be marked. */
  hunt?: string;
};

/**
 * One sample on the wall.
 *
 * The photo leads because that is what a client picks with, and it sits in its
 * crop-mark frame so the wall reads as print samples rather than a shelf of
 * products. Pressing the photo opens it full screen; the caption under it
 * opens the listing. Under it, the two facts a shop checks when it glances at
 * its own board: what it is called, and what it costs. How fast it goes out
 * lives on the list and inside the listing.
 *
 * Every tile carries its standing chip — Live, Pending review, Needs changes,
 * Hidden by you, Taken down by GRIDGO, Not ready yet or Waiting for shop
 * approval — so a wall of samples still says what GRIDGO
 * decided. The chip sits under the price so a long label wraps the chip row,
 * not the peso line.
 *
 * Removing one is a press and hold rather than a control on every tile. A wall
 * of samples with a bin drawn on each of them stops reading as a wall, and the
 * hold is the gesture a phone already uses for "do something to this one" — so
 * a screen reader is offered the same thing as a named action rather than a
 * gesture it cannot make.
 */
export function ListingCard({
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
  const first = listing.photos[0];
  const cap = printerCapLine(listing);
  const checkTime = listing.productionTimeReview?.required === true;
  const expressNotice = expressLayoutNotice(listing);

  return (
    <View collapsable={false} className="rounded-card border border-outline bg-surface">
      <SamplePhoto
        fileId={first?.fileId}
        url={firstPhotoUrl(listing)}
        altText={first?.altText ?? listing.name}
        emptyLabel="No sample yet"
      />
      <Pressable
        onPress={onPress}
        onLongPress={onRemove}
        accessibilityRole="button"
        accessibilityLabel={`${listing.name || "Untitled listing"}.${checkTime ? ` ${PRODUCTION_TIME_REVIEW_TITLE}.` : ""}${expressNotice ? ` ${expressNotice}.` : ""} ${standing.label}.${standing.revision ? ` ${standing.revision.label}.` : ""}`}
        accessibilityHint={onRemove ? "Press and hold to remove this listing." : undefined}
        accessibilityActions={onRemove ? [{ name: "remove", label: "Remove this listing" }] : undefined}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "remove") onRemove?.();
        }}
        style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
      >
        <View className="gap-1 px-3 pb-3">
          <HuntedName
            name={listing.name || "Untitled listing"}
            hunt={hunt ?? ""}
            className="text-body font-medium text-text-primary"
            numberOfLines={2}
          />
          <Text className="text-caption text-text-muted" numberOfLines={1}>
            {subcategoryName(catalog, listing.subcategoryCode)}
          </Text>
          {cap ? (
            <Text className="text-caption text-text-muted" numberOfLines={1}>
              {cap}
            </Text>
          ) : null}
          {/* The price is the one line a shop checks, so it wraps rather than ending in "…" on a narrow phone. */}
          <Text className="text-body text-text-primary" numberOfLines={2}>
            {priceLine(listing)}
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
          <View className="mt-1">
            <StandingChips standing={standing} />
          </View>
          {/* The exact step it lacks, or GRIDGO's reason, so the chip is never a dead end. */}
          {caption ? (
            <Text className="text-caption text-text-secondary" numberOfLines={3}>
              {caption}
            </Text>
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}
