import { Redirect, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState, RefreshControl, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { PriceTalk, useTalkDraft } from "@/components/PriceTalk";
import { ErrorNotice } from "@/components/ErrorNotice";
import { FormScrollView } from "@/components/FormScrollView";
import { NewOrderCard } from "@/components/NewOrderCard";
import { OrderAction } from "@/components/OrderAction";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { useServerNow } from "@/hooks/useNow";
import { useNewOrder } from "@/hooks/usePrintRequests";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { liveGeneration } from "@/lib/live";
import { formatPhpShort } from "@/lib/money";
import { closedRequestBody, jobDetails } from "@/lib/newOrders";
import { hasShopPay, requestState } from "@/lib/printRequests";

export default function NewOrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return typeof id === "string" && id ? <Review key={id} id={id} /> : <Redirect href="/(tabs)/home" />;
}

function Review({ id }: { id: string }) {
  const insets = useSafeAreaInsets();
  const { data, error, missing, refresh, send, busy, failure, clearFailure } = useNewOrder(id);
  const readError = error ?? data?.jobError;
  const pull = usePullToRefresh(refresh);
  const now = useServerNow(data ? 1000 : null);
  const [chat, setChat] = useState(false);
  const draft = useTalkDraft();
  const deal = data?.deal;
  const state = deal && requestState(deal, now);
  const elapsed = deal && state !== "ordered" && Date.parse(deal.expiresAt) <= now.getTime();
  useEffect(() => {
    if (elapsed) void refresh();
  }, [elapsed, refresh]);

  // Checkout and payment may arrive without a notification. Keep live hints
  // primary and recheck only while the shop is watching this agreement.
  const waiting = state === "agreed" || (state === "ordered" && !data?.availableJobId);
  useFocusEffect(useCallback(() => {
    if (!waiting) return;
    const generation = liveGeneration();
    let checking = false;
    const timer = setInterval(async () => {
      if (checking || generation !== liveGeneration()) return;
      if (AppState.currentState === "background" || AppState.currentState === "inactive") return;
      checking = true;
      try { await refresh(); } finally { checking = false; }
    }, 10000);
    return () => clearInterval(timer);
  }, [waiting, refresh]));

  if (data?.availableJobId) return <Redirect href={{ pathname: "/job/[id]", params: { id: data.availableJobId } }} />;
  if (missing) return <Redirect href="/(tabs)/home" />;
  const closed = state === "ordered" ? "Order placed" : deal?.status === "cancelled" ? "Client cancelled"
    : state === "expired" ? "Request expired" : state === "closed" ? "Request declined" : null;
  const rush = deal?.rush;
  const accept = rush ? "Accept rush order" : "Accept order";
  const decline = rush ? "Decline: too rush" : "Decline order";
  const pay = deal?.shopPayMinor;
  const checked = data && jobDetails(data.request.job).complete && hasShopPay(pay);
  const editable = state !== "agreed" && !closed;
  const talking = chat && editable;
  const offerTime = failure?.action === "offer" ? failure.earliestReadyAt : undefined;
  const canOffer = deal?.priceMode === "negotiable" && editable;
  return (
    <View className="flex-1 bg-order-canvas" style={{ paddingBottom: insets.bottom }}>
      <FormScrollView contentClassName="gap-2.5 p-5" refreshControl={<RefreshControl {...pull} />}>
        {readError ? <ErrorNotice message={readError} onRetry={() => void refresh()} /> : null}
        {!data && !error ? <SkeletonBlock className="h-56 w-full rounded-card" /> : null}
        {data && deal ? <>
          <View className="mb-1.5">
            <Text className="text-caption text-text-secondary">GRIDGO Suppliers · New orders</Text>
            <Text accessibilityRole="header" accessibilityLiveRegion="polite" className="text-h3 text-text-primary">
              {closed ?? (talking ? canOffer ? "Discuss price" : "Messages" : editable ? rush ? "Review rush order" : "Review order" : "Order accepted")}
            </Text>
          </View>
          {closed ? <>
            <Text className="text-body text-text-secondary">{closedRequestBody(deal)}</Text>
            <PrimaryButton label={state === "ordered" ? "Back to Jobs" : "Back to New orders"}
              onPress={() => router.dismissTo("/(tabs)/home")} />
          </> : <>
            {!talking ? <NewOrderCard data={data} now={now} refresh={refresh} /> : null}
            {failure && !offerTime ? <ErrorNotice message={failure.message} announce /> : null}
            {deal.status === "waiting" && !chat ? (
              <OrderAction label={accept} kind="accept" disabled={busy || !checked}
                onPress={() => void send({ action: "accept", fileChecked: true }, {
                  question: "Have you checked the artwork?",
                  consequence: `Confirm you can print on time for ${hasShopPay(pay) ? formatPhpShort(pay) : "the listed price"}. Wait for the order in Jobs before printing.`,
                  confirmLabel: accept, cancelLabel: "Keep reviewing",
                })} />
            ) : null}
            <PriceTalk data={data} now={now} draft={draft} busy={busy} send={send}
              offerTime={offerTime} clearFailure={clearFailure} open={chat} canOffer={canOffer} canCommit={!!checked} />
            <OrderAction kind="discuss" disabled={busy} onPress={() => setChat(!chat)}
              label={chat ? "Back to order" : canOffer ? "Discuss price with client" : "Message client"} />
            {editable && !talking ? <OrderAction kind="decline" disabled={busy} label={decline}
              onPress={() => void send(rush ? { action: "decline", reason: "too_rush" } : { action: "decline" }, {
                question: "Decline this order?", consequence: "This ends the request and withdraws any offer.",
                confirmLabel: decline, cancelLabel: "Keep reviewing", destructive: true,
              })} /> : null}
            {rush && editable && !talking ? <Text className="text-caption leading-[18px] text-text-secondary">
              Declining a rush order does not count against your shop. GRIDGO offers the job to another shop or tells the client to pick a later date.
            </Text> : null}
          </>}
        </> : null}
      </FormScrollView>
    </View>
  );
}
