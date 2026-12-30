import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { stillSetupOwner } from "@/hooks/useSetupShop";
import { getShopSetup } from "@/lib/api";
import { serverNow } from "@/lib/serverClock";
import { liveGeneration } from "@/lib/live";
import { canOfferSetup, readShopSetup, type ShopSetup } from "@/lib/shopSetup";
import { useAppUpdate } from "@/store/appUpdate";
import { useExpressAlert } from "@/store/expressAlert";
import { usePushPrompt } from "@/store/pushPrompt";
import { useSession } from "@/store/session";
import { useSetupNudge } from "@/store/setupNudge";
import { afterNativePresentation } from "@/store/sheets";
import { useToasts, type Toast } from "@/store/toasts";
import { useTour } from "@/store/tour";

/** The job list may still be refreshing when the live notification arrives. */
export function jobNotice({ toasts }: { toasts: Toast[] }) {
  return toasts.some(toast => !toast.href?.startsWith("/new-order/") &&
    (!!toast.orderId || toast.href?.startsWith("/knock/")));
}

/** Home and the presented sheet both listen while focused, never behind an editor. */
export function useShopSetup(shopId: string, initial?: ShopSetup) {
  const [setup, setSetup] = useState<ShopSetup | null>(initial ?? null);
  const [checking, setChecking] = useState(!initial);
  const [failed, setFailed] = useState(false);
  const focused = useRef(false);
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    if (!focused.current || !stillSetupOwner(shopId)) return;
    const generation = liveGeneration();
    const request = ++sequence.current;
    setChecking(true);
    const current = () => request === sequence.current && generation === liveGeneration() && stillSetupOwner(shopId);
    try {
      const next = readShopSetup(await getShopSetup(), shopId);
      if (current()) {
        setFailed(false);
        setSetup(next);
      }
    } catch {
      if (current()) {
        setSetup(null);
        setFailed(true);
      }
    } finally {
      if (current()) setChecking(false);
    }
  }, [shopId]);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    void refresh();
    // A request toast carries no reply turn or window. It may announce a
    // future order or agreement, so recheck before dismissing either sheet.
    const unsubscribe = useToasts.subscribe(({ toasts }, previous) => {
      const newest = toasts[0];
      if (newest?.href?.startsWith("/new-order/") && !previous.toasts.includes(newest)) void refresh();
    });
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
      else ++sequence.current;
    });
    return () => {
      focused.current = false;
      ++sequence.current;
      unsubscribe();
      sub.remove();
      if (!initial) setSetup(null);
    };
  }, [initial, refresh]));
  useLiveRefresh(["jobs", "orders", "notifications", "availability", "catalog", "services", "payouts", "identity", "settings"], refresh);
  useEffect(() => {
    if (!setup?.snoozedUntil) return;
    const remaining = Date.parse(setup.snoozedUntil) - serverNow().getTime();
    const timer = setTimeout(() => void refresh(), remaining <= 0 ? 60000 : remaining + 100);
    return () => clearTimeout(timer);
  }, [refresh, setup]);
  return { setup, checking, failed, focused, refresh };
}

export function useSetupOffer(shopId: string, onMarket: boolean, jobWaiting: boolean) {
  const { setup, focused, checking, failed, refresh } = useShopSetup(shopId);
  const express = useExpressAlert((s) => !!(s.pending || s.open));
  const update = useAppUpdate((s) => !!(s.sheetOpen || s.completed || s.offer));
  const push = usePushPrompt((s) => s.sheetOpen);
  const account = useSession((s) => s.user?.id);
  const tour = useTour((s) => !!account && s.progress[account]?.status === "active");
  const notice = useToasts(jobNotice);
  const busy = checking || jobWaiting || notice || express || update || push || tour;
  const offered = useRef<ShopSetup | null>(null);
  const open = useCallback((manual: boolean) => {
    const alert = useExpressAlert.getState();
    if (!setup || !focused.current || !stillSetupOwner(shopId) || useSetupNudge.getState().sheetOpen ||
        usePushPrompt.getState().sheetOpen || jobNotice(useToasts.getState()) || alert.pending || alert.open || AppState.currentState === "background" ||
        AppState.currentState === "inactive" || !canOfferSetup(setup, busy, manual)) return;
    offered.current = setup;
    useSetupNudge.setState({ checklist: { setup, onMarket, manual }, sheetOpen: true });
    router.push("/shop-setup" as Href);
  }, [busy, focused, onMarket, setup, shopId]);

  useEffect(() => {
    if (!setup) return;
    if (setup.snoozedUntil || setup.complete) offered.current = null;
    if (!canOfferSetup(setup, busy)) return;
    // Dismissing or cancelling an editor must not trap the owner in a loop.
    // Saving any step changes this fingerprint, even after skipping prices.
    const previous = offered.current;
    if (previous && previous.steps.every((step, i) => step.done === setup.steps[i].done)) return;
    let cancelled = false;
    void afterNativePresentation().then(() => {
      if (!cancelled) open(false);
    });
    return () => { cancelled = true; };
  }, [setup, busy, open]);
  return { setup, checking, failed, refresh, blocked: !setup || !canOfferSetup(setup, busy, true), open: () => open(true) };
}
