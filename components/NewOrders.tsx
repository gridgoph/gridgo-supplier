import { useLayoutEffect } from "react";
import { router } from "expo-router";
import { Text, View } from "react-native";
import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { useServerNow } from "@/hooks/useNow";
import { useRequestRead, type WorkCheck } from "@/hooks/usePrintRequests";
import { listNewOrders } from "@/lib/api";
import { answerTime, oneOrderFlowOn } from "@/lib/newOrders";
import { needsShopReply, requestDay, requestExpired } from "@/lib/printRequests";

export function RushTag() {
  return <Text className="rounded-pill bg-rush px-3 py-0.5 text-caption font-bold tracking-wider text-white">RUSH</Text>;
}

export function NewOrders({ onCheck }: { onCheck?: (result: WorkCheck) => void }) {
  const { data, checking, error, refresh } = useRequestRead(listNewOrders, true, oneOrderFlowOn);
  const now = useServerNow(data?.length ? 1000 : null);
  const active = data?.filter((item) => !requestExpired(item.expiresAt, now));
  const check = checking ? "checking" : !active || error ? "failed"
    : active.some(item => needsShopReply(item, now)) ? "waiting" : "clear";
  useLayoutEffect(() => {
    onCheck?.(check);
    return () => onCheck?.("checking");
  }, [onCheck, check]);
  if ((!active && !error) || (onCheck && !active?.length && (checking || error))) return null;
  return (
    <View className="mb-4 gap-2">
      <Text accessibilityRole="header" className="text-h3 text-text-primary">New orders</Text>
      {error && !onCheck ? <ErrorNotice message={error} onRetry={() => void refresh()} /> : null}
      {active?.length === 0 && !error ? (
        <Text className="text-body text-text-secondary">No new orders right now.</Text>
      ) : null}
      {active?.map((item) => (
        <Pressable key={item.id} accessibilityRole="button"
          className="gg-card gap-1" onPress={() => router.push({ pathname: "/new-order/[id]", params: { id: item.id } })}>
          <View className="flex-row flex-wrap items-center gap-2">
            {item.rush ? <RushTag /> : null}
            <Text className="shrink text-body-lg font-bold text-text-primary">{item.summary}</Text>
          </View>
          <Text className="text-body text-text-secondary">{item.mode === "now" ? "Print now" : `Needed by ${requestDay(item.date)}`}</Text>
          <Text className="text-body font-bold text-order-highlight">{answerTime(item, now)}</Text>
        </Pressable>
      ))}
    </View>
  );
}
