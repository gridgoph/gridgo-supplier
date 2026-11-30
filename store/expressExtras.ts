import { create } from "zustand";

/**
 * Which client message agreed each extra this phone added, by order
 * (`lib/expressExtras.ts`). GRIDGO keeps that evidence but does not send it
 * back, and every edit re-sends the whole list. Held in memory only: an extra
 * this phone did not add is re-attested against the message the shop picks.
 */
export const useExtraAgreements = create<{
  byOrder: Record<string, Record<string, string>>;
  remember: (orderId: string, key: string, messageId: string) => void;
}>((set) => ({
  byOrder: {},
  remember: (orderId, key, messageId) =>
    set((state) => ({ byOrder: { ...state.byOrder, [orderId]: { ...state.byOrder[orderId], [key]: messageId } } })),
}));
