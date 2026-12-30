import type { ShopSetup } from "@/lib/shopSetup";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { NextItem } from "@/lib/shopOnboarding";
import { createPersistStorage } from "@/lib/persistStorage";

/** "Remind me later" waits a day. */
export const REMIND_LATER_MS = 24 * 60 * 60 * 1000;

/**
 * The Home pop-up for an older shop's next missing item (report 2EBCAAF0).
 *
 * "Remind me later" is remembered per account and per item, on this phone,
 * so a fixed item never waits behind an earlier snooze and a second shop
 * signing in on the phone is asked for its own.
 */
type SetupNudgeState = {
  /** `${accountId}:${code}` → epoch ms until which it stays quiet. Persisted. */
  snoozed: Record<string, number>;
  hydrated: boolean;
  /** What the open pop-up shows; set just before the route is pushed. */
  item: NextItem | null;
  remaining: number;
  sheetOpen: boolean;
  /** In-memory only. The preview deadline is saved by the server. */
  checklist: { setup: ShopSetup; onMarket: boolean; manual: boolean } | null;
};

type Persisted = Pick<SetupNudgeState, "snoozed">;

export const useSetupNudge = create<SetupNudgeState>()(
  persist(
    (): SetupNudgeState => ({ snoozed: {}, hydrated: false, item: null, remaining: 0, sheetOpen: false, checklist: null }),
    {
      name: "gridgo.supplier.setupNudge",
      storage: createPersistStorage<Persisted>(),
      partialize: (state): Persisted => ({ snoozed: state.snoozed }),
      onRehydrateStorage: () => () => {
        useSetupNudge.setState({ hydrated: true });
      },
    },
  ),
);

export function nudgeKey(accountId: string, code: string): string {
  return `${accountId}:${code}`;
}

export function isSnoozed(accountId: string, code: string, now: number = Date.now()): boolean {
  return (useSetupNudge.getState().snoozed[nudgeKey(accountId, code)] ?? 0) > now;
}

export function remindLater(accountId: string, code: string, now: number = Date.now()): void {
  useSetupNudge.setState((state) => ({
    snoozed: { ...state.snoozed, [nudgeKey(accountId, code)]: now + REMIND_LATER_MS },
  }));
}

export function openSetupNudge(item: NextItem, remaining: number): void {
  useSetupNudge.setState({ item, remaining, sheetOpen: true });
}

export function closeSetupNudge(): void {
  useSetupNudge.setState({ sheetOpen: false, checklist: null });
}
