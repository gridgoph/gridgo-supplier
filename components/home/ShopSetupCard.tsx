import { useLayoutEffect, useImperativeHandle, type Ref } from "react";
import { ErrorNotice } from "@/components/ErrorNotice";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pressable } from "@/components/Pressable";
import { SetupIcon } from "@/components/myshop/SetupArt";
import type { WorkCheck } from "@/hooks/usePrintRequests";
import { useSetupOffer } from "@/hooks/useShopSetup";
import { useThemeColors } from "@/hooks/useTheme";

export function ShopSetupCard({ shopId, onMarket = false, jobWaiting, onCheck, refreshRef }: {
  onCheck?: (result: WorkCheck) => void;
  shopId: string; onMarket?: boolean; jobWaiting: boolean; refreshRef?: Ref<() => Promise<void>>;
}) {
  const colors = useThemeColors();
  const { setup, blocked, open, checking, failed, refresh } = useSetupOffer(shopId, onMarket, jobWaiting);
  // Share the server check even for completed and snoozed checklists.
  const check = checking ? "checking" : failed || !setup ? "failed" : setup.jobWaiting ? "waiting" : "clear";
  useLayoutEffect(() => {
    onCheck?.(check);
    return () => onCheck?.("checking");
  }, [check, onCheck]);
  useImperativeHandle(refreshRef, () => refresh, [refresh]);
  if (failed) return <ErrorNotice message="Couldn’t load shop setup." retryLabel="Retry shop setup" onRetry={refresh} />;
  if (!setup || setup.complete) return null;
  const count = setup.completed + " of " + setup.total + " done";
  return (
    <Pressable className="gg-card mt-4 flex-row items-center gap-3" accessibilityRole="button"
      accessibilityLabel={"Finish your shop setup. " + count} disabled={blocked}
      accessibilityState={{ disabled: blocked }} onPress={open}>
      <SetupIcon name="prices" />
      <View className="min-w-0 flex-1 gap-1">
        <Text className="text-body-lg font-bold text-text-primary">Finish your shop setup</Text>
        <Text className="text-body text-text-secondary">{count}</Text>
      </View>
      {!blocked ? <ChevronRight size={20} color={colors.textSecondary} aria-hidden /> : null}
    </Pressable>
  );
}
