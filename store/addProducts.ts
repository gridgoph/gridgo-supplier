import { useEffect, useSyncExternalStore } from "react";
import { create } from "zustand";

import type { AddProductsCatalogue } from "@/lib/addProducts";
import { checkAddProductsSwitch, loadAddProducts } from "@/lib/addProductsApi";
import { liveGeneration, subscribeLiveGeneration } from "@/lib/live";

export type AddProductsLoadStatus = "idle" | "loading" | "ready" | "not_open_yet" | "failed";
export type AddProductsLoadOutcome = "ready" | "not_open_yet" | "failed" | "stale";

/**
 * Visit- and acting-context-scoped state for the new Add products flow
 * (gridgo-supplier#347).
 *
 * One rule owns every catalogue load: each request is bound to both the shop's
 * acting context (`liveGeneration()`) and a monotonic request sequence
 * (`requestSeq`), and a reply is applied only if both still match and the flow
 * is still mounted. Concurrent mounted steps (e.g. Category behind Services
 * when the acting context changes) share the single in-flight reload for that
 * acting generation, so an older reply can never overwrite a newer one.
 */
type AddProductsState = {
  /** Number of mounted screens in the current Add products visit. */
  activeScreens: number;
  /** `liveGeneration()` that owns the current load / catalogue. */
  generation: number | null;
  /** Monotonic request generation: bumped on every new load, reset or exit. */
  requestSeq: number;
  loadStatus: AddProductsLoadStatus;
  loadError: string | null;
  catalogue: AddProductsCatalogue | null;
  /** Ticked service IDs (`service.id`) per category code, in tick order. */
  picked: Record<string, string[]>;
  enterFlow: () => void;
  leaveFlow: () => void;
  loadForVisit: (expectedGeneration: number, options?: { force?: boolean }) => Promise<AddProductsLoadOutcome>;
  toggle: (categoryCode: string, serviceId: string) => void;
  reset: () => void;
};

type InFlightLoad = {
  seq: number;
  generation: number;
  promise: Promise<AddProductsLoadOutcome>;
};

let inFlight: InFlightLoad | null = null;

function clearDraftFields(requestSeq: number) {
  return {
    generation: null,
    requestSeq: requestSeq + 1,
    loadStatus: "idle" as const,
    loadError: null,
    catalogue: null,
    picked: {},
  };
}

export const useAddProducts = create<AddProductsState>((set, get) => ({
  activeScreens: 0,
  generation: null,
  requestSeq: 0,
  loadStatus: "idle",
  loadError: null,
  catalogue: null,
  picked: {},
  enterFlow: () =>
    set((state) => {
      const stale = state.activeScreens === 0 || state.generation !== liveGeneration();
      if (stale) {
        inFlight = null;
        return {
          activeScreens: state.activeScreens + 1,
          ...clearDraftFields(state.requestSeq),
        };
      }
      return { activeScreens: state.activeScreens + 1 };
    }),
  leaveFlow: () =>
    set((state) => {
      const next = Math.max(0, state.activeScreens - 1);
      if (next === 0) {
        inFlight = null;
        return { activeScreens: 0, ...clearDraftFields(state.requestSeq) };
      }
      return { activeScreens: next };
    }),
  loadForVisit: async (expectedGeneration, options = {}) => {
    const force = Boolean(options.force);
    const state = get();
    if (expectedGeneration !== liveGeneration() || state.activeScreens === 0) {
      return "stale";
    }
    if (!force && state.generation === expectedGeneration) {
      if (state.loadStatus === "ready" && state.catalogue) return "ready";
      if (state.loadStatus === "not_open_yet") return "not_open_yet";
      if (inFlight && inFlight.generation === expectedGeneration) return inFlight.promise;
    }

    const seq = state.requestSeq + 1;
    set({
      requestSeq: seq,
      generation: expectedGeneration,
      loadStatus: "loading",
      loadError: null,
      ...(force ? { catalogue: null } : {}),
    });

    const isCurrent = () => {
      const now = get();
      return now.activeScreens > 0 && now.requestSeq === seq && liveGeneration() === expectedGeneration;
    };

    const promise = (async (): Promise<AddProductsLoadOutcome> => {
      const on = await checkAddProductsSwitch();
      if (!isCurrent()) return "stale";
      if (!on) {
        set({ loadStatus: "not_open_yet", loadError: null, catalogue: null });
        return "not_open_yet";
      }
      const result = await loadAddProducts();
      if (!isCurrent()) return "stale";
      if (result.status === "not_open_yet") {
        set({ loadStatus: "not_open_yet", loadError: null, catalogue: null });
        return "not_open_yet";
      }
      if (result.status === "failed") {
        set({ loadStatus: "failed", loadError: result.message, catalogue: null });
        return "failed";
      }
      set({
        loadStatus: "ready",
        loadError: null,
        catalogue: result.value,
        generation: expectedGeneration,
      });
      return "ready";
    })().finally(() => {
      if (inFlight?.seq === seq) inFlight = null;
    });

    inFlight = { seq, generation: expectedGeneration, promise };
    return promise;
  },
  toggle: (categoryCode, serviceId) =>
    set((state) => {
      if (state.activeScreens === 0 || state.generation !== liveGeneration()) return state;
      const current = state.picked[categoryCode] ?? [];
      const next = current.includes(serviceId)
        ? current.filter((id) => id !== serviceId)
        : [...current, serviceId];
      return { picked: { ...state.picked, [categoryCode]: next } };
    }),
  reset: () => {
    inFlight = null;
    set((state) => clearDraftFields(state.requestSeq));
  },
}));

// Drop any cached catalogue, ticks and in-flight load the moment the acting context changes.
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
 * the current live generation plus the visit's catalogue and load state
 * (all cleared whenever no visit is active or the acting context moved on).
 */
export function useAddProductsVisit(): {
  liveGen: number;
  catalogue: AddProductsCatalogue | null;
  loadStatus: AddProductsLoadStatus;
  loadError: string | null;
} {
  const liveGen = useSyncExternalStore(subscribeLiveGeneration, liveGeneration, liveGeneration);
  const active = useAddProducts((state) => state.activeScreens > 0 && state.generation === liveGen);
  const catalogue = useAddProducts((state) => state.catalogue);
  const loadStatus = useAddProducts((state) => state.loadStatus);
  const loadError = useAddProducts((state) => state.loadError);

  useEffect(() => {
    useAddProducts.getState().enterFlow();
    return () => useAddProducts.getState().leaveFlow();
  }, []);

  return {
    liveGen,
    catalogue: active ? catalogue : null,
    loadStatus: active ? loadStatus : "loading",
    loadError: active ? loadError : null,
  };
}
