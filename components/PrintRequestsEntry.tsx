import { useLayoutEffect } from "react";
import { router } from "expo-router";
import { View } from "react-native";
import { LinkPill } from "@/components/LinkPill";
import { useServerNow } from "@/hooks/useNow";
import { printReplyDue, useRequestRead, type WorkCheck } from "@/hooks/usePrintRequests";
import { liveGeneration } from "@/lib/live";
import { listPrintRequests } from "@/lib/api";
import { needsShopReply, requestExpired } from "@/lib/printRequests";

export function PrintRequestsEntry({ onCheck, verifyFor }: {
  onCheck?: (result: WorkCheck) => void;
  verifyFor?: string | null;
}) {
  const { data, checking, error } = useRequestRead(listPrintRequests, true);
  const now = useServerNow(data?.length ? 1000 : null);
  const count = data?.filter((item) => !requestExpired(item.expiresAt, now)).length;
  const waiting = data?.some(item => needsShopReply(item, now));
  useLayoutEffect(() => {
    if (!onCheck) return;
    let cancelled = false;
    const generation = liveGeneration();
    const current = () => !cancelled && generation === liveGeneration();
    if (checking) onCheck("checking");
    else if (!data || error) onCheck("failed");
    else if (waiting) onCheck("waiting");
    else if (!verifyFor || !count) onCheck("clear");
    else {
      // The older list identifies open requests but omits the reply turn.
      onCheck("checking");
      void printReplyDue(data, verifyFor, current).then(due => {
        if (current()) onCheck(due == null ? "failed" : due ? "waiting" : "clear");
      }).catch(() => { if (current()) onCheck("failed"); });
    }
    return () => { cancelled = true; onCheck("checking"); };
  }, [checking, count, data, error, onCheck, verifyFor, waiting]);
  if (!data && !error) return null;
  return (
    <View className="mb-4 items-start">
      <LinkPill
        label={count ? `Print requests · ${count}` : "Print requests"}
        onPress={() => router.push("/print-requests")}
      />
    </View>
  );
}
