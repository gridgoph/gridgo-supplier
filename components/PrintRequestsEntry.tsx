import { router } from "expo-router";
import { View } from "react-native";
import { LinkPill } from "@/components/LinkPill";
import { useServerNow } from "@/hooks/useNow";
import { useRequestRead } from "@/hooks/usePrintRequests";
import { listPrintRequests } from "@/lib/api";
import { requestExpired } from "@/lib/printRequests";

export function PrintRequestsEntry() {
  const { data, error } = useRequestRead(listPrintRequests, true);
  const now = useServerNow(data?.length ? 1000 : null);
  if (!data && !error) return null;
  const count = data?.filter((item) => !requestExpired(item.expiresAt, now)).length;
  return (
    <View className="mb-4 items-start">
      <LinkPill
        label={count ? `Print requests · ${count}` : "Print requests"}
        onPress={() => router.push("/print-requests")}
      />
    </View>
  );
}
