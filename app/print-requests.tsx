import { Redirect, router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { SkeletonBlock } from "@/components/Skeleton";
import { useServerNow } from "@/hooks/useNow";
import { useRequestRead } from "@/hooks/usePrintRequests";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { useThemeColors } from "@/hooks/useTheme";
import { listPrintRequests } from "@/lib/api";
import { expiryLabel, requestDay, requestExpired } from "@/lib/printRequests";

export default function PrintRequestsScreen() {
  const { data, missing, error, refresh } = useRequestRead(listPrintRequests);
  const pull = usePullToRefresh(refresh);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const now = useServerNow(data?.length ? 1000 : null);
  if (missing) return <Redirect href="/(tabs)/home" />;
  const active = data?.filter((r) => !requestExpired(r.expiresAt, now))
    .sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt));
  return (
    <ScrollView className="flex-1 bg-canvas" refreshControl={<RefreshControl {...pull} />}>
      <View className="gap-3 px-4 pt-4" style={{ paddingBottom: insets.bottom + 16 }}>
        {error ? <ErrorNotice message={error} onRetry={() => void refresh()} /> : null}
        {!active && !error ? <SkeletonBlock className="h-24 w-full rounded-card" /> : null}
        {active?.length === 0 ? (
          <EmptyState title="No open requests" body="New requests and changes from clients will appear here." />
        ) : active?.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            className="gg-card flex-row items-center gap-3"
            onPress={() => router.push({ pathname: "/print-request/[id]", params: { id: item.id } })}
          >
            <View className="min-w-0 flex-1 gap-1">
              <Text className="text-body-lg font-bold text-text-primary">{item.summary}</Text>
              <Text className="text-body text-text-secondary">Requested for {requestDay(item.date)}</Text>
              <Text className="text-caption font-medium text-text-secondary">{expiryLabel(item.expiresAt, now)}</Text>
            </View>
            <ChevronRight size={20} color={colors.textMuted} aria-hidden />
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}
