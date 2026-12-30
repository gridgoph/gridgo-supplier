import { router } from "expo-router";
import { useLayoutEffect } from "react";
import { View } from "react-native";

import { LinkPill } from "@/components/LinkPill";
import { useServerNow } from "@/hooks/useNow";
import { useRequestRead, type WorkCheck } from "@/hooks/usePrintRequests";
import { listKnocks } from "@/lib/api";
import { KNOCKS_ROUTE, knockOn, waitingKnocks } from "@/lib/knock";

/** Preview owners see waiting Knocks on Jobs with a direct link to the list. */
export function KnockEntry({ onCheck }: { onCheck: (result: WorkCheck) => void }) {
  const { data, checking, error } = useRequestRead(listKnocks, true, knockOn);
  const now = useServerNow(data?.knocks.length ? 1000 : null);
  const count = data ? waitingKnocks(data, now) : 0;
  const check = checking ? "checking" : !data || error ? "failed" : count ? "waiting" : "clear";
  useLayoutEffect(() => {
    onCheck(check);
    return () => onCheck("checking");
  }, [check, onCheck]);
  if (!count) return null;
  return (
    <View className="mb-4 items-start">
      <LinkPill label={`Knocks · ${count}`} onPress={() => router.push(KNOCKS_ROUTE)} />
    </View>
  );
}
