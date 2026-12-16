import { Redirect, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ErrorNotice } from "@/components/ErrorNotice";
import { FormScrollView } from "@/components/FormScrollView";
import { FinishingPrices } from "@/components/listing/FinishingPrices";
import { RushPrices } from "@/components/listing/RushPrices";
import { SegmentedControl } from "@/components/controls/SegmentedControl";
import { SkeletonBlock } from "@/components/Skeleton";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useReadVersion } from "@/hooks/useReadVersion";
import { getSettings } from "@/lib/api";
import { supportsFinishing } from "@/lib/finishing";
import type { Listing } from "@/lib/listings";
import { loadListing, type BoardOutcome } from "@/lib/listingsApi";
import { liveGeneration } from "@/lib/live";
import { oneOrderFlowOn } from "@/lib/newOrders";
import { isShopOwner, useSession } from "@/store/session";

export default function FinishingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const owner = useSession(s => isShopOwner(s.user));
  return owner && typeof id === "string" && id ? <Editor id={id} key={id} /> : <Redirect href="/(tabs)/home" />;
}

function Editor({ id }: { id: string }) {
  const [item, setItem] = useState<Listing | null>(null);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"finishing" | "rush">("finishing");
  const saving = useRef(false);
  const next = useReadVersion();
  const insets = useSafeAreaInsets();

  const refresh = useCallback(async () => {
    const current = next();
    try {
      const enabled = oneOrderFlowOn(await getSettings());
      if (!current()) return;
      if (!enabled) return setGone(true);
      const result = await loadListing(id);
      if (!current()) return;
      if (result.status === "failed") return setError(result.message);
      if (result.status !== "ok" || !supportsFinishing(result.value)) return setGone(true);
      setItem(result.value);
      setError(null);
    } catch {
      if (current()) setError("Could not check the latest product. Reconnect and try again.");
    }
  }, [id, next]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  useLiveRefresh(["settings"], refresh);

  async function save(write: () => Promise<BoardOutcome<unknown>>) {
    if (saving.current || !item) return false;
    const generation = liveGeneration();
    saving.current = true;
    setBusy(true);
    setNotice("");
    try {
      if (!oneOrderFlowOn(await getSettings())) {
        setGone(true);
        return false;
      }
      if (generation !== liveGeneration()) return false;
      const result = await write();
      if (generation !== liveGeneration()) return false;
      if (result.status !== "ok") {
        setError(result.status === "failed" ? result.message : "This product is unavailable.");
        return false;
      }
      setNotice("Saved. GRIDGO reviews changes before clients see them.");
      await refresh();
      return true;
    } catch {
      setError("Could not save. Check your connection and try again.");
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  if (gone) return <Redirect href="/catalogues" />;
  const props = { busy, save };
  return (
    <View className="flex-1 bg-canvas" style={{ paddingBottom: insets.bottom }}>
      <FormScrollView contentClassName="gap-4 p-4">
        {item ? <>
          <Text accessibilityRole="header" className="text-h3 text-text-primary">{item.name}</Text>
          {!item.pricedByColour ? (
            <SegmentedControl accessibilityLabel="Prices" disabled={busy} value={tab} onChange={setTab}
              options={[{ value: "finishing", label: "Finishing" }, { value: "rush", label: "Rush" }]} />
          ) : null}
          <FinishingPrices {...props} item={item} visible={tab === "finishing" || !!item.pricedByColour} />
          {!item.pricedByColour ? <RushPrices {...props} item={item} visible={tab === "rush"} /> : null}
        </> : !error ? <SkeletonBlock className="h-56 w-full rounded-card" /> : null}
        {notice ? <Text accessibilityLiveRegion="polite" className="text-body text-success">{notice}</Text> : null}
        {error ? <ErrorNotice announce message={error} onRetry={() => void refresh()} retryLabel="Refresh product" /> : null}
      </FormScrollView>
    </View>
  );
}
