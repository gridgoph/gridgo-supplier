import { useState } from "react";
import { Text, View } from "react-native";
import { ErrorNotice } from "@/components/ErrorNotice";
import { MoneyField } from "@/components/controls/MoneyField";
import { NoteField } from "@/components/controls/NoteField";
import { RequestReadyTime } from "@/components/controls/RequestReadyTime";
import { SegmentedControl } from "@/components/controls/SegmentedControl";
import { OrderAction } from "@/components/OrderAction";
import { useOfferPreview } from "@/hooks/useOfferPreview";
import type { useNewOrder } from "@/hooks/usePrintRequests";
import { formatDueFull } from "@/lib/dates";
import { formatPhpShort, parseMoney } from "@/lib/money";
import { answerTime, type NewOrder } from "@/lib/newOrders";
import { currentCounter, hasShopPay, priceUnit, type RequestEvent } from "@/lib/printRequests";

// Keep both composers on the request screen through mode changes and failed reads.
export function useTalkDraft() {
  const [mode, setMode] = useState<"message" | "price">("message");
  const [message, setMessage] = useState("");
  const [price, setPrice] = useState("");
  const [ready, setReady] = useState<Date | null>(null);
  const [note, setNote] = useState("");
  return { mode, setMode, message, setMessage, price, setPrice, ready, setReady, note, setNote };
}

function TalkEvent({ event, current }: { event: RequestEvent; current: boolean }) {
  if (event.kind === "message" && event.counterMinor == null) {
    return (
      <View className={event.mine ? "max-w-[90%] self-end rounded-card bg-action-yellow px-4 py-2" : "max-w-[90%] self-start rounded-card bg-surface px-4 py-2"}>
        <Text selectable accessibilityLabel={`${event.mine ? "You" : "Client"}, ${event.text}`}
          className={event.mine ? "text-body text-action-yellow-on" : "text-body text-text-primary"}>{event.text}</Text>
      </View>
    );
  }
  // Counter text includes the client's fee-inclusive ceiling. Only render the
  // server's shop projection, even for offers which are no longer current.
  const title = event.kind === "message" ? current ? "Client’s counter" : "Earlier counter"
    : event.status === "accepted" ? "Accepted offer" : event.status === "open" ? "Your offer · Awaiting client" : "Earlier offer";
  return (
    <View className={current ? "gg-card gap-1 border-order-highlight" : "gg-card gap-1"}>
      <Text className="text-caption text-text-secondary">{title}</Text>
      {hasShopPay(event.shopPayMinor)
        ? <Text className="text-body-lg font-bold text-text-primary">Shop pay {formatPhpShort(event.shopPayMinor)}</Text>
        : <Text className="text-body text-text-secondary">No available price for this proposal.</Text>}
      {event.readyAt ? <Text className="text-body text-text-primary">Ready {formatDueFull(event.readyAt)}</Text> : null}
      {event.kind !== "message" && event.note ? <Text selectable className="text-body text-text-secondary">{event.note}</Text> : null}
    </View>
  );
}

type Props = Pick<ReturnType<typeof useNewOrder>, "busy" | "send"> & {
  data: NewOrder; now: Date; draft: ReturnType<typeof useTalkDraft>;
  offerTime?: string; clearFailure: () => void;
  open: boolean; canOffer: boolean; canCommit: boolean;
};

export function PriceTalk({ data, now, draft, busy, send, open, canOffer, canCommit, offerTime, clearFailure }: Props) {
  const { deal, request: { job, date } } = data;
  const { message, price, note, ready, mode } = draft;
  const unit = job.service.measureUnit ? `per sq ${job.service.measureUnit}` : priceUnit(job);
  const amount = parseMoney(price);
  const rate = amount.ok ? amount.minor : null;
  const last = Date.parse(date + "T23:59:59.999+08:00");
  const validTime = ready && ready.getTime() > now.getTime() && ready.getTime() <= last;
  const counter = currentCounter(deal);
  const counterPay = counter?.shopPayMinor;
  const counterReady = counter?.readyAt;
  const editingPrice = open && canOffer && mode === "price";
  const readyAt = editingPrice && canCommit && validTime ? ready.toISOString() : null;
  const preview = useOfferPreview(deal.id, deal.version, rate, offerTime ? null : readyAt);
  const earliest = offerTime ?? preview.earliestReadyAt;
  const suggested = earliest ? new Date(earliest) : null;
  const usable = suggested && suggested > now && suggested.getTime() <= last && (!ready || suggested > ready);
  function changeReady(value: Date | null) {
    clearFailure();
    draft.setReady(value);
  }
  const total = hasShopPay(preview.pay) ? `You earn ${formatPhpShort(preview.pay)} for this job` : null;
  const accepting = canOffer && !editingPrice && canCommit && deal.fileChecked && counter
    && hasShopPay(counterPay) && counterReady && Date.parse(counterReady) > now.getTime();
  const events = deal.events;
  const discussing = open && deal.status !== "agreed";

  async function sendMessage() {
    if (await send({ action: "message", text: message.trim() })) {
      draft.setMessage(value => value === message ? "" : value);
    }
  }

  async function offer() {
    if (!readyAt || !rate || !total) return;
    const sent = await send({
      action: "offer", unitMinor: rate, readyAt, fileChecked: true, ...(note.trim() ? { note: note.trim() } : {}),
    }, {
      question: "Checked the artwork and ready to offer?",
      consequence: `${total} at ${formatPhpShort(rate)} ${unit}. Ready ${formatDueFull(readyAt)}. This replaces any earlier offer.`,
      confirmLabel: "Send offer", cancelLabel: "Keep editing",
    });
    if (!sent) return;
    draft.setPrice(value => value === price ? "" : value);
    draft.setReady(value => value === ready ? null : value);
    draft.setNote(value => value === note ? "" : value);
    draft.setMode("message");
  }

  return <>
    {discussing ? (
      <View className="gg-card gap-1">
        <Text className="text-body-lg font-bold text-text-primary">{job.service.name}</Text>
        <Text className="text-body font-bold text-order-highlight">{answerTime(deal, now)}</Text>
        <Text className="text-body text-text-secondary">
          {deal.actionBy === "client" ? "Waiting for the client to agree or counter." : "Messages don’t change the deadline."}
        </Text>
      </View>
    ) : null}
    {events.map(event => <TalkEvent key={event.id} event={event} current={counter?.id === event.id} />)}
    {accepting && counter && hasShopPay(counterPay) ? (
      <OrderAction kind="accept" disabled={busy} label={`Accept counter · ${formatPhpShort(counterPay)}`}
        onPress={() => void send({ action: "accept_counter", counterId: counter.id }, {
          question: "Accept this counter?",
          consequence: `You earn ${formatPhpShort(counterPay)}. Ready ${formatDueFull(counterReady)}. Wait for the order in Jobs before printing.`,
          confirmLabel: "Accept counter", cancelLabel: "Keep discussing",
        })} />
    ) : null}
    {open && canOffer ? (
      <SegmentedControl accessibilityLabel="Reply" disabled={busy} value={mode} onChange={draft.setMode}
        options={[{ value: "message", label: "Message" }, { value: "price", label: "Offer price" }]} />
    ) : null}
    {editingPrice ? <>
      <Text className="text-body font-bold text-text-primary">Your price {unit}</Text>
      <MoneyField value={price} onChange={draft.setPrice} editable={!busy} accessibilityLabel="Your unit price" />
      {!amount.ok || rate === 0 ? (
        <Text className="text-body text-error">{amount.ok ? "Enter a price above zero." : amount.error}</Text>
      ) : null}
      {hasShopPay(deal.shopPayMinor) ? (
        <Text className="text-caption text-text-secondary">Current shop pay for this job {formatPhpShort(deal.shopPayMinor)}</Text>
      ) : null}
      <RequestReadyTime minimumDate={now} disabled={busy} value={ready} onChange={changeReady} />
      {ready && !validTime ? <Text className="text-body text-error">Choose a future time by the requested day in Manila.</Text> : null}
      <NoteField value={note} onChange={draft.setNote} placeholder="Add a note (optional)" accessibilityLabel="Offer note" maxLength={300} />
      {!canCommit ? <Text className="text-body text-error">Refresh the order to check the job details first.</Text> : null}
      {suggested && earliest ? (
        <ErrorNotice announce message={`Earliest ready time is ${formatDueFull(earliest)}.${suggested.getTime() > last ? " That’s after the requested date." : ""}`}
          retryLabel="Use this time" onRetry={usable && !busy ? () => changeReady(suggested) : undefined} />
      ) : preview.error ? <ErrorNotice message={preview.error} onRetry={preview.retry} announce /> : (
        <View accessibilityLiveRegion="polite" className="gg-card gap-1">
          <Text className="text-body font-bold text-text-primary">
            {total ?? (preview.loading ? "Checking shop pay…" : "Enter a price and ready time to see what you earn.")}
          </Text>
          {total ? <Text className="text-caption text-text-secondary">Includes finishing and any rush charge.</Text> : null}
        </View>
      )}
      <OrderAction kind="accept" label="Send offer" disabled={busy || !total} onPress={() => void offer()} />
    </> : open ? <>
      <NoteField value={message} onChange={draft.setMessage} placeholder="Write a message" accessibilityLabel="Message to client" maxLength={300} />
      <OrderAction kind={accepting ? "discuss" : "accept"} label="Send message" disabled={busy || !message.trim()} onPress={() => void sendMessage()} />
    </> : null}
  </>;
}
