import { ChevronDown } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import Animated, { FadeIn, LinearTransition, useReducedMotion } from "react-native-reanimated";

import { ApprovalProofPanel } from "@/components/ApprovalProofPanel";
import { ArtworkPanel } from "@/components/ArtworkPanel";
import { CountLedger } from "@/components/CounterCheckPanel";
import { ColourPricingSpec } from "@/components/ColourPricingSpec";
import { CoverSpineSpec } from "@/components/CoverSpineSpec";
import { ExactColoursSpec } from "@/components/ExactColoursSpec";
import { ItemNote } from "@/components/ItemNote";
import { PrintLayoutSpec } from "@/components/PrintLayoutSpec";
import { JobTimeline } from "@/components/JobTimeline";
import { MilestoneList } from "@/components/MilestoneList";
import { OrderActionList } from "@/components/OrderActionList";
import { ProgressPhotoStrip } from "@/components/ProgressPhotoStrip";
import { SettlementPayoutList } from "@/components/SettlementPayoutList";
import { SpecRow } from "@/components/SpecRow";
import { StatusChip } from "@/components/StatusChip";
import { motion } from "@/constants/theme";
import { useThemeColors } from "@/hooks/useTheme";
import { formatPhp, type Order } from "@/lib/api";
import { formatDeadlineFull, formatTimelineAt } from "@/lib/dates";
import { custodyForOrder } from "@/lib/handoff";
import { presentTimelineState } from "@/lib/jobState";
import { orderActionRows } from "@/lib/shopTeam";
import { handoverFlowOf } from "@/lib/shopHandover";
import { earningsSplit, milestoneViews, payoutPlanCopy, settlementPayoutViews } from "@/lib/milestones";
import { unreleasedMinor } from "@/lib/payout";
import {
  DEFAULT_BRIEF_SECTIONS,
  distanceLabel,
  jobBriefSections,
  jobDetailsOf,
  NOT_SPECIFIED,
  type JobBriefSectionId,
} from "@/lib/jobBrief";
import { showsAttachmentList } from "@/lib/artworkAttachments";
import { colourLines } from "@/lib/colourPricing";
import { itemMemberName } from "@/lib/expressOrder";
import { orderArtwork } from "@/lib/orderArtwork";
import { counterCheck } from "@/lib/pickupCheck";
import { progressPhotoViews } from "@/lib/productionPhoto";
import { orderProductionItems, productListingDescription, productionSpecRows, readProductSelection, specName } from "@/lib/productionSpecs";
import { VOUCHER_CASH_EARNINGS_LINE, VOUCHER_CASH_ON_HOLD, voucherCashBlocked } from "@/lib/voucherCashBlocked";

type Props = {
  order: Order;
  /** Which rows to draw, in order. The default is the offer as a shop weighs it. */
  sections?: JobBriefSectionId[];
  /** The row that starts open. `null` starts the docket fully folded. */
  defaultOpen?: JobBriefSectionId | null;
  /** Bumped by pull-to-refresh so filed proof photographs are asked for again. */
  proofReloadVersion?: number;
  /** Drawn at the foot of the Pickup row: the rider on the way and the chat with them. */
  handoffExtra?: ReactNode;
  /** GRIDGO's dispatch is closed, so the Pickup row must not say riders were told. */
  dispatchClosed?: boolean;
  /** Opens the proof screen for one payout part, from the Earnings row. */
  onAddProof?: (code: string) => void;
};

/**
 * The job docket: the whole offer as a stack of rows, each stating its own
 * facts while closed and opening on its own to show the detail.
 *
 * One row is open at a time. That is what keeps the screen short — the
 * artwork, the reference picture and the specification each want a screen of
 * their own, and stacked flat they pushed the decision three screens down.
 * Folded, every row still reads: the count of print files, the date the shop
 * is held to, the price. A shop that opens nothing has still read the offer.
 *
 * The rows are not numbered. Nothing here is a sequence — a shop reads the
 * artwork before the price or after it, as it likes.
 *
 * Opening is the one motion: the docket re-lays itself over the standard
 * transition and the detail fades in. With reduced motion on, the row simply
 * appears. The chevron says which row is open; it turns, but the open state is
 * also carried by the detail being there and by `accessibilityState`.
 */
export function JobBrief({
  order,
  sections = DEFAULT_BRIEF_SECTIONS,
  defaultOpen = "make",
  proofReloadVersion = 0,
  handoffExtra = null,
  dispatchClosed = false,
  onAddProof,
}: Props) {
  const colors = useThemeColors();
  const reduceMotion = useReducedMotion();
  const rows = jobBriefSections(order, sections);
  const [open, setOpen] = useState<JobBriefSectionId | null>(() =>
    rows.some((row) => row.id === defaultOpen && !row.empty) ? defaultOpen : null,
  );

  const layout = reduceMotion ? undefined : LinearTransition.duration(motion.base);
  const entering = reduceMotion ? undefined : FadeIn.duration(motion.fast);

  return (
    <Animated.View layout={layout} className="gg-card-flush" testID="job-brief">
      {rows.map((row, index) => {
        const expanded = open === row.id;
        return (
          <View key={row.id} className={index === 0 ? undefined : "border-t border-outline-subtle"}>
            <Pressable
              onPress={() => setOpen(expanded ? null : row.id)}
              disabled={row.empty}
              accessibilityRole="button"
              accessibilityState={{ expanded, disabled: Boolean(row.empty) }}
              accessibilityLabel={`${row.title}, ${row.summary}`}
              accessibilityHint={row.empty ? undefined : expanded ? "Closes this part" : "Opens this part"}
              className="gg-touch flex-row items-center gap-3 px-4 py-3"
            >
              {({ pressed }) => (
                <>
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text className="text-body font-medium text-text-primary">{row.title}</Text>
                    <Text
                      numberOfLines={row.empty ? undefined : 1}
                      className={row.empty ? "text-body text-text-muted" : "text-body text-text-secondary"}
                    >
                      {row.summary}
                    </Text>
                  </View>
                  {row.empty ? null : (
                    // Turning the chevron is a runtime transform, which is on the
                    // style exception list; the class list stays static.
                    <View style={{ transform: [{ rotate: expanded ? "180deg" : "0deg" }] }}>
                      <ChevronDown size={18} color={colors.textMuted} strokeWidth={2} />
                    </View>
                  )}
                  {pressed ? <View className="gg-pressed absolute inset-0" /> : null}
                </>
              )}
            </Pressable>

            {expanded ? (
              <Animated.View entering={entering} className="px-4 pb-4" testID={`job-brief-${row.id}`}>
                <SectionBody
                  id={row.id}
                  order={order}
                  proofReloadVersion={proofReloadVersion}
                  handoffExtra={handoffExtra}
                  dispatchClosed={dispatchClosed}
                  onAddProof={onAddProof}
                />
              </Animated.View>
            ) : null}
          </View>
        );
      })}
    </Animated.View>
  );
}

/** The detail behind one row. Each body is the same component the workspace already draws. */
function SectionBody({
  id,
  order,
  proofReloadVersion,
  handoffExtra,
  dispatchClosed,
  onAddProof,
}: {
  id: JobBriefSectionId;
  order: Order;
  proofReloadVersion: number;
  handoffExtra: ReactNode;
  dispatchClosed: boolean;
  onAddProof?: (code: string) => void;
}) {
  switch (id) {
    case "make": {
      const items = orderProductionItems(order);
      const details = jobDetailsOf(order);
      const colour = colourLines(order);
      return (
        <View className="gap-3">
          {items.map((item) => {
            const selection = readProductSelection(item);
            const itemTitle = selection?.name || item.itemName;
            const listingDescription = productListingDescription(item);
            const rawRows = productionSpecRows(item);
            const rows = items.length > 1
              ? rawRows.filter((row) => !(row.label === "Product" && row.value === itemTitle))
              : rawRows;
            // GRIDGO names the material even where the line's own spec did not;
            // a line with none says so rather than leaving the row out.
            // Preview products carry their own confirmed selection, so do not
            // invent a "Material: Not specified" row when the product has none.
            const material =
              !selection && details && !rows.some((row) => /^materials?$/i.test(row.label))
                ? (items.length === 1 ? details.material : NOT_SPECIFIED)
                : null;
            return (
              <View key={item.id}>
                {items.length > 1 ? (
                  <Text className="pt-1 text-body font-medium text-text-primary">
                    {itemTitle}
                    {itemMemberName(item) ? (
                      <Text className="text-body text-text-muted">{` · For ${itemMemberName(item)}`}</Text>
                    ) : null}
                  </Text>
                ) : null}
                {rows.map((spec, index) => (
                  <SpecRow
                    key={`${item.id}:${spec.label}:${index}`}
                    label={spec.label}
                    value={spec.value}
                    muted={spec.value === NOT_SPECIFIED}
                  />
                ))}
                {material ? <SpecRow label="Material" value={specName(material)} muted={material === NOT_SPECIFIED} /> : null}
                {listingDescription ? (
                  <View className="mt-2 gap-0.5 rounded-field bg-surface-variant px-3 py-2" testID="listing-description">
                    <Text className="text-caption font-medium text-text-muted">Listing description</Text>
                    <Text className="text-body text-text-secondary">{listingDescription}</Text>
                  </View>
                ) : null}
                <PrintLayoutSpec item={item} />
                <CoverSpineSpec item={item} />
                {colour
                  .filter((line) => line.item.id === item.id)
                  .map((line) => (
                    <ColourPricingSpec key={line.item.id} line={line} />
                  ))}
                <ExactColoursSpec item={item} />
                <ItemNote item={item} />
              </View>
            );
          })}
        </View>
      );
    }
    case "artwork":
      return (
        <View className="gap-2">
          {/* A link-only job gets its own plain sentence from the panel instead. */}
          {showsAttachmentList(order) ? (
            <Text className="text-caption text-text-muted">
              Every file and design link the client sent, in their order. Tap one to open it at full size.
            </Text>
          ) : orderArtwork(order).some((file) => file.kind === "artwork") ? (
            <Text className="text-caption text-text-muted">
              The files you print from, as the client approved them. Open one to check it at full size.
            </Text>
          ) : null}
          <ArtworkPanel order={order} kinds={["artwork"]} />
        </View>
      );
    case "mockup":
      return (
        <View className="gap-2">
          <Text className="text-caption text-text-muted">
            The client&apos;s picture of the finished piece. A visual mockup, not a print-ready proof.
          </Text>
          <ArtworkPanel order={order} kinds={["mockup"]} />
        </View>
      );
    case "delivery": {
      const distance = distanceLabel(order.deliveryDistanceMeters);
      const details = jobDetailsOf(order);
      // The shop's own date only: without it the row says so, never the client's.
      return (
        <View>
          {order.readyBy ? (
            <SpecRow label="Have it ready by" value={formatDeadlineFull(order.readyBy)} />
          ) : (
            <SpecRow label="Have it ready by" value={NOT_SPECIFIED} muted />
          )}
          {details ? (
            <SpecRow label="Zone" value={details.zone} muted={details.zone === NOT_SPECIFIED} />
          ) : null}
          <SpecRow label="Deliver to" value={order.address || "—"} />
          {distance ? <SpecRow label="Distance" value={distance} /> : null}
          <Text className="pt-3 text-caption text-text-muted">
            A GRIDGO rider collects it from your counter. You do not deliver it yourself.
          </Text>
        </View>
      );
    }
    case "earnings": {
      /*
        Once GRIDGO has split the price into its parts, the row is about
        where each part has got to. The amounts are the shop's own earnings —
        the client's total, the delivery fee and GRIDGO's commission are
        somebody else's money and none of them belong on a supplier's screen.
      */
      const milestones = milestoneViews(order);
      const settlementPayouts = settlementPayoutViews(order);
      /*
        A voucher order that cannot be paid in cash: GRIDGO closes it. Its
        milestones promise money after a rider's delivery evidence for a job
        no rider and no client will collect, so the row says it is on hold.
      */
      if (voucherCashBlocked(order)) {
        const total = earningsSplit(order).totalMinor;
        const amount = total > 0 ? total : order.supplierPriceMinor;
        return (
          <View className="gap-1" testID="earnings-cash-blocked">
            <Text className="text-caption text-text-muted">{VOUCHER_CASH_ON_HOLD}</Text>
            {amount != null ? <Text className="text-h2 text-text-primary">{formatPhp(amount)}</Text> : null}
            <Text className="text-body text-text-secondary">{VOUCHER_CASH_EARNINGS_LINE}</Text>
          </View>
        );
      }
      if (milestones.length || settlementPayouts.length) {
        const split = earningsSplit(order);
        return (
          <View className="gap-4">
            <View className="flex-row items-end justify-between gap-3">
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-caption text-text-muted">
                  {split.releasedMinor > 0 ? "Released so far" : "Still to come"}
                </Text>
                <Text className="text-h2 text-text-primary">
                  {formatPhp(split.releasedMinor > 0 ? split.releasedMinor : unreleasedMinor(split))}
                </Text>
              </View>
              <Text className="text-caption text-text-muted">
                of {formatPhp(split.totalMinor)}
                {split.supersededMinor > 0 ? " agreed" : ""}
              </Text>
            </View>
            {/*
              After a refund settlement the total is what the shop keeps, not
              its original price, so the original is named once beside it.
            */}
            {split.supersededMinor > 0 ? (
              <Text className="text-caption text-text-muted">
                Agreed in the refund settlement, out of your original{" "}
                {formatPhp(milestones.reduce((sum, stage) => sum + stage.amountMinor, 0))}.
              </Text>
            ) : null}
            {/* The parts are net of a late-production deduction; say so beside the total. */}
            {split.lateDeductionMinor > 0 ? (
              <Text className="text-caption text-text-muted">
                After {formatPhp(split.lateDeductionMinor)} came off for late production, out of your
                original {formatPhp(split.totalMinor + split.lateDeductionMinor)}.
              </Text>
            ) : null}
            <View className="gg-divider" />
            <MilestoneList
              milestones={milestones}
              showDetail
              proofReloadVersion={proofReloadVersion}
              onAddProof={onAddProof}
            />
            <SettlementPayoutList payouts={settlementPayouts} showDetail />
          </View>
        );
      }
      return (
        <View className="gap-3">
          <View className="gap-0.5">
            <Text className="text-caption text-text-muted">Your price, from your own board</Text>
            <Text className="text-h2 text-text-primary">
              {order.supplierPriceMinor != null ? formatPhp(order.supplierPriceMinor) : "—"}
            </Text>
          </View>
          <Text className="text-body text-text-secondary">
            GRIDGO&apos;s charge and the delivery fee sit on top of this to reach what the client
            paid — neither comes out of it.
          </Text>
          <View className="gap-1">
            <Text className="text-body font-medium text-text-primary">How it reaches you</Text>
            <Text className="text-body text-text-secondary">
              {payoutPlanCopy(order).howItReachesYou}
            </Text>
          </View>
        </View>
      );
    }
    case "approval":
      return <ApprovalProofPanel orderId={order.id} reloadVersion={proofReloadVersion} />;
    case "progress":
      return (
        <View className="gap-2">
          <ProgressPhotoStrip photos={progressPhotoViews(order)} />
          <Text className="text-caption text-text-muted">
            The client sees these on their order. Tap one to see it full size.
          </Text>
        </View>
      );
    case "handoff": {
      const custody = custodyForOrder(order, { dispatchClosed });
      // Once the rider has taken it, the check it passed is the handoff's record.
      const check = counterCheck(order);
      return (
        <View className="gap-2">
          <View className="flex-row">
            <StatusChip tone={custody.tone} label={custody.label} icon={custody.icon} />
          </View>
          <Text className="text-body text-text-secondary">{custody.detail}</Text>
          {check?.stage === "passed" ? (
            <View className="gap-3 pt-2">
              <Text className="text-body text-text-secondary">
                {check.headline} at the counter
                {check.checkedAt ? ` on ${formatTimelineAt(check.checkedAt)}` : ""}.{" "}
                {check.detail}
              </Text>
              <CountLedger counts={check.counts} label="Counted at the counter" compact />
            </View>
          ) : null}
          {handoffExtra ? <View className="gap-3 pt-2">{handoffExtra}</View> : null}
        </View>
      );
    }
    case "history": {
      const flow = handoverFlowOf(order);
      const actionRows = orderActionRows(order.actions, order.timeline, (state) => presentTimelineState(state, flow));
      return (
        <View className="gap-4">
          {order.timeline.length || !actionRows.length ? (
            <JobTimeline timeline={order.timeline} actions={order.actions} flow={flow} />
          ) : null}
          <OrderActionList rows={actionRows} />
        </View>
      );
    }
  }
}
