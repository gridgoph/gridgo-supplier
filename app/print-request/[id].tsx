import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { RefreshControl, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { RequestReadyTime } from "@/components/controls/RequestReadyTime";
import { MoneyField } from "@/components/controls/MoneyField";
import { NoteField } from "@/components/controls/NoteField";
import { SegmentedControl } from "@/components/controls/SegmentedControl";
import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { FormScrollView } from "@/components/FormScrollView";
import { PrimaryButton } from "@/components/PrimaryButton";
import { Discussion, RequestFiles, ShopPay } from "@/components/PrintRequestDetails";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { StatusChip } from "@/components/StatusChip";
import { useServerNow } from "@/hooks/useNow";
import { usePrintRequest } from "@/hooks/usePrintRequests";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { formatDueFull } from "@/lib/dates";
import { formatPhp } from "@/lib/money";
import { currentCounter, expiryLabel, hasShopPay, offerPrice, offerReply, priceUnit, requestDay, requestState, unpricedCounter } from "@/lib/printRequests";
import { specName } from "@/lib/productionSpecs";
import { serverNow } from "@/lib/serverClock";

export default function PrintRequestScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return typeof id === "string" && id ? <Request key={id} id={id} /> : <Redirect href="/(tabs)/home" />;
}

type Mode = "message" | "offer" | "schedule";
const modes = [
  { value: "message", label: "Message" },
  { value: "offer", label: "Price" },
  { value: "schedule", label: "Schedule" },
] as const;

function Request({ id }: { id: string }) {
  const insets = useSafeAreaInsets();
  const { data, missing, error, refresh, send, busy, failure } = usePrintRequest(id);
  const now = useServerNow(data ? 1000 : null);
  const pull = usePullToRefresh(refresh);
  const [mode, setMode] = useState<Mode>("message");
  const [message, setMessage] = useState("");
  const [note, setNote] = useState("");
  const [price, setPrice] = useState("");
  const [ready, setReady] = useState<Date | null>(null);

  if (missing) return <Redirect href="/(tabs)/home" />;
  if (!data) return (
    <View className="gg-screen gg-page pt-4">
      {error ? <ErrorNotice message={error} onRetry={() => void refresh()} /> : <SkeletonBlock className="h-56 w-full rounded-card" />}
    </View>
  );

  const { deal, request } = data;
  const { job, date, fulfillmentMode } = request;
  const state = requestState(deal, now);
  if (state === "expired" || state === "closed" || state === "ordered") {
    return (
      <View className="gg-screen gg-page pt-4">
        <EmptyState
          title={state === "ordered" ? "Order placed" : state === "expired" ? "Request expired" : "Request closed"}
          body={state === "ordered" ? "Wait for it to appear in Jobs before printing." : "If the client sent a new request, check its files again."}
          actionLabel={state === "ordered" ? "Back to Jobs" : "See print requests"}
          onAction={() => router.replace(state === "ordered" ? "/(tabs)/home" : "/print-requests")}
        />
      </View>
    );
  }

  const editable = state !== "agreed";
  const fixed = deal.priceMode === "fixed";
  const quote = editable && deal.fileChecked && mode !== "message" ? mode : null;
  const unit = priceUnit(job);
  const amount = offerPrice(quote === "offer" ? price : "");
  const future = ready && ready.getTime() > now.getTime();
  const hasOffer = deal.events.some((event) => event.kind !== "message");
  const selections = job.service.controls.map((control) =>
    control.options.find((option) => option.id === job.specs[control.key])?.label,
  );
  const reviewable = job.files.length > 0 && selections.length > 0 && selections.every(Boolean);
  const counter = currentCounter(deal) ?? unpricedCounter(deal);
  const canAccept = counter && counter.id === deal.currentCounterId && reviewable && deal.fileChecked && hasShopPay(counter.shopPayMinor)
    && counter.readyAt && Number.isFinite(Date.parse(counter.readyAt));
  const AcceptButton = quote || message.trim() ? SecondaryButton : PrimaryButton;

  async function sendOffer() {
    if (!quote || !ready) return;
    const { reply } = offerReply(quote, price, ready, note, serverNow());
    if (!reply) return;
    const rate = reply.action === "schedule" ? (hasOffer ? "your last rate" : "your listed price")
      : reply.action === "offer" && reply.unitMinor ? `${formatPhp(reply.unitMinor)} ${unit}` : "your listed price";
    const sent = await send(reply, {
      question: quote === "offer" ? "Send this offer?" : "Send this schedule?",
      consequence: `Ready ${formatDueFull(ready.toISOString())} at ${rate}. GRIDGO calculates the client total.`,
      confirmLabel: "Send", cancelLabel: "Keep editing",
    });
    if (sent) {
      setMode("message");
      setPrice("");
      setReady(null);
      setNote((draft) => draft === note ? "" : draft);
    }
  }

  return (
    <View className="flex-1 bg-canvas" style={{ paddingBottom: insets.bottom }}>
      <FormScrollView contentClassName="gap-4 p-4" refreshControl={<RefreshControl {...pull} />}>
        {error ? <ErrorNotice message={error} onRetry={() => void refresh()} /> : null}
        <View className="gap-3">
          <View className="flex-row flex-wrap items-center justify-between gap-2">
            <StatusChip
              inkLabel
              label={editable ? (fixed ? "Express" : "Regular") : "Agreed"}
              icon={editable ? (fixed ? "zap" : "clock") : "circle-check"}
              tone={editable ? (fixed ? "warning" : "neutral") : "success"}
            />
            <Text className="text-caption font-medium text-text-secondary">{expiryLabel(deal.expiresAt, now)}</Text>
          </View>
          {counter ? (
            <View className="gg-card gap-2">
              <Text className="text-body font-medium text-text-primary">The client suggests a new price</Text>
              <ShopPay amount={counter.shopPayMinor} clientTotal={counter.counterMinor} />
              {counter.readyAt ? (
                <Text className="text-body text-text-primary">Ready {formatDueFull(counter.readyAt)}</Text>
              ) : counter.date ? (
                <Text className="text-body text-text-primary">Requested for {requestDay(counter.date)}</Text>
              ) : null}
              {canAccept ? (
                <AcceptButton label="Accept counter" disabled={busy} onPress={() => void send({
                  action: "accept_counter", counterId: counter.id,
                })} />
              ) : reviewable && deal.fileChecked ? (
                <Text className="text-body text-text-secondary">Send a price offer below.</Text>
              ) : null}
            </View>
          ) : !editable ? (
            <View className="gg-card gap-2">
              <ShopPay amount={deal.shopPayMinor} clientTotal={deal.agreedMinor} />
              <Text className="text-body-lg font-medium text-text-primary">Ready {formatDueFull(deal.readyAt)}</Text>
              <Text className="text-body text-text-secondary">Waiting for the client to check out.</Text>
            </View>
          ) : !deal.currentCounterId ? <ShopPay amount={deal.shopPayMinor} /> : null}
          {editable && failure?.action === "accept_counter" ? <ErrorNotice message={failure.message} announce /> : null}
        </View>
        <View className="gap-1">
          <Text className="text-h3 font-bold text-text-primary" accessibilityRole="header">{job.service.name}</Text>
          <Text className="text-body-lg font-medium text-text-primary">
            {job.quantity} {job.service.quantityUnit} · {fulfillmentMode === "pickup" ? "Pickup" : "Delivery"}
          </Text>
          <Text className="text-body text-text-secondary">{selections.map((name) => name && specName(name)).filter(Boolean).join(" · ")}</Text>
          {editable && !counter ? <Text className="text-body text-text-secondary">Requested for {requestDay(date)}</Text> : null}
        </View>
        <RequestFiles data={data} refresh={refresh} />
        {!reviewable ? <ErrorNotice message="Some details are missing. Refresh before replying." onRetry={() => void refresh()} />
          : deal.fileChecked ? <View className="self-start"><StatusChip label="Files checked" icon="circle-check" tone="success" inkLabel /></View>
          : !fixed && editable ? (
            <SecondaryButton label="Confirm file check" disabled={busy} onPress={() => void send({ action: "check" }, {
              question: "Have you checked all the files?",
              consequence: "Confirm that you can print this request as specified.",
              confirmLabel: "Files checked", cancelLabel: "Keep reviewing",
            })} />
          ) : null}
        <Discussion events={deal.events.filter((event) => event.id !== counter?.id)} />
        {fixed && editable && reviewable ? (
          <>
            <Text className="text-body text-text-secondary">Fixed at your listed price. Check all files before accepting.</Text>
            <PrimaryButton label="Accept Express request" disabled={busy} onPress={() => void send({ action: "accept", fileChecked: true }, {
              question: "Files checked and ready to accept?",
              consequence: "Accept at your listed price. The client can then check out.",
              confirmLabel: "Accept request", cancelLabel: "Keep reviewing",
            })} />
          </>
        ) : null}
        {!fixed ? (
          <View className="gap-3">
            {editable && deal.fileChecked && reviewable ? (
              <SegmentedControl options={modes} value={mode} onChange={setMode} accessibilityLabel="Reply" disabled={busy} />
            ) : null}
            {quote && reviewable ? (
              <>
                {quote === "offer" ? (
                  <>
                    <Text className="text-body font-medium text-text-primary">Your price {unit}</Text>
                    <MoneyField value={price} onChange={setPrice} editable={!busy} accessibilityLabel="Your unit price" placeholder="Use listed price" />
                    {!amount.ok ? <Text className="text-body text-error" accessibilityRole="alert">{amount.error}</Text> : null}
                  </>
                ) : (
                  <Text className="text-body text-text-secondary">{hasOffer ? "Keeps your last rate." : "Uses your listed price."}</Text>
                )}
                <Text className="text-body font-medium text-text-primary">Ready time</Text>
                <RequestReadyTime value={ready} minimumDate={now} onChange={setReady} disabled={busy} />
                {ready && !future ? <Text className="text-body text-error" accessibilityRole="alert">Choose a ready time in the future.</Text> : null}
                <NoteField value={note} onChange={setNote} placeholder="Note for the client (optional)" accessibilityLabel="Offer note" />
                <PrimaryButton
                  label={quote === "offer" ? "Send offer" : "Send schedule"}
                  disabled={busy || !amount.ok || !future}
                  onPress={() => void sendOffer()}
                />
              </>
            ) : (
              <>
                <NoteField value={message} onChange={setMessage} placeholder="Write a reply" accessibilityLabel="Message to client" />
                {message.trim() ? (
                  <PrimaryButton label="Send reply" disabled={busy} onPress={async () => {
                    if (await send({ action: "message", text: message.trim() })) setMessage((draft) => draft === message ? "" : draft);
                  }} />
                ) : null}
              </>
            )}
          </View>
        ) : null}
        {failure && failure.action !== "accept_counter" ? <ErrorNotice message={failure.message} announce /> : null}
        {editable ? (
          <SecondaryButton label="Decline request" disabled={busy} onPress={() => void send({ action: "decline" }, {
            question: "Decline this request?", consequence: "This closes the request and withdraws any offer.",
            confirmLabel: "Decline request", cancelLabel: "Keep reviewing", destructive: true,
          })} />
        ) : null}
      </FormScrollView>
    </View>
  );
}
