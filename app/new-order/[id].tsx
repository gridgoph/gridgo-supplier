import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { RefreshControl, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { NoteField } from "@/components/controls/NoteField";
import { ErrorNotice } from "@/components/ErrorNotice";
import { FormScrollView } from "@/components/FormScrollView";
import { NewOrderCard } from "@/components/NewOrderCard";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { useServerNow } from "@/hooks/useNow";
import { useNewOrder } from "@/hooks/usePrintRequests";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { formatPhpShort } from "@/lib/money";
import { closedRequestBody, jobDetails } from "@/lib/newOrders";
import { hasShopPay, requestState } from "@/lib/printRequests";

export default function NewOrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return typeof id === "string" && id ? <Review key={id} id={id} /> : <Redirect href="/(tabs)/home" />;
}

function Action({ label, onPress, disabled, kind }: {
  label: string; onPress: () => void; disabled: boolean; kind: "accept" | "discuss" | "decline";
}) {
  const color = kind === "accept" ? "bg-action-yellow" : kind === "decline" ? "border border-rush" : "border border-text-muted bg-surface";
  const ink = kind === "accept" ? "text-action-yellow-on" : kind === "decline" ? "text-rush-text" : "text-text-primary";
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
      onPress={onPress} className={`min-h-[52px] justify-center rounded-pill px-4 py-3 ${color}`}
      style={({ pressed }) => ({ opacity: disabled ? 0.5 : pressed ? 0.75 : 1 })}>
      <Text className={`text-center text-body-lg font-bold ${ink}`}>{label}</Text>
    </Pressable>
  );
}

function Review({ id }: { id: string }) {
  const insets = useSafeAreaInsets();
  const { data, error, missing, refresh, send, busy, failure } = useNewOrder(id);
  const pull = usePullToRefresh(refresh);
  const now = useServerNow(data ? 1000 : null);
  const [chat, setChat] = useState(false);
  const [message, setMessage] = useState("");
  const deal = data?.deal;
  const state = deal && requestState(deal, now);
  const elapsed = deal && Date.parse(deal.expiresAt) <= now.getTime();
  useEffect(() => {
    if (elapsed) void refresh();
  }, [elapsed, refresh]);

  if (missing) return <Redirect href="/(tabs)/home" />;
  const closed = state === "ordered" ? "Order placed" : deal?.status === "cancelled" ? "Client cancelled"
    : state === "expired" ? "Request expired" : state === "closed" ? "Request declined" : null;
  const rush = deal?.rush;
  const accept = rush ? "Accept rush order" : "Accept order";
  const decline = rush ? "Decline: too rush" : "Decline order";
  const pay = deal?.shopPayMinor;
  const checked = data && jobDetails(data.request.job).complete && hasShopPay(pay);
  const editable = state !== "agreed" && !closed;
  return (
    <View className="flex-1 bg-order-canvas" style={{ paddingBottom: insets.bottom }}>
      <FormScrollView contentClassName="gap-2.5 p-5" refreshControl={<RefreshControl {...pull} />}>
        {error ? <ErrorNotice message={error} onRetry={() => void refresh()} /> : null}
        {!data && !error ? <SkeletonBlock className="h-56 w-full rounded-card" /> : null}
        {data && deal ? <>
          <View className="mb-1.5">
            <Text className="text-caption text-text-secondary">GRIDGO Suppliers · New orders</Text>
            <Text accessibilityRole="header" accessibilityLiveRegion="polite" className="text-h3 text-text-primary">
              {closed ?? (editable ? rush ? "Review rush order" : "Review order" : "Order accepted")}
            </Text>
          </View>
          {closed ? <>
            <Text className="text-body text-text-secondary">{closedRequestBody(deal)}</Text>
            <PrimaryButton label={state === "ordered" ? "Back to Jobs" : "Back to New orders"}
              onPress={() => router.dismissTo("/(tabs)/home")} />
          </> : <>
            <NewOrderCard data={data} now={now} refresh={refresh} />
            {failure ? <ErrorNotice message={failure.message} /> : null}
            {deal.status === "waiting" && !chat ? (
              <Action label={accept} kind="accept" disabled={busy || !checked}
                onPress={() => void send({ action: "accept", fileChecked: true }, {
                  question: "Have you checked the artwork?",
                  consequence: `Confirm you can print on time for ${hasShopPay(pay) ? formatPhpShort(pay) : "the listed price"}. Wait for the order in Jobs before printing.`,
                  confirmLabel: accept, cancelLabel: "Keep reviewing",
                })} />
            ) : null}
            {deal.events.filter(e => e.kind === "message" && e.counterMinor == null).map(e =>
              e.kind === "message" ? <Text key={e.id} className="text-body text-text-primary">{e.mine ? "You" : "Client"} · {e.text}</Text> : null)}
            {chat ? <>
              <NoteField value={message} onChange={setMessage} placeholder="Write a message" accessibilityLabel="Message" />
              <Action kind="accept" label="Send message" disabled={busy || !message.trim()} onPress={async () => {
                if (await send({ action: "message", text: message.trim() })) setMessage(draft => draft === message ? "" : draft);
              }} />
            </> : null}
            <Action kind="discuss" disabled={busy} onPress={() => setChat(!chat)}
              label={chat ? "Back to order" : deal.priceMode === "fixed" || !editable ? "Message client" : "Discuss price with client"} />
            {editable ? <Action kind="decline" disabled={busy} label={decline}
              onPress={() => void send(rush ? { action: "decline", reason: "too_rush" } : { action: "decline" }, {
                question: "Decline this order?", consequence: "This ends the request and withdraws any offer.",
                confirmLabel: decline, cancelLabel: "Keep reviewing", destructive: true,
              })} /> : null}
            {rush && editable ? <Text className="text-caption leading-[18px] text-text-secondary">
              Declining a rush order does not count against your shop. GRIDGO offers the job to another shop or tells the client to pick a later date.
            </Text> : null}
          </>}
        </> : null}
      </FormScrollView>
    </View>
  );
}
