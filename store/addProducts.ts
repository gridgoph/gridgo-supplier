import { useEffect, useSyncExternalStore } from "react";
import { create } from "zustand";

import type {
  AddProductsCatalogue,
  AddProductsService,
  AddProductsUnitCode,
  ReadyTimeCode,
} from "@/lib/addProducts";
import {
  alignMinimumToStep,
  defaultServiceDraft,
  derivePricedOptions,
  normalizeCellInput,
  packStepForUnit,
  stepMinimum,
  unitChangedMessage,
  type ServicePriceDraft,
  type ServiceUnitSelection,
} from "@/lib/addProductsPricing";
import { checkAddProductsSwitch, loadAddProducts } from "@/lib/addProductsApi";
import { liveGeneration, subscribeLiveGeneration } from "@/lib/live";

export type AddProductsLoadStatus = "idle" | "loading" | "ready" | "not_open_yet" | "failed";
export type AddProductsLoadOutcome = "ready" | "not_open_yet" | "failed" | "stale";

/**
 * Visit- and acting-context-scoped state for the new Add products flow
 * (gridgo-supplier#347).
 *
 * Holds both Step 2 ticks (`picked`) and Step 3 price-table drafts (`drafts`)
 * for the duration of the active visit so paging between services, opening a
 * sheet, or going back to Services never loses entered prices. Leaving the
 * flow or switching acting context clears everything together.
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
  /** Price-step drafts keyed by `service.id`, ready for Files/Review & save. */
  drafts: Record<string, ServicePriceDraft>;
  enterFlow: () => void;
  leaveFlow: () => void;
  loadForVisit: (expectedGeneration: number, options?: { force?: boolean }) => Promise<AddProductsLoadOutcome>;
  toggle: (categoryCode: string, serviceId: string) => void;
  setCellPrice: (service: AddProductsService, optionKey: string, rawInput: string) => void;
  selectPresetUnit: (service: AddProductsService, code: AddProductsUnitCode) => void;
  setPackSize: (service: AddProductsService, code: "pack" | "box", packQty: number) => void;
  setCustomUnit: (service: AddProductsService, customName: string, packQty: number | null) => void;
  stepMinimumOrder: (service: AddProductsService, deltaSteps: number) => void;
  setReadyTime: (service: AddProductsService, readyTime: ReadyTimeCode) => void;
  setRowName: (service: AddProductsService, rowKey: string, customName: string | null) => void;
  setActiveExtraKey: (service: AddProductsService, extraKey: string) => void;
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
    drafts: {},
  };
}

function sameUnit(a: ServiceUnitSelection, b: ServiceUnitSelection): boolean {
  return a.code === b.code && a.packQty === b.packQty && a.customName === b.customName;
}

function updateDraft(
  state: AddProductsState,
  service: AddProductsService,
  updater: (current: ServicePriceDraft) => ServicePriceDraft,
): Partial<AddProductsState> {
  if (state.activeScreens === 0 || state.generation !== liveGeneration()) return state;
  const base = state.drafts[service.id] ?? defaultServiceDraft(service);
  const next = updater(base);
  return { drafts: { ...state.drafts, [service.id]: next } };
}

function applyUnitChange(
  service: AddProductsService,
  current: ServicePriceDraft,
  nextUnit: ServiceUnitSelection,
  packSizes: ServicePriceDraft["packSizes"],
): ServicePriceDraft {
  const changed = !sameUnit(current.unit, nextUnit);
  const step = packStepForUnit(nextUnit);
  const baseMinimum = current.chosenMinimumPieces ?? service.minimumOrder?.default ?? null;
  const minimumOrderPieces =
    service.minimumOrder && baseMinimum !== null
      ? alignMinimumToStep(baseMinimum, step)
      : current.minimumOrderPieces;
  const minMoved = Boolean(
    service.minimumOrder &&
      current.minimumOrderPieces !== null &&
      minimumOrderPieces !== null &&
      minimumOrderPieces !== current.minimumOrderPieces,
  );
  const hasPrices = current.prices.length > 0;
  const unitChangedNotice = !changed
    ? current.unitChangedNotice
    : hasPrices || minMoved
      ? unitChangedMessage(nextUnit, {
          hasPrices,
          minimumMovedTo:
            minMoved && service.minimumOrder && minimumOrderPieces !== null
              ? { pieces: minimumOrderPieces, word: service.minimumOrder.word }
              : null,
        })
      : null;
  return {
    ...current,
    unit: nextUnit,
    packSizes,
    minimumOrderPieces,
    unitChangedNotice,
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
  drafts: {},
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
  setCellPrice: (service, optionKey, rawInput) =>
    set((state) =>
      updateDraft(state, service, (current) => {
        const prev = current.cellInputs[optionKey] ?? "";
        const normalized = normalizeCellInput(rawInput);
        if (normalized === prev) return current;
        const cellInputs = { ...current.cellInputs };
        if (normalized === "") delete cellInputs[optionKey];
        else cellInputs[optionKey] = normalized;
        const prices = derivePricedOptions(service, cellInputs);
        const dropPricesOnlyNotice =
          prices.length === 0 &&
          current.unitChangedNotice !== null &&
          !current.unitChangedNotice.includes("Minimum order moved");
        return {
          ...current,
          cellInputs,
          prices,
          unitChangedNotice: dropPricesOnlyNotice ? null : current.unitChangedNotice,
        };
      }),
    ),
  selectPresetUnit: (service, code) =>
    set((state) =>
      updateDraft(state, service, (current) => {
        const choice = service.units?.choices.find((c) => c.code === code);
        if (!choice) return current;
        const packQty =
          code === "pack" || code === "box"
            ? (current.packSizes[code] ?? choice.packQty)
            : choice.packQty;
        const nextUnit: ServiceUnitSelection = { code, packQty, customName: null };
        return applyUnitChange(service, current, nextUnit, current.packSizes);
      }),
    ),
  setPackSize: (service, code, packQty) =>
    set((state) =>
      updateDraft(state, service, (current) => {
        const packSizes = { ...current.packSizes, [code]: packQty };
        const nextUnit: ServiceUnitSelection = { code, packQty, customName: null };
        return applyUnitChange(service, current, nextUnit, packSizes);
      }),
    ),
  setCustomUnit: (service, customName, packQty) =>
    set((state) =>
      updateDraft(state, service, (current) => {
        const nextUnit: ServiceUnitSelection = {
          code: "custom",
          customName: customName.trim(),
          packQty,
        };
        return applyUnitChange(service, current, nextUnit, current.packSizes);
      }),
    ),
  stepMinimumOrder: (service, deltaSteps) =>
    set((state) =>
      updateDraft(state, service, (current) => {
        if (!service.minimumOrder || current.minimumOrderPieces === null) return current;
        const step = packStepForUnit(current.unit);
        const next = stepMinimum(current.minimumOrderPieces, deltaSteps, step);
        if (next === current.minimumOrderPieces) return current;
        const unitChangedNotice = current.unitChangedNotice?.includes("Minimum order moved")
          ? current.prices.length > 0
            ? unitChangedMessage(current.unit, { hasPrices: true })
            : null
          : current.unitChangedNotice;
        return {
          ...current,
          minimumOrderPieces: next,
          chosenMinimumPieces: next,
          unitChangedNotice,
        };
      }),
    ),
  setReadyTime: (service, readyTime) =>
    set((state) =>
      updateDraft(state, service, (current) => ({ ...current, readyTime })),
    ),
  setRowName: (service, rowKey, customName) =>
    set((state) =>
      updateDraft(state, service, (current) => {
        const rowNames = { ...current.rowNames };
        if (customName && customName.trim()) rowNames[rowKey] = customName.trim();
        else delete rowNames[rowKey];
        return { ...current, rowNames };
      }),
    ),
  setActiveExtraKey: (service, extraKey) =>
    set((state) =>
      updateDraft(state, service, (current) => ({ ...current, activeExtraKey: extraKey })),
    ),
  reset: () => {
    inFlight = null;
    set((state) => clearDraftFields(state.requestSeq));
  },
}));

// Drop any cached catalogue, ticks, drafts and in-flight load the moment the acting context changes.
subscribeLiveGeneration(() => {
  useAddProducts.getState().reset();
});

const NONE: string[] = [];
const EMPTY_PICKED: Record<string, string[]> = {};

/** The ticks for one category, stable when there are none. */
export function usePicked(categoryCode: string): string[] {
  const liveGen = useSyncExternalStore(subscribeLiveGeneration, liveGeneration, liveGeneration);
  return useAddProducts((state) =>
    state.activeScreens > 0 && state.generation === liveGen ? (state.picked[categoryCode] ?? NONE) : NONE,
  );
}

/** All ticks in the current visit, stable when empty. */
export function useAllPicked(): Record<string, string[]> {
  const liveGen = useSyncExternalStore(subscribeLiveGeneration, liveGeneration, liveGeneration);
  return useAddProducts((state) =>
    state.activeScreens > 0 && state.generation === liveGen ? state.picked : EMPTY_PICKED,
  );
}

/** Active price draft for one service, falling back to its clean server-derived defaults. */
export function useServiceDraft(service: AddProductsService | null): ServicePriceDraft | null {
  const liveGen = useSyncExternalStore(subscribeLiveGeneration, liveGeneration, liveGeneration);
  const stored = useAddProducts((state) =>
    service && state.activeScreens > 0 && state.generation === liveGen ? state.drafts[service.id] : undefined,
  );
  if (!service) return null;
  return stored ?? defaultServiceDraft(service);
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
