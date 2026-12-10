import { create } from "zustand";

/**
 * Jobs whose price can no longer change, as this phone learnt it
 * (`lib/priceLowering.ts`), with the sentence that says why. A shop's read
 * never shows the client's tap on Pay, so the lock arrives as a refused lower
 * price; from then on neither the chat nor the form offers a change on that
 * job. Memory only: a fresh launch asks GRIDGO again, and GRIDGO refuses again.
 */
type PriceLockState = {
  locked: Record<string, string>;
  lock: (orderId: string, why: string) => void;
};

export const usePriceLock = create<PriceLockState>((set) => ({
  locked: {},
  lock: (orderId, why) => set((state) => ({ locked: { ...state.locked, [orderId]: why } })),
}));
