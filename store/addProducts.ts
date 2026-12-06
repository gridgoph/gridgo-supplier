import { useEffect, useSyncExternalStore } from "react";
import { create } from "zustand";

import type { AddProductsCatalogue } from "@/lib/addProducts";
import { liveGeneration, subscribeLiveGeneration } from "@/lib/live";

/**
 * Visit- and acting-context-scoped draft for the new Add products flow
 * (gridgo-supplier#347).
 *
 * - Ticks stay alive while any screen of the current visit remains mounted
 *   (Category → Services → Prices and back), and clear as soon as the last
 *   Add products screen unmounts (`leaveFlow`) — whether the shop entered from
 *   Category or landed directly on Services or Prices.
 * - Any change in acting context (sign out, another shop, shared-device lock or
 *   PIN worker switch) increments `liveGeneration()` and wipes the cached
 *   catalogue and ticks immediately, so one shop's `Added` state or selection
 *   can never leak to another.
 * - The price step (PR A2) reads `picked[categoryCode]` and `catalogue` from
 *   here rather than from route params.
 */
type AddProductsState = {
  /** Number of mounted screens in the current Add products visit. */
  activeScreens: number;
  /** `liveGeneration()` that produced `catalogue`. */
  generation: number | null;
  catalogue: AddProductsCatalogue | null;
  /** Ticked service IDs (`service.id`) per category code, in tick order. */
  picked: Record<string, string[]>;
  enterFlow: () => void;
  leaveFlow: () => void;
  setCatalogue: (catalogue: AddProductsCatalogue, expectedGeneration: number) => void;
  toggle: (categoryCode: string, serviceId: string) => void;
  reset: () => void;
};

export const useAddProducts = create<AddProductsState>((set) => ({
  activeScreens: 0,
  generation: null,
  catalogue: null,
  picked: {},
  enterFlow: () =>
    set((state) => {
      const stale = state.activeScreens === 0 || state.generation !== liveGeneration();
      if (stale) {
        return {
          activeScreens: state.activeScreens + 1,
          generation: null,
          catalogue: null,
          picked: {},
        };
      }
      return { activeScreens: state.activeScreens + 1 };
    }),
  leaveFlow: () =>
    set((state) => {
      const next = Math.max(0, state.activeScreens - 1);
      if (next === 0) {
        return { activeScreens: 0, generation: null, catalogue: null, picked: {} };
      }
      return { activeScreens: next };
    }),
  setCatalogue: (catalogue, expectedGeneration) =>
    set((state) => {
      if (expectedGeneration !== liveGeneration() || state.activeScreens === 0) return state;
      return { catalogue, generation: expectedGeneration };
    }),
  toggle: (categoryCode, serviceId) =>
    set((state) => {
      const current = state.picked[categoryCode] ?? [];
      const next = current.includes(serviceId)
        ? current.filter((id) => id !== serviceId)
        : [...current, serviceId];
      return { picked: { ...state.picked, [categoryCode]: next } };
    }),
  reset: () => set({ generation: null, catalogue: null, picked: {} }),
}));

// Drop any cached catalogue and ticks the moment the acting context changes.
subscribeLiveGeneration(() => {
  useAddProducts.getState().reset();
});

const NONE: string[] = [];

/** The ticks for one category, stable when there are none. */
export function usePicked(categoryCode: string): string[] {
  const liveGen = useSyncExternalStore(subscribeLiveGeneration, liveGeneration, liveGeneration);
  return useAddProducts((state) =>
    state.activeScreens > 0 && state.generation === liveGen ? (state.picked[categoryCode] ?? NONE) : NONE,
  );
}

/**
 * Registers a mounted Add products screen with the active visit and returns
 * the current live generation plus the visit's catalogue (null whenever no
 * visit is active or the acting context moved on).
 */
export function useAddProductsVisit(): { liveGen: number; catalogue: AddProductsCatalogue | null } {
  const liveGen = useSyncExternalStore(subscribeLiveGeneration, liveGeneration, liveGeneration);
  const catalogue = useAddProducts((state) =>
    state.activeScreens > 0 && state.generation === liveGen ? state.catalogue : null,
  );

  useEffect(() => {
    useAddProducts.getState().enterFlow();
    return () => useAddProducts.getState().leaveFlow();
  }, []);

  return { liveGen, catalogue };
}
