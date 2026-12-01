import { create } from "zustand";

/**
 * Which client message agreed each extra this phone added, by order
 * (`lib/expressExtras.ts`). GRIDGO keeps that evidence but does not send it
 * back, and every edit re-sends the whole list. Held in memory only: an extra
 * this phone did not add is re-attested against the message the shop picks.
 *
 * `edits` counts the edits made from the add-an-extra panel, so the new-job
 * card under it reads the job again when the panel closes.
 */
export const useExtraAgreements = create<{
  byOrder: Record<string, Record<string, string>>;
  edits: Record<string, number>;
  remember: (orderId: string, key: string, messageId: string) => void;
}>((set) => ({
  byOrder: {},
  edits: {},
  remember: (orderId, key, messageId) =>
    set((state) => ({
      byOrder: { ...state.byOrder, [orderId]: { ...state.byOrder[orderId], [key]: messageId } },
      edits: { ...state.edits, [orderId]: (state.edits[orderId] ?? 0) + 1 },
    })),
}));
