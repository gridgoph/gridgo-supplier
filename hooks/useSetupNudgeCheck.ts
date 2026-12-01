import { router } from "expo-router";
import { useEffect } from "react";

import type { Readiness } from "@/lib/readiness";
import { nextItem } from "@/lib/shopOnboarding";
import { usePushPrompt } from "@/store/pushPrompt";
import { isSnoozed, openSetupNudge, useSetupNudge } from "@/store/setupNudge";
import { afterNativePresentation } from "@/store/sheets";

/** Once per account per app run: the pop-up is a nudge, not a wall. */
const offered = new Set<string>();

/**
 * Opens `app/setup-next.tsx` over Home when GRIDGO names one thing an older
 * shop still misses to show up on the map, the shop can fix it from the
 * phone, and the Owner has not asked to be reminded later.
 */
export function useSetupNudgeCheck(readiness: Readiness | null, accountId: string | null, enabled: boolean): void {
  const hydrated = useSetupNudge((s) => s.hydrated);
  const pushOpen = usePushPrompt((s) => s.sheetOpen);

  useEffect(() => {
    if (!enabled || !hydrated || pushOpen || !accountId || offered.has(accountId)) return;
    const onboarding = readiness?.onboarding;
    const item = nextItem(onboarding?.nextMissing ?? null);
    if (!item || isSnoozed(accountId, item.code) || useSetupNudge.getState().sheetOpen) return;
    let cancelled = false;
    void afterNativePresentation().then(() => {
      if (cancelled || useSetupNudge.getState().sheetOpen || usePushPrompt.getState().sheetOpen) return;
      offered.add(accountId);
      openSetupNudge(item, onboarding?.remainingCount ?? 1);
      router.push("/setup-next");
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, enabled, hydrated, pushOpen, readiness]);
}
