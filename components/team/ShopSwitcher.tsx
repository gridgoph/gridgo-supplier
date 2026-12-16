import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";

import { ErrorNotice } from "@/components/ErrorNotice";
import { SecondaryButton } from "@/components/SecondaryButton";
import { useReadVersion } from "@/hooks/useReadVersion";
import * as api from "@/lib/api";
import { roleLabel, type ShopSummary } from "@/lib/shopTeam";
import { askPick } from "@/store/sheets";
import { useSession } from "@/store/session";

export function ShopSwitcher({ currentId }: { currentId: string }) {
  const [shops, setShops] = useState<ShopSummary[]>([]);
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState(false);
  const [problem, setProblem] = useState(false);
  const nextRead = useReadVersion();

  const reload = useCallback(async () => {
    const current = nextRead();
    try {
      const choices = await api.activeShops();
      if (!current()) return;
      setShops(choices);
      setFailed(false);
    } catch {
      if (current()) setFailed(true);
    }
  }, [nextRead]);

  useFocusEffect(useCallback(() => { void reload(); }, [reload]));

  async function open() {
    if (opening) return;
    const id = await askPick({
      title: "Switch shop",
      options: shops.map((shop) => ({ value: shop.id, label: shop.name, detail: roleLabel(shop.role) })),
      selected: currentId,
    });
    if (!id || id === currentId) return;
    setOpening(true);
    setProblem(false);
    try {
      await useSession.getState().switchShop(id);
      router.replace("/");
    } catch {
      setProblem(true);
    } finally {
      setOpening(false);
    }
  }

  if (failed) return <ErrorNotice message="Couldn’t check your shops." onRetry={() => void reload()} />;
  if (!shops.some((shop) => shop.id !== currentId)) return null;
  return (
    <View className="gap-2">
      <SecondaryButton label={opening ? "Opening…" : "Switch shop"} disabled={opening} onPress={() => void open()} />
      {problem ? <ErrorNotice message="Couldn’t switch shops. Try again." /> : null}
    </View>
  );
}
