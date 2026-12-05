import { router, useRootNavigationState } from "expo-router";
import { useEffect } from "react";
import * as Haptics from "expo-haptics";

import { audio } from "@/constants/audio";
import { playAlertSting } from "@/lib/brandSound";
import { expressAlertHref } from "@/lib/expressAlert";
import { liveGeneration, subscribeLive } from "@/lib/live";
import { useExpressAlert } from "@/store/expressAlert";
import { useSetupNudge } from "@/store/setupNudge";
import { useSession } from "@/store/session";

/**
 * Put the new-Express-job alert up when an offer lands while the app is open
 * (gridgo-supplier#304), over whatever the shop was looking at, with a sound
 * and a buzz. Once per order. Finding the offer is the stream's and the push
 * handler's job (`store/expressAlert.ts`); this only presents it.
 *
 * The sound is in-app only. With the app closed, the push on the
 * `gridgo_express` channel sounds and buzzes on its own.
 */
export function useExpressAlertScreen(enabled: boolean): void {
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const userId = useSession((s) => s.user?.id ?? null);
  const pending = useExpressAlert((s) => s.pending);
  const open = useExpressAlert((s) => s.open);

  useEffect(() => {
    useExpressAlert.getState().setEnabled(enabled);
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !navigationReady || !pending || open) return;
    useExpressAlert.getState().markPresented(pending);
    // The setup pop-up gives way: an offer's minute must never run out behind it.
    if (useSetupNudge.getState().sheetOpen) router.back();
    router.push(expressAlertHref(pending));
    announceOffer();
  }, [enabled, navigationReady, pending, open]);

  // Another account on this phone never inherits an offer.
  useEffect(() => {
    let generation = liveGeneration();
    return subscribeLive(() => {
      if (generation === liveGeneration()) return;
      generation = liveGeneration();
      useExpressAlert.getState().reset();
    });
  }, []);
  useEffect(() => {
    if (!userId) useExpressAlert.getState().reset();
  }, [userId]);
}

/** The sound and the buzz. Either may be missing on a build; neither may throw. */
export function announceOffer(): void {
  try {
    playAlertSting(audio.offer);
  } catch {
    // No audio module on this build: the alert itself still opens.
  }
  try {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
  } catch {
    // No haptics on this build or platform.
  }
}
