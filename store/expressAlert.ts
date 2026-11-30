import { create } from "zustand";

/**
 * When the new-Express-job alert opens (gridgo-supplier#304).
 *
 * The live stream and a foreground push can both carry the same offer, and an
 * offer can be re-sent; the alert opens once per order. `enabled` is set by
 * `hooks/useExpressAlertScreen.ts` for a shop that can take jobs, so an offer
 * that will not be shown still gets the ordinary toast.
 *
 * In memory only: an offer lives a minute, and a cold start reaches it from
 * the push the shop tapped or from To do.
 */
type ExpressAlertState = {
  enabled: boolean;
  /** The order waiting to be put on screen. */
  pending: string | null;
  /** Orders already put on screen, newest last. */
  presented: string[];
  /** The order the alert is showing now. */
  open: string | null;
  setEnabled: (enabled: boolean) => void;
  /** An offer arrived. True when the alert will open for it (no toast needed). */
  offerArrived: (orderId: string | null | undefined, viewingOrderId?: string | null) => boolean;
  markPresented: (orderId: string) => void;
  setOpen: (orderId: string | null) => void;
  reset: () => void;
};

const KEEP = 50;

export const useExpressAlert = create<ExpressAlertState>((set, get) => ({
  enabled: false,
  pending: null,
  presented: [],
  open: null,
  setEnabled: (enabled) => set(enabled ? { enabled } : { enabled, pending: null }),
  offerArrived: (orderId, viewingOrderId = null) => {
    const state = get();
    if (!state.enabled || !orderId) return false;
    // Already up, or the shop is on that job: nothing to interrupt.
    if (state.open === orderId || viewingOrderId === orderId) return true;
    if (state.presented.includes(orderId) || state.pending === orderId) return true;
    set({ pending: orderId });
    return true;
  },
  markPresented: (orderId) =>
    set((state) => ({
      pending: state.pending === orderId ? null : state.pending,
      presented: [...state.presented.filter((id) => id !== orderId), orderId].slice(-KEEP),
    })),
  setOpen: (open) => set({ open }),
  reset: () => set({ pending: null, presented: [], open: null }),
}));
