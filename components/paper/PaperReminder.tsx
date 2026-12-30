import { router, useFocusEffect, type Href } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { useCallback, useRef, useState } from "react";
import { Text, View } from "react-native";

import { Pressable } from "@/components/Pressable";
import { ShopQrIcon } from "@/components/myshop/ShopQrArt";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useThemeColors } from "@/hooks/useTheme";
import { getPaperPrices } from "@/lib/api";
import { actingContextKey, canRunShop, paperAccess, useSession } from "@/store/session";

export function PaperReminder() {
  const shopId = useSession(paperAccess);
  const editor = useSession(state => canRunShop(state.user));
  const actor = useSession(actingContextKey);
  return shopId && editor ? <WidthReminder key={actor} shopId={shopId} /> : null;
}

function WidthReminder({ shopId }: { shopId: string }) {
  const [needed, setNeeded] = useState(false);
  const colors = useThemeColors();
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const row = await getPaperPrices(shopId);
      if (request === sequence.current) setNeeded(row.canEdit && row.needsPrinterWidth);
    } catch {
      if (request === sequence.current) setNeeded(false);
    }
  }, [shopId]);
  useLiveRefresh(["catalog", "identity"], refresh);
  useFocusEffect(useCallback(() => {
    void refresh();
    return () => { ++sequence.current; };
  }, [refresh]));
  return needed ? (
    <Pressable accessibilityRole="button" accessibilityLabel="Confirm printer width"
      className="mb-4 flex-row items-center gap-3 rounded-card border border-outline bg-surface p-4"
      onPress={() => router.push("/paper-prices" as Href)}>
      <ShopQrIcon name="document" />
      <View className="flex-1">
        <Text className="text-body-lg font-bold text-text-primary">Confirm printer width</Text>
        <Text className="text-body text-text-secondary">Choose the widest paper you can print for plans.</Text>
      </View>
      <ChevronRight color={colors.textPrimary} size={20} />
    </Pressable>
  ) : null;
}
