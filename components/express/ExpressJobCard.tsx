import { Text, View } from "react-native";
import { Pressable } from "@/components/Pressable";
import { router } from "expo-router";
import { Printer, Zap } from "lucide-react-native";

import { RESEND_TITLE, ResentOfferArtwork } from "@/components/express/ExpressArtwork";
import { FileReplacementPanel } from "@/components/express/FileReplacementPanel";
import { CountdownPill } from "@/components/express/CountdownPill";
import { DesignLinkChip } from "@/components/DesignLinks";
import { GroupOrderChip } from "@/components/GroupOrderChip";
import { OnTheWayCard } from "@/components/express/OnTheWayCard";
import { VoucherCashBlockedNotice } from "@/components/express/VoucherCashBlockedNotice";
import { VOUCHER_CASH_BLOCKED_CHIP, voucherCashBlocked } from "@/lib/voucherCashBlocked";
import { OrderReference } from "@/components/OrderReference";
import { PrimaryButton } from "@/components/PrimaryButton";
import { ReadyWaitsOnPayment } from "@/components/express/ReadyWaitsOnPayment";
import { SecondaryButton } from "@/components/SecondaryButton";
import { StatusChip } from "@/components/StatusChip";
import { useExpressCard } from "@/hooks/useExpressCard";
import { useNow } from "@/hooks/useNow";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import { acceptWindow, acceptWindowTickMs, formatCountdown } from "@/lib/acceptWindow";
import { clientChatOf } from "@/lib/clientChat";
import { canGiveBack, giveBackLine, giveBackWindow } from "@/lib/homePrinter";
import { orderDesignLinks } from "@/lib/designLink";
import { expressGroup, fileReplacement, pinHandover, replacementStatus, unpaidReplacementOutcome } from "@/lib/expressOrder";
import { presentJobStatus } from "@/lib/jobState";
import { isDiscussing, priceDiscussionOf } from "@/lib/priceDiscussion";
import { ASK_PRICE_UNPAID_LINE, isAskPriceJob, isAwaitingPrices } from "@/lib/askPrice";
import { expressAlertHref } from "@/lib/expressAlert";
import { counterWorkLine, expressDueLine, expressStage, fulfilmentLine, paymentLine, paymentLineBeside, settingsLine, workLine } from "@/lib/todo";
import { useHomePrinter } from "@/store/homePrinter";

type Props = {
  job: api.Order;
  reload: () => Promise<unknown>;
  /** Staff take the job for the shop; what it pays is the Owner's. */
  staff: boolean;
};

/**
 * An Express job at the top of To do (gridgo-supplier#269).
 *
 * New: the clock, what it is, who collects it, how the client paid, what the
 * shop earns, and one big Accept — tap one. Details and "Can't do it" are
 * links, because neither is how most of these end.
 *
 * Once paid, the shop starts printing before opening the production file.
 * The ready step and the client's code follow on the printed job.
 *
 * Raised off the floor with a charcoal edge rather than painted yellow: the
 * yellow is the Accept, and a yellow card would leave it nothing to be.
 */
export function ExpressJobCard({ job, reload, staff }: Props) {
  const colors = useThemeColors();
  const stage = expressStage(job);
  const card = useExpressCard(job, reload);
  const now = useNow(acceptWindowTickMs(acceptWindow(job)));
  const window = acceptWindow(job, now);
  const offer = stage === "offer";
  const awaitingPayment = stage === "awaiting_payment";
  const awaitingStatus = awaitingPayment ? presentJobStatus(job) : null;
  const clientChat = awaitingPayment ? clientChatOf(job) : null;
  const expired = card.expired || window.kind === "expired";
  const due = expressDueLine(job, now);
  const settings = settingsLine(job);
  // A home printer can hand an accepted job on (gridgo-api#412 §9); the line says when it is free.
  const home = useHomePrinter((s) => Boolean(s.home));
  const givable = home && !offer && canGiveBack(job);
  const giveBack = giveBackWindow(job, now);
  const group = expressGroup(job);
  const hasDesignLinks = orderDesignLinks(job).length > 0;
  // Discuss price holds the minute (report 14BC3220): the card leads back to the chat, not to an Accept GRIDGO would refuse.
  const discussion = offer ? priceDiscussionOf(job) : null;
  const discussing = isDiscussing(discussion);
  const askJob = offer && isAskPriceJob(job);
  // Nothing is paid on an Ask price offer until the client agrees the shop's price.
  const paid =
    askJob && discussion?.status !== "agreed"
      ? ASK_PRICE_UNPAID_LINE
      : awaitingStatus
        ? paymentLineBeside(job, awaitingStatus.label)
        : paymentLine(job);
  // The job's own price is unset while an Ask price is being agreed: the shop's offer is what it earns.
  const price = askJob ? discussion?.offer?.newPrice.printingMinor ?? null : job.supplierPriceMinor;
  // Ask price (gridgo-api#530): no listed price yet, so the minute is for naming one, not for Accept.
  const asking = offer && isAwaitingPrices(job);

  const details = () => router.push({ pathname: "/job/[id]", params: { id: job.id } });

  // A replacement under review or on hold keeps the job's identity; only its actions stop.
  const stopped = replacementStatus(fileReplacement(job));

  // A voucher order that cannot be paid in cash: GRIDGO's message, and nothing to hand over or collect.
  const blocked = voucherCashBlocked(job);
  if (blocked) {
    return (
      <View className="gap-4 rounded-card border-2 border-accent bg-surface-high p-4" testID="express-blocked-card">
        <View className="flex-row flex-wrap items-center gap-2">
          <StatusChip tone="warning" icon="triangle-alert" label={VOUCHER_CASH_BLOCKED_CHIP} />
          <OrderReference id={job.id} />
        </View>
        <VoucherCashBlockedNotice blocked={blocked} />
        <TextLink label="Details" onPress={details} />
      </View>
    );
  }

  // The client tapped I'm on my way (report 83C6494A): who, how far, what to collect, and the hand-over.
  const coming = stage === "counter" ? pinHandover(job) : null;
  if (coming?.onTheWay) {
    return (
      <View className="gap-4 rounded-card border-2 border-accent bg-surface-high p-4" testID="express-coming-card">
        <FileReplacementPanel job={job} reload={reload} />
        <OnTheWayCard handover={coming} work={counterWorkLine(job)} />
        <PrimaryButton
          label="Hand over"
          onPress={() => router.push({ pathname: "/job/[id]/counter-code", params: { id: job.id } })}
          testID="express-card-hand-over"
        />
        <TextLink label="Details" onPress={details} />
      </View>
    );
  }

  return (
    <View
      className="gap-4 rounded-card border-2 border-accent bg-surface-high p-4"
      testID={offer ? "express-offer-card" : awaitingPayment ? "express-awaiting-payment-card" : "express-working-card"}
    >
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        {offer ? (
          <View className="flex-row items-center gap-1.5 rounded-pill bg-accent px-3 py-1">
            <Zap size={13} color={colors.accentOn} strokeWidth={2.25} />
            <Text className="text-caption font-medium text-accent-on">{unpaidReplacementOutcome(job) ? RESEND_TITLE : "New Express job"}</Text>
          </View>
        ) : (
          <View className="max-w-full flex-row flex-wrap items-center gap-2">
            {stopped ? (
              <StatusChip {...stopped} />
            ) : awaitingStatus ? (
              <StatusChip {...awaitingStatus} />
            ) : (
              <StatusChip tone="success" icon="circle-check" label="Accepted" />
            )}
            <OrderReference id={job.id} />
          </View>
        )}
        {discussing && discussion?.deadlineAt ? (
          <CountdownPill
            deadlineAt={discussion.deadlineAt}
            purpose="left to agree a price"
            onExpire={() => void reload()}
            testID="express-card-discussion-clock"
          />
        ) : offer && !expired && (window.kind === "running" || window.kind === "spans_closed") ? (
          <Text
            className={
              window.kind === "running" && window.closing
                ? "text-h3 text-error"
                : "text-h3 text-text-primary"
            }
            style={{ fontVariant: ["tabular-nums"] }}
            accessibilityRole="timer"
            accessibilityLabel={`${formatCountdown(window.deadlineAt.getTime() - now.getTime())} left to accept`}
            testID="express-card-clock"
          >
            {formatCountdown(window.deadlineAt.getTime() - now.getTime())} left
          </Text>
        ) : !offer && due ? (
          <Text className="text-caption text-text-muted">{due}</Text>
        ) : null}
      </View>

      <View className="flex-row items-start gap-3">
        <View className="min-w-0 flex-1 gap-1">
          <Text className="text-h2 text-text-primary" testID="express-card-work">
            {workLine(job)}
          </Text>
          {settings ? <Text className="text-body text-text-secondary">{settings}</Text> : null}
          <Text className="text-body text-text-secondary" testID="express-card-meta">
            {[fulfilmentLine(job), paid].filter(Boolean).join(" · ")}
          </Text>
          {group || hasDesignLinks ? (
            <View className="mt-1 flex-row flex-wrap gap-2">
              {group ? <GroupOrderChip group={group} /> : null}
              {hasDesignLinks ? <DesignLinkChip /> : null}
            </View>
          ) : null}
        </View>
        {offer && !staff && price != null && price > 0 && !asking ? (
          <View className="items-end" testID="express-card-earn">
            <Text className="text-caption text-text-muted">You earn</Text>
            <Text className="text-h2 text-text-primary">{api.formatPhp(price)}</Text>
          </View>
        ) : null}
      </View>

      <FileReplacementPanel job={job} reload={reload} inCard />
      {offer && !expired ? <ResentOfferArtwork order={job} /> : null}

      {stopped ? null : discussing ? (
        <View className="gap-3" testID="express-card-discussing">
          <Text className="text-body text-text-secondary">Discussing price with the client. Your clock is paused.</Text>
          <PrimaryButton
            label="Open chat"
            onPress={() => router.push({ pathname: "/job/[id]/client-messages", params: { id: job.id } })}
            testID="express-card-open-chat"
          />
          <TextLink label="Details" onPress={details} />
        </View>
      ) : offer && expired ? (
        <Text className="text-body text-text-secondary" testID="express-card-expired">
          Time&apos;s up. {unpaidReplacementOutcome(job) ?? "GRIDGO sent it to the next shop."}
        </Text>
      ) : asking ? (
        <View className="gap-3" testID="express-card-ask-price">
          <Text className="text-body text-text-secondary">
            {staff
              ? "A client asked your shop. Only the shop owner can set prices."
              : "A client asked your shop. Set your prices to take this job."}
          </Text>
          {staff ? null : (
            <PrimaryButton
              label="Set your prices"
              onPress={() => router.push(expressAlertHref(job.id))}
              testID="express-card-set-prices"
            />
          )}
          <TextLink label="Details" onPress={details} />
        </View>
      ) : offer ? (
        <View className="gap-3">
          <PrimaryButton
            label={card.busy === "accept" ? "Accepting…" : "Accept"}
            hint="Dawata"
            disabled={card.busy != null}
            onPress={() => void card.accept()}
            testID="express-card-accept"
          />
          <View className="flex-row items-center justify-between">
            <TextLink label="Details" onPress={details} />
            <TextLink
              label="Can't do it"
              onPress={() => router.push({ pathname: "/job/[id]/decline", params: { id: job.id } })}
            />
          </View>
        </View>
      ) : awaitingPayment ? (
        <View className="gap-3" testID="express-card-awaiting-payment">
          <Text className="text-body text-text-secondary">
            {job.state === "initial_payment_review"
              ? "GRIDGO is checking the client's payment. Do not start printing yet."
              : "Waiting for the client to pay. Do not start printing yet."}
          </Text>
          {clientChat?.status !== "unavailable" ? (
            <SecondaryButton
              label="Open chat"
              onPress={() => router.push({ pathname: "/job/[id]/client-messages", params: { id: job.id } })}
              testID="express-card-open-chat"
            />
          ) : null}
        </View>
      ) : job.state === "payment_authorized" ? (
        <PrimaryButton label="Print" onPress={() => router.push({ pathname: "/job/[id]/print", params: { id: job.id } })} />
      ) : (
        <View className="flex-row gap-3">
          <Pressable
            onPress={() => router.push({ pathname: "/job/[id]/print", params: { id: job.id } })}
            accessibilityRole="button"
            accessibilityLabel="Print"
            className="gg-btn-secondary h-auto min-h-14 flex-1"
            style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
          >
            <Printer size={18} color={colors.textPrimary} strokeWidth={2} />
            <Text className="text-button text-text-primary">Print</Text>
          </Pressable>
          <View className="flex-[2]">
            <PrimaryButton
              label={card.busy === "ready" ? "Saving…" : "It's ready"}
              hint="Andam na"
              disabled={card.busy != null}
              onPress={() => void card.ready()}
              testID="express-card-ready"
            />
          </View>
        </View>
      )}

      {!stopped && !discussing && stage === "working" && job.state !== "payment_authorized" && card.paymentWait ? (
        <ReadyWaitsOnPayment wait={card.paymentWait} busy={card.busy === "ready"} onCheckAgain={() => void card.ready()} />
      ) : null}

      {card.error ? (
        <Text className="text-body text-error" accessibilityRole="alert">
          {card.error}
        </Text>
      ) : null}

      {!offer && givable && !stopped ? (
        <View className="flex-row items-center justify-between gap-3">
          <TextLink label="Details" onPress={details} />
          <View className="items-end">
            <TextLink
              label="Give it back"
              onPress={() => router.push({ pathname: "/job/[id]/give-back", params: { id: job.id } })}
            />
            <Text className="text-caption text-text-muted" testID="express-card-give-back">
              {giveBackLine(giveBack)}
            </Text>
          </View>
        </View>
      ) : !offer ? (
        <TextLink label="Details" onPress={details} />
      ) : null}
    </View>
  );
}

function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      hitSlop={8}
      className="gg-touch justify-center"
      style={({ pressed }) => (pressed ? { opacity: 0.6 } : undefined)}
    >
      <Text className="text-body font-medium text-text-primary underline">{label}</Text>
    </Pressable>
  );
}
