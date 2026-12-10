import { Text, View } from "react-native";

import { formatPhp } from "@/lib/money";
import {
  reasonLabel,
  unitCountLine,
  type ExpressProduct,
  type PriceDiscussionStatus,
  type PriceOffer,
} from "@/lib/priceDiscussion";

/**
 * The agreed-price card in the Express chat, as the shop that sent it sees it
 * (report 14BC3220, P1-R4 from the other side). The same card the client
 * reads — reason and note, printing old struck through and new, per unit old
 * → new — without the client's buttons, GRIDGO's fee or the client's total:
 * those are the client's money, never the shop's screen. Staff and Managers
 * never see a figure of the shop's money, so for them the card keeps the
 * reason, the note and where it stands, and drops every amount.
 */
export function PriceOfferCard({
  offer,
  product,
  shopName,
  status,
  staff = false,
}: {
  offer: PriceOffer;
  product: ExpressProduct | null;
  shopName: string;
  status: PriceDiscussionStatus | null;
  staff?: boolean;
}) {
  const reason = reasonLabel(offer.reason);
  const count = unitCountLine(product);
  const unit = product?.unit ?? "page";
  const { oldPrice, newPrice } = offer;
  // An Ask price card has no earlier price, and its per-unit figure averages
  // several rates, so it shows the new printing price alone.
  const perUnit =
    oldPrice?.perUnitMinor != null && newPrice.perUnitMinor != null
      ? `${formatPhp(oldPrice.perUnitMinor)} → ${formatPhp(newPrice.perUnitMinor)} per ${unit}`
      : null;
  return (
    <View className="gap-2 rounded-card border-2 border-action-yellow bg-action-yellow-soft p-4" testID="price-offer-card">
      <Text className="text-overline text-text-primary">
        {offer.source === "ask_price" ? `PRICE FROM ${shopName.toUpperCase()}` : `NEW PRICE FROM ${shopName.toUpperCase()}`}
      </Text>
      {reason || offer.note ? (
        <Text className="text-body text-text-primary">
          {reason ? <Text className="font-bold">{`${reason}.`}</Text> : null}
          {offer.note ? `${reason ? " " : ""}“${offer.note}”` : null}
        </Text>
      ) : null}
      {staff ? null : (
        <View className="flex-row items-start justify-between gap-3">
          <Text className="text-body-lg text-text-primary">{count ? `Printing · ${count}` : "Printing"}</Text>
          <View className="flex-row items-baseline gap-2">
            {oldPrice ? (
              <Text
                className="text-body text-text-muted"
                style={{ textDecorationLine: "line-through" }}
                accessibilityLabel={`was ${formatPhp(oldPrice.printingMinor)}`}
              >
                {formatPhp(oldPrice.printingMinor)}
              </Text>
            ) : null}
            <Text className="text-body-lg font-bold text-text-primary" testID="price-offer-new">
              {formatPhp(newPrice.printingMinor)}
            </Text>
          </View>
        </View>
      )}
      {perUnit && !staff ? <Text className="text-body text-text-muted">{perUnit}</Text> : null}
      <View className="gg-divider" />
      <Text className="text-body text-text-secondary" testID="price-offer-status">
        {STATUS_LINE[status ?? "price_sent"] ?? STATUS_LINE.price_sent}
      </Text>
    </View>
  );
}

const STATUS_LINE: Partial<Record<PriceDiscussionStatus, string>> = {
  price_sent: "Sent. Waiting for the client to agree.",
  agreed: "The client agreed.",
  disagreed: "The client did not agree.",
  timed_out: "The client did not answer in time.",
  declined: "You declined the job.",
  cancelled: "The client cancelled.",
  // A lower price replaced this card: it applied at once and the card can no longer be agreed.
  lowered: "You lowered the price instead. No need for the client to agree.",
};
