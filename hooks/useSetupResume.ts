import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";

import { hasOwnPrices } from "@/lib/shopOnboarding";
import { useGuidedSignup } from "@/store/guidedSignup";

/**
 * Reads the shop's sign-up on Home, and sends an Owner or Manager whose
 * onboarding line stopped after the shop opened back to step 7 (report
 * 2EBCAAF0): "when the shop reaches Home, everything required is done".
 * Only the line's own sign-ups go back; an older guided shop is guided by
 * the Home pop-up instead.
 */
export function useSetupResume(enabled: boolean): void {
  useFocusEffect(
    useCallback(() => {
      if (!enabled) return;
      let live = true;
      void useGuidedSignup
        .getState()
        .loadShop()
        .then((signup) => {
          if (!live || !signup?.supplierId || !hasOwnPrices(signup)) return;
          if (signup.nextStep === "payout" || signup.nextStep === "finish") router.push("/setup");
        });
      return () => {
        live = false;
      };
    }, [enabled]),
  );
}
