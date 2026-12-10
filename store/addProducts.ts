import { useEffect, useSyncExternalStore } from "react";
import type { Href } from "expo-router";
import { create } from "zustand";

import type {
  AddProductsCatalogue,
  AddProductsService,
  AddProductsUnitCode,
  ReadyTimeCode,
  ShopServiceLine,
} from "@/lib/addProducts";
import {
  alignMinimumToStep,
  defaultServiceDraft,
  derivePricedOptions,
  hydrateServiceDraft,
  normalizeCellInput,
  optionKeyFor,
  packStepForUnit,
  stepMinimum,
  unitChangedMessage,
  type ServicePriceDraft,
  type ServiceUnitSelection,
  type TableSnapshot,
} from "@/lib/addProductsPricing";
import {
  loadAddProducts,
  loadExistingAddProductsTable,
  loadShopLines,
  readAddProductsSwitch,
  sendAddProductsSave,
} from "@/lib/addProductsApi";
import {
  DEFAULT_FILES_CHOICE,
  currentFilesChoice,
  resolveFilesChoice,
  savableSequence,
  boxLabel,
  buildSaveBody,
  judgeAttempt,
  readSaveResult,
  refusalTarget,
  standingResult,
  toggleFormat,
  type AttemptVerdict,
  type ServiceEvidence,
  type ExpressReady,
  type FilesChoice,
  type FilesMode,
  type SaveBody,
  type SaveResultItem,
} from "@/lib/addProductsSave";
import { applyField, rebaseDraft, type ListingChange, type StaleConflict } from "@/lib/addProductsStale";
import { ADD_PRODUCTS_COPY, lineChoiceFor } from "@/lib/addProducts";
import { offlineMessage } from "@/lib/apiErrors";
import { liveGeneration, subscribeLiveGeneration } from "@/lib/live";
import { askConfirm } from "@/store/sheets";

export type AddProductsLoadStatus = "idle" | "loading" | "ready" | "not_open_yet" | "failed";
export type AddProductsLoadOutcome = "ready" | "not_open_yet" | "failed" | "stale";
export type ServicePrefillStatus = "idle" | "loading" | "ready" | "failed";
export type ServicePrefillOutcome = "ready" | "failed" | "stale";

export type SaveStep = "services" | "files" | "ready_time" | "prices";

/** Where a refused save sends the shop, and the sentence it reads there. */
export type SaveRefusal = {
  /** The route's service GRIDGO named, or null for the Files step. */
  serviceId: string | null;
  step: SaveStep;
  /** GRIDGO's field with the service prefix removed (`unit.code`, `readyTime`, `rowNames.blue_paper`…). */
  field: string | null;
  /** The refused box (or the box beside a renamed row), when GRIDGO or the phone named one. */
  optionKey: string | null;
  /** The refused file or link chip. */
  formatCode: string | null;
  message: string;
  /** Lines under the sentence: entries GRIDGO's changed table no longer has, or renamed (review C3). */
  details?: string[];
  /** Only Operations can settle the service's lines: the shop is offered a fresh read of them (review C3). */
  recheckLines?: boolean;
};

/** A listing that moved on since this visit read it: what was taken from GRIDGO and what the shop must settle. */
export type StaleNotice = {
  serviceId: string;
  /** GRIDGO's changes to fields the shop had not touched, now in the draft. */
  taken: string[];
  /** Fields both changed; each needs the shop's choice before the next save. */
  conflicts: StaleConflict[];
  choices: Record<string, "mine" | "theirs">;
  /** The listing is gone or was replaced on GRIDGO; said, and acknowledged, before saving. */
  listing: ListingChange;
  acknowledged: boolean;
  latest: TableSnapshot;
  /** The shop's own values when the rebase was made, so "Keep yours" can always put them back (review C2). */
  mine: TableSnapshot;
};

export type SaveVisitResult = "saved" | "refused" | "stale_listing" | "failed" | "busy" | "stale" | "blocked";

/** What an edit touched, so only a real edit of the refused input answers the refusal. */
type EditTarget =
  | { kind: "cell"; optionKey: string }
  | { kind: "unit" }
  | { kind: "minimum" }
  | { kind: "readyTime" }
  | { kind: "name"; rowKey: string }
  | { kind: "none" };

export type ServicePrefillState = {
  itemId: string;
  status: ServicePrefillStatus;
  error: string | null;
  /** False when another read cannot help: the listing is gone or is not this service's table. */
  retry: boolean;
};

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
  /** Whether ticking Document printing also includes Plans as the Express pair (CEO Q5; ticked by default). */
  pairWithPlans: boolean;
  /** Price-step drafts keyed by `service.id`, ready for Files/Review & save. */
  drafts: Record<string, ServicePriceDraft>;
  /** Existing-table hydration state keyed by `service.id` (e.g. an already-added Plans table). */
  prefills: Record<string, ServicePrefillState>;
  /** `addProducts.autoApprove` from the visit's settings read. */
  autoApprove: boolean;
  /** The shop's service lines (`GET /me/supplier-services`), read once per visit beside the catalogue. */
  lines: ShopServiceLine[] | null;
  /** The lines read failed and none are held: Files waits, with Check again (review of #364, 2). */
  linesFailed: boolean;
  /**
   * The Files step's choice, kept for the whole visit. Null until the shop
   * changes something there: the step then shows, and the save keeps, the
   * shop's current files (`currentFilesChoice`, CEO answer of 7 December 2026, Q1).
   */
  files: FilesChoice | null;
  /**
   * What Files showed when the shop first changed it: the save compares the
   * final choice with this same baseline, never one recomputed later from a
   * newer read (review of #364, 2). Null while `files` is.
   */
  filesBaseline: FilesChoice | null;
  /**
   * Opened from Home's "Change prices or times" (CEO answer of 7 December
   * 2026, Q5): services the shop already saved tick again and open with their
   * saved prices, ready times and files.
   */
  editSaved: boolean;
  /** True from the tap on "Save and go live" until GRIDGO answers. */
  saving: boolean;
  /** A refused save: the step and field GRIDGO (or the phone) named. */
  refusal: SaveRefusal | null;
  /** A save that did not reach GRIDGO, or one it could not answer. Entries are kept. */
  saveError: string | null;
  /** Listings that moved on, one per service; only those in the current route hold the save (review C2). */
  staleNotices: StaleNotice[];
  /** Set once GRIDGO confirmed the save; the leave guard stands down. */
  completed: boolean;
  /**
   * A save whose answer never arrived (or arrived incomplete): it may have
   * landed. Nothing is written again until GRIDGO's state is read and
   * compared with this body (review B1).
   */
  uncertain: SaveBody | null;
  /** The `Idempotency-Key` of the attempt now being made: kept for a retry of it, dropped by any edit (review C1). */
  attemptKey: string | null;
  /** An attempt found not to have landed and about to be sent again: a version refusal to the retry is checked against it. */
  retryOf: SaveBody | null;
  /** True while GRIDGO is read again after a lost answer, or the lines after a refusal. */
  checking: boolean;
  /**
   * The shop said Leave: `"self"` for a removal Category asked about, `"flow"`
   * when a later step asked and Category takes the whole flow off the stack
   * (review B3). Every guard stands down; the visit empties as its screens go.
   */
  leaving: "self" | "flow" | null;
  enterFlow: () => void;
  leaveFlow: () => void;
  loadForVisit: (expectedGeneration: number, options?: { force?: boolean }) => Promise<AddProductsLoadOutcome>;
  prefillExistingService: (
    expectedGeneration: number,
    service: AddProductsService,
    options?: { force?: boolean },
  ) => Promise<ServicePrefillOutcome>;
  toggle: (categoryCode: string, serviceId: string) => void;
  togglePairWithPlans: () => void;
  setCellPrice: (service: AddProductsService, optionKey: string, rawInput: string) => void;
  selectPresetUnit: (service: AddProductsService, code: AddProductsUnitCode) => void;
  setPackSize: (service: AddProductsService, code: "pack" | "box", packQty: number) => void;
  setCustomUnit: (service: AddProductsService, customName: string, packQty: number | null) => void;
  stepMinimumOrder: (service: AddProductsService, deltaSteps: number) => void;
  setReadyTime: (service: AddProductsService, readyTime: ReadyTimeCode) => void;
  setRowName: (service: AddProductsService, rowKey: string, customName: string | null) => void;
  setActiveExtraKey: (service: AddProductsService, extraKey: string) => void;
  setExpressReadyTime: (service: AddProductsService, ready: ExpressReady) => void;
  /** `from` is the choice the step showed; the first change starts from it. */
  setFilesMode: (mode: FilesMode, from?: FilesChoice, serviceIds?: string[], activeServiceId?: string) => void;
  toggleFileFormat: (code: string, from?: FilesChoice, serviceId?: string) => void;
  /** Open saved services again in this visit (from Home, CEO answer of 7 December 2026, Q5). */
  startEditSaved: () => void;
  clearRefusal: () => void;
  /** Settle one field both the shop and GRIDGO changed. */
  resolveConflict: (service: AddProductsService, id: string, choice: "mine" | "theirs") => void;
  acknowledgeListingChange: (serviceId: string) => void;
  /** After a lost answer: read GRIDGO again and compare. Never sends a save (review C1). */
  recheckSave: (expectedGeneration: number, sequence: AddProductsService[]) => Promise<SaveVisitResult | "not_landed">;
  /** Read the shop's lines (and the catalogue's line answers) again, keeping every entry (review C3). */
  recheckLines: (expectedGeneration: number) => Promise<void>;
  saveVisit: (expectedGeneration: number, sequence: AddProductsService[]) => Promise<SaveVisitResult>;
  reset: () => void;
};

type InFlightLoad = {
  seq: number;
  generation: number;
  promise: Promise<AddProductsLoadOutcome>;
};

type InFlightPrefill = {
  seq: number;
  generation: number;
  itemId: string;
  promise: Promise<ServicePrefillOutcome>;
};

let inFlight: InFlightLoad | null = null;
let prefillSeqCounter = 0;
const PREFILL_GONE = "Could not load your current prices.";
const inFlightPrefills = new Map<string, InFlightPrefill>();

function clearDraftFields(requestSeq: number) {
  inFlightPrefills.clear();
  leaveQuestion = null;
  linesInFlight = null;
  return {
    generation: null,
    requestSeq: requestSeq + 1,
    loadStatus: "idle" as const,
    loadError: null,
    catalogue: null,
    picked: {},
    pairWithPlans: true,
    drafts: {},
    prefills: {},
    autoApprove: false,
    lines: null,
    linesFailed: false,
    files: null,
    filesBaseline: null,
    editSaved: false,
    saving: false,
    refusal: null,
    saveError: null,
    staleNotices: [],
    completed: false,
    uncertain: null,
    attemptKey: null,
    retryOf: null,
    checking: false,
    leaving: null,
  };
}

let leaveQuestion: Promise<boolean> | null = null;

/** The choice a first change on Files starts from: the shop's own, else what the step showed. */
function filesBase(files: FilesChoice | null, shown: FilesChoice | undefined): FilesChoice {
  return files ?? shown ?? DEFAULT_FILES_CHOICE;
}

/**
 * The one "Leave Add products?" question of a visit (review B3). Every guard
 * asks through here, so removals that arrive while it is open share its
 * answer instead of stacking a second sheet. Leave marks the visit `leaving`
 * (`scope`: who takes the screens off); nothing is cleared until they are gone.
 */
export function askLeaveVisit(scope: "self" | "flow"): Promise<boolean> {
  if (leaveQuestion) return leaveQuestion;
  const copy = ADD_PRODUCTS_COPY.leave;
  leaveQuestion = askConfirm(
    { question: copy.question, consequence: copy.consequence, confirmLabel: copy.confirm, cancelLabel: copy.cancel, destructive: true },
    "/shop/confirm" as Href,
  )
    .then((leave) => {
      if (leave && useAddProducts.getState().activeScreens > 0) useAddProducts.setState({ leaving: scope });
      return leave;
    })
    .finally(() => {
      leaveQuestion = null;
    });
  return leaveQuestion;
}

/** A fresh `Idempotency-Key` for one save attempt. */
function newAttemptKey(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return uuid;
  return `ap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/** While a save's outcome is unknown the visit is frozen: nothing typed later could be lost (review C1). */
function editable(state: AddProductsState): boolean {
  return state.activeScreens > 0 && state.generation === liveGeneration() && state.uncertain === null && !state.saving;
}

/** Any edit starts a new attempt: a new key, and no earlier attempt to check a refusal against. */
const NEW_ATTEMPT = { attemptKey: null, retryOf: null } as const;

function sameUnit(a: ServiceUnitSelection, b: ServiceUnitSelection): boolean {
  return a.code === b.code && a.packQty === b.packQty && a.customName === b.customName;
}

/** Whether editing `target` of `serviceId` answers the refusal: only a real edit of the input GRIDGO named. */
function answers(refusal: SaveRefusal | null, serviceId: string, target: EditTarget): boolean {
  if (!refusal || refusal.serviceId !== serviceId || target.kind === "none") return false;
  if (refusal.step !== "prices" && refusal.step !== "ready_time") return false;
  const field = refusal.field ?? "";
  switch (target.kind) {
    case "cell":
      if (refusal.optionKey) return refusal.optionKey === target.optionKey && !field.startsWith("rowNames");
      return !field || field.startsWith("prices");
    case "unit":
      return field.startsWith("unit");
    case "minimum":
      return field.startsWith("minimumOrder");
    case "readyTime":
      return field === "readyTime" || refusal.step === "ready_time";
    case "name":
      return (
        field === `rowNames.${target.rowKey}` ||
        (field === "rowNames" && (!refusal.optionKey || refusal.optionKey.split(".")[0] === target.rowKey))
      );
  }
}

function updateDraft(
  state: AddProductsState,
  service: AddProductsService,
  updater: (current: ServicePriceDraft) => ServicePriceDraft,
  target: EditTarget,
): Partial<AddProductsState> {
  if (!editable(state)) return state;
  const base = state.drafts[service.id] ?? defaultServiceDraft(service);
  const next = updater(base);
  if (next === base) return state;
  return {
    drafts: { ...state.drafts, [service.id]: next },
    ...(target.kind === "none" ? {} : NEW_ATTEMPT),
    ...(answers(state.refusal, service.id, target) ? { refusal: null } : {}),
  };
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
  pairWithPlans: true,
  drafts: {},
  prefills: {},
  autoApprove: false,
  lines: null,
  linesFailed: false,
  files: null,
  filesBaseline: null,
  editSaved: false,
  saving: false,
  refusal: null,
  saveError: null,
  staleNotices: [],
  completed: false,
  uncertain: null,
  attemptKey: null,
  retryOf: null,
  checking: false,
  leaving: null,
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
      const { enabled, autoApprove } = await readAddProductsSwitch();
      if (!isCurrent()) return "stale";
      if (!enabled) {
        set({ loadStatus: "not_open_yet", loadError: null, catalogue: null });
        return "not_open_yet";
      }
      set({ autoApprove });
      // The shop's lines are read beside the catalogue, never after it: the
      // pair choice and the save both need them, and the catalogue never waits.
      void startLinesRead().then((lines) => {
        if (isCurrent()) set(lines ? { lines, linesFailed: false } : { linesFailed: !get().lines });
      });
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
  prefillExistingService: async (expectedGeneration, service, options = {}) => {
    const itemId = service.addedItemIds[0];
    if (!itemId) return "ready";
    const force = Boolean(options.force);
    const state = get();
    if (
      expectedGeneration !== liveGeneration() ||
      state.activeScreens === 0 ||
      state.generation !== expectedGeneration
    ) {
      return "stale";
    }
    const existing = state.prefills[service.id];
    const running = inFlightPrefills.get(service.id);
    if (!force && state.generation === expectedGeneration) {
      if (existing?.itemId === itemId && existing.status === "ready") return "ready";
      if (running && running.generation === expectedGeneration && running.itemId === itemId) {
        return running.promise;
      }
    }

    const visitSeq = state.requestSeq;
    const seq = ++prefillSeqCounter;
    set((now) => ({
      prefills: {
        ...now.prefills,
        [service.id]: { itemId, status: "loading", error: null, retry: true },
      },
    }));

    const isCurrent = () => {
      const now = get();
      return (
        now.activeScreens > 0 &&
        now.requestSeq === visitSeq &&
        liveGeneration() === expectedGeneration &&
        inFlightPrefills.get(service.id)?.seq === seq
      );
    };

    const promise = (async (): Promise<ServicePrefillOutcome> => {
      const result = await loadExistingAddProductsTable(itemId);
      if (!isCurrent()) return "stale";
      if (result.status !== "ok") {
        // A 404 means the listing is gone: reading again cannot bring it back.
        const retry = result.status === "failed";
        const message = retry ? result.message : PREFILL_GONE;
        set((now) => ({
          prefills: {
            ...now.prefills,
            [service.id]: { itemId, status: "failed", error: message, retry },
          },
        }));
        return "failed";
      }
      const hydrated = hydrateServiceDraft(service, result.value);
      if (!hydrated) {
        set((now) => ({
          prefills: {
            ...now.prefills,
            // Not this service's table: the same answer would come back every time.
            [service.id]: { itemId, status: "failed", error: PREFILL_GONE, retry: false },
          },
        }));
        return "failed";
      }
      set((now) => ({
        drafts: { ...now.drafts, [service.id]: hydrated },
        prefills: {
          ...now.prefills,
          [service.id]: { itemId, status: "ready", error: null, retry: true },
        },
      }));
      return "ready";
    })().finally(() => {
      if (inFlightPrefills.get(service.id)?.seq === seq) {
        inFlightPrefills.delete(service.id);
      }
    });

    inFlightPrefills.set(service.id, { seq, generation: expectedGeneration, itemId, promise });
    return promise;
  },
  toggle: (categoryCode, serviceId) =>
    set((state) => {
      if (!editable(state)) return state;
      const current = state.picked[categoryCode] ?? [];
      const already = current.includes(serviceId);
      const next = already ? current.filter((id) => id !== serviceId) : [...current, serviceId];
      const service = state.catalogue?.services.find((s) => s.id === serviceId);
      const resetPair = !already && service?.express === "documents";
      return {
        picked: { ...state.picked, [categoryCode]: next },
        ...NEW_ATTEMPT,
        ...(resetPair ? { pairWithPlans: true } : {}),
      };
    }),
  togglePairWithPlans: () =>
    set((state) => {
      if (!editable(state)) return state;
      return { pairWithPlans: !state.pairWithPlans, ...NEW_ATTEMPT };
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
      }, { kind: "cell", optionKey }),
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
      }, { kind: "unit" }),
    ),
  setPackSize: (service, code, packQty) =>
    set((state) =>
      updateDraft(state, service, (current) => {
        const packSizes = { ...current.packSizes, [code]: packQty };
        const nextUnit: ServiceUnitSelection = { code, packQty, customName: null };
        return applyUnitChange(service, current, nextUnit, packSizes);
      }, { kind: "unit" }),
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
      }, { kind: "unit" }),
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
      }, { kind: "minimum" }),
    ),
  setReadyTime: (service, readyTime) =>
    set((state) =>
      updateDraft(state, service, (current) => ({ ...current, readyTime, readyNeedsChoice: false }), { kind: "readyTime" }),
    ),
  setRowName: (service, rowKey, customName) =>
    set((state) =>
      updateDraft(state, service, (current) => {
        const rowNames = { ...current.rowNames };
        if (customName && customName.trim()) rowNames[rowKey] = customName.trim();
        else delete rowNames[rowKey];
        return { ...current, rowNames };
      }, { kind: "name", rowKey }),
    ),
  setActiveExtraKey: (service, extraKey) =>
    set((state) =>
      updateDraft(state, service, (current) =>
        current.activeExtraKey === extraKey ? current : { ...current, activeExtraKey: extraKey },
        { kind: "none" },
      ),
    ),
  setExpressReadyTime: (service, ready) =>
    set((state) =>
      updateDraft(state, service, (current) =>
        current.expressReadyTime === ready && !current.readyNeedsChoice
          ? current
          : { ...current, expressReadyTime: ready, readyNeedsChoice: false },
        { kind: "readyTime" },
      ),
    ),
  setFilesMode: (mode, from, serviceIds, activeServiceId) =>
    set((state) => {
      if (!editable(state)) return state;
      const base = filesBase(state.files, from);
      if (base.mode === mode) return state;
      // A refusal of the whole step is answered by any change to it; a named chip only by that chip.
      const answered = state.refusal?.step === "files" && !state.refusal.formatCode;
      let perService = base.perService
        ? Object.fromEntries(Object.entries(base.perService).map(([k, v]) => [k, [...v]]))
        : undefined;
      if (mode === "just_this" && !perService && serviceIds && serviceIds.length > 1) {
        perService = Object.fromEntries(serviceIds.map((id) => [id, [...base.formatCodes]]));
      }
      const nextCodes =
        mode === "same_for_all" && activeServiceId && perService?.[activeServiceId]
          ? [...perService[activeServiceId]]
          : [...base.formatCodes];
      return {
        files: {
          mode,
          formatCodes: nextCodes,
          ...(perService ? { perService } : {}),
        },
        filesBaseline: state.files ? state.filesBaseline : (from ?? null),
        ...NEW_ATTEMPT,
        ...(answered ? { refusal: null } : {}),
      };
    }),
  toggleFileFormat: (code, from, serviceId) =>
    set((state) => {
      if (!editable(state)) return state;
      const base = filesBase(state.files, from);
      const refusal = state.refusal;
      const answered =
        refusal?.step === "files" &&
        (!refusal.serviceId || !serviceId || refusal.serviceId === serviceId) &&
        (!refusal.formatCode || refusal.formatCode === code);
      if (base.mode === "just_this" && serviceId && base.perService && serviceId in base.perService) {
        const nextCodes = toggleFormat(base.perService[serviceId], code);
        const perService = { ...base.perService, [serviceId]: nextCodes };
        const firstId = Object.keys(perService)[0];
        return {
          files: {
            mode: "just_this",
            formatCodes: firstId ? [...perService[firstId]] : nextCodes,
            perService,
          },
          filesBaseline: state.files ? state.filesBaseline : (from ?? null),
          ...NEW_ATTEMPT,
          ...(answered ? { refusal: null } : {}),
        };
      }
      return {
        files: { mode: base.mode, formatCodes: toggleFormat(base.formatCodes, code) },
        filesBaseline: state.files ? state.filesBaseline : (from ?? null),
        ...NEW_ATTEMPT,
        ...(answered ? { refusal: null } : {}),
      };
    }),
  startEditSaved: () => set((state) => (state.editSaved ? state : { editSaved: true })),
  clearRefusal: () => set({ refusal: null }),
  resolveConflict: (service, id, choice) =>
    set((state) => {
      if (!editable(state)) return state;
      const notice = state.staleNotices.find((n) => n.serviceId === service.id);
      if (!notice || !notice.conflicts.some((c) => c.id === id)) return state;
      const draft = state.drafts[service.id] ?? defaultServiceDraft(service);
      // Each answer puts its own value in, so either can be chosen again until Save (review C2).
      const next = applyField(service, draft, id, choice === "theirs" ? notice.latest : notice.mine);
      return {
        drafts: { ...state.drafts, [service.id]: next },
        staleNotices: state.staleNotices.map((n) =>
          n === notice ? { ...notice, choices: { ...notice.choices, [id]: choice } } : n,
        ),
        ...NEW_ATTEMPT,
      };
    }),
  acknowledgeListingChange: (serviceId) =>
    set((state) => ({
      staleNotices: state.staleNotices.map((n) => (n.serviceId === serviceId ? { ...n, acknowledged: true } : n)),
    })),
  saveVisit: async (expectedGeneration, route) => {
    const state = get();
    // A service whose saved prices the table can no longer show is not saved from this visit (review of #364, 3).
    const sequence = savableSequence(route, state.drafts);
    if (!sequence.length) return "blocked";
    if (state.saving || state.checking || state.completed) return "busy";
    if (expectedGeneration !== liveGeneration() || state.activeScreens === 0 || state.generation !== expectedGeneration) {
      return "stale";
    }
    // An attempt whose outcome is unknown is read again, never sent again blind (review C1).
    if (state.uncertain) return "blocked";
    if (staleNoticeOpen(state.staleNotices, sequence)) return "blocked";
    const visitSeq = state.requestSeq;
    const isCurrent = () => {
      const now = get();
      return now.activeScreens > 0 && now.requestSeq === visitSeq && liveGeneration() === expectedGeneration;
    };
    set({ saving: true, refusal: null, saveError: null });

    const lines = await ensureLines(isCurrent);
    if (lines === "stale") return "stale";
    if (!lines) {
      set({ saving: false, saveError: offlineMessage("load your services") });
      return "failed";
    }

    const drafts = get().drafts;
    // Files are judged against where the step started for the whole route, as Files showed them.
    const now = get();
    const files = resolveFilesChoice(now.files, now.filesBaseline ?? currentFilesChoice({ sequence: route, drafts, lines }));
    const built = buildSaveBody({ sequence, drafts, files, lines });
    if (!built.ok) {
      const { recheckLines, ...local } = built.refusal;
      set({ saving: false, refusal: { ...local, field: null, formatCode: null, ...(recheckLines ? { recheckLines } : {}) } });
      return "refused";
    }

    const key = get().attemptKey ?? newAttemptKey();
    set({ attemptKey: key });
    const sent = await sendAddProductsSave(built.body as unknown as Record<string, unknown>, key);
    if (!isCurrent()) return "stale";

    if (sent.status === "ok") {
      const items = readSaveResult(sent.value, sequence);
      if (items) return finish(expectedGeneration, items);
      // GRIDGO answered, but not with a result for every service: unconfirmed, and the visit freezes.
      set({ saving: false, uncertain: built.body, saveError: offlineMessage("confirm your save") });
      return "failed";
    }
    if (sent.status === "failed") {
      // No answer: the save may or may not have landed. The visit freezes until GRIDGO is read.
      set({ saving: false, uncertain: built.body, saveError: sent.message });
      return "failed";
    }

    const { refusal } = sent;
    // A version refusal to the retry of an attempt that seemed not to land: that attempt may have landed late.
    const earlier = get().retryOf;
    set({ retryOf: null });
    if (earlier && (refusal.kind === "stale" || refusal.kind === "lines_stale")) {
      const outcome = await settleAttempt(earlier, sequence, expectedGeneration, isCurrent);
      if (outcome !== "not_landed") return outcome;
    }
    const named = refusal.serviceIndex !== null ? (sequence[refusal.serviceIndex] ?? null) : null;

    if (refusal.kind === "lines_stale") {
      const read = await loadShopLines();
      if (!isCurrent()) return "stale";
      set({
        saving: false,
        ...(read.status === "ok" ? { lines: read.value } : {}),
        refusal: { serviceId: null, step: "files", field: refusal.field, optionKey: null, formatCode: null, message: refusal.message },
      });
      return "refused";
    }

    if (refusal.kind === "stale" && named) {
      const notices = await readStaleNotices([named], isCurrent);
      if (notices === "stale") return "stale";
      if (notices) {
        set({ saving: false, ...NEW_ATTEMPT, staleNotices: mergeNotices(get().staleNotices, notices) });
        return "stale_listing";
      }
    }

    if (refusal.optionsChanged && named) {
      // GRIDGO's table changed under the visit: read it again and say what moved, keeping every entry still valid (review C3).
      const changed = await refreshServiceTable(named, isCurrent);
      if (changed === "stale") return "stale";
      if (changed) {
        set({
          saving: false,
          ...NEW_ATTEMPT,
          refusal: { serviceId: named.id, step: "prices", field: null, optionKey: null, formatCode: null, ...changed },
        });
        return "refused";
      }
    }

    if (refusal.refreshLines) {
      // GRIDGO's line set-up changed since the visit read it: read both again, keeping every entry.
      const refreshed = await refreshServiceLines(isCurrent);
      if (refreshed === "stale") return "stale";
    }

    const target = refusalTarget(built.body, refusal.serviceIndex, refusal.field, refusal.optionKey);
    set({
      saving: false,
      refusal: {
        serviceId: named?.id ?? null,
        step: refusal.step,
        field: target.field,
        optionKey: target.optionKey,
        formatCode: target.formatCode,
        message: refusal.message,
      },
    });
    return "refused";
  },
  recheckSave: async (expectedGeneration, route) => {
    const state = get();
    const sequence = savableSequence(route, state.drafts);
    const body = state.uncertain;
    if (!body || state.checking || state.saving) return "busy";
    if (expectedGeneration !== liveGeneration() || state.activeScreens === 0 || state.generation !== expectedGeneration) {
      return "stale";
    }
    const visitSeq = state.requestSeq;
    const isCurrent = () => {
      const now = get();
      return now.activeScreens > 0 && now.requestSeq === visitSeq && liveGeneration() === expectedGeneration;
    };
    set({ checking: true, saveError: null });
    const outcome = await settleAttempt(body, sequence, expectedGeneration, isCurrent);
    if (outcome === "not_landed") {
      // Nothing moved: the same attempt (same key) may be sent again; a version refusal to it is checked once more.
      set({ checking: false, uncertain: null, retryOf: body });
    }
    return outcome;
  },
  recheckLines: async (expectedGeneration) => {
    const state = get();
    if (state.checking || expectedGeneration !== liveGeneration() || state.generation !== expectedGeneration) return;
    // Only inside a visit whose switch GRIDGO has proved on: before that, nothing is read (review, switch off).
    if (state.activeScreens === 0 || state.loadStatus !== "ready" || !state.catalogue) return;
    const visitSeq = state.requestSeq;
    const isCurrent = () => {
      const now = get();
      return now.activeScreens > 0 && now.requestSeq === visitSeq && liveGeneration() === expectedGeneration;
    };
    set({ checking: true });
    const refreshed = await refreshServiceLines(isCurrent);
    if (refreshed === "stale") return;
    const now = get();
    const refusal = now.refusal;
    const service = refusal?.serviceId ? now.catalogue?.services.find((s) => s.id === refusal.serviceId) : null;
    // Settled (exactly one live line now): the shop carries on from where it was, every entry kept.
    const settled = Boolean(service && lineChoiceFor(service, now.lines).ok);
    set({ checking: false, ...(settled ? { refusal: null } : {}) });
  },
  reset: () => {
    inFlight = null;
    linesInFlight = null;
    set((state) => clearDraftFields(state.requestSeq));
  },
}));

/**
 * A listing change still waiting on the shop for a service in this route: an
 * unsettled conflict, or a gone or replaced listing not yet acknowledged. A
 * service the shop unticked holds nothing back; its notice comes back with it.
 */
export function staleNoticeOpen(notices: StaleNotice[], sequence: AddProductsService[]): boolean {
  return notices.some(
    (notice) =>
      sequence.some((s) => s.id === notice.serviceId) &&
      ((notice.listing !== null && !notice.acknowledged) || notice.conflicts.some((c) => !notice.choices[c.id])),
  );
}

let linesInFlight: Promise<ShopServiceLine[] | null> | null = null;

/** The visit's lines, joining the read the visit already started rather than sending another. */
async function ensureLines(isCurrent: () => boolean): Promise<ShopServiceLine[] | null | "stale"> {
  const have = useAddProducts.getState().lines;
  if (have) return have;
  const read = linesInFlight ?? startLinesRead();
  const lines = await read;
  if (!isCurrent()) return "stale";
  return lines;
}

function startLinesRead(): Promise<ShopServiceLine[] | null> {
  const promise = loadShopLines().then((read) => (read.status === "ok" ? read.value : null));
  linesInFlight = promise;
  void promise.finally(() => {
    if (linesInFlight === promise) linesInFlight = null;
  });
  return promise;
}

/** Re-read the catalogue's line answers and the shop's lines; ticks, drafts and the route stay as they are. */
async function refreshServiceLines(isCurrent: () => boolean): Promise<"ok" | "stale"> {
  const [fresh, lines] = await Promise.all([loadAddProducts(), loadShopLines()]);
  if (!isCurrent()) return "stale";
  useAddProducts.setState((now) => {
    const catalogue = now.catalogue;
    const next: Partial<AddProductsState> = {};
    if (lines.status === "ok") {
      next.lines = lines.value;
      next.linesFailed = false;
    } else if (!now.lines) next.linesFailed = true;
    if (catalogue && fresh.status === "ok") {
      next.catalogue = {
        ...catalogue,
        services: catalogue.services.map((service) => {
          const update = fresh.value.services.find((s) => s.id === service.id);
          return update ? { ...service, serviceLine: update.serviceLine } : service;
        }),
      };
    }
    return next;
  });
  return "ok";
}

/** End the visit on a confirmed save: the result screen shows `items`. */
function finish(expectedGeneration: number, items: SaveResultItem[]): SaveVisitResult {
  useAddProductsResult.setState({ generation: expectedGeneration, items });
  useAddProducts.setState({
    saving: false,
    checking: false,
    completed: true,
    uncertain: null,
    saveError: null,
    ...NEW_ATTEMPT,
  });
  return "saved";
}

/**
 * Read GRIDGO and settle an attempt whose outcome was unknown (review C1).
 * `landed` ends the visit with the listings' standing; `moved` shows each
 * listing that moved as a listing that changed, for the shop to save
 * deliberately; `unknown` keeps the visit frozen with the connection
 * message; `not_landed` is returned for the caller to unfreeze.
 */
async function settleAttempt(
  body: SaveBody,
  sequence: AddProductsService[],
  expectedGeneration: number,
  isCurrent: () => boolean,
): Promise<SaveVisitResult | "not_landed"> {
  const read = await readAttemptEvidence(body, sequence, isCurrent);
  if (read === "stale") return "stale";
  const unknown = (): SaveVisitResult => {
    useAddProducts.setState({ saving: false, checking: false, uncertain: body, saveError: offlineMessage("check your last save") });
    return "failed";
  };
  if (!read) return unknown();
  const verdict: AttemptVerdict = judgeAttempt({ body, sequence, evidence: read.evidence, lines: read.lines });
  if (verdict.kind === "unknown") return unknown();
  if (verdict.kind === "not_landed") return "not_landed";
  if (verdict.kind === "landed") {
    const items = standingResult(sequence, read.catalogue);
    return items ? finish(expectedGeneration, items) : unknown();
  }
  // Moved: what GRIDGO holds now is shown, and nothing is written until the shop saves again.
  const notices: StaleNotice[] = [];
  for (const id of verdict.serviceIds) {
    const service = sequence.find((s) => s.id === id);
    const seen = read.evidence[id];
    if (!service || !seen) continue;
    notices.push(noticeFor(service, seen.kind === "listing" ? seen.current : null));
  }
  useAddProducts.setState((now) => ({
    saving: false,
    checking: false,
    uncertain: null,
    saveError: null,
    ...NEW_ATTEMPT,
    staleNotices: mergeNotices(now.staleNotices, notices),
    ...(verdict.linesMoved && read.lines
      ? {
          lines: read.lines,
          refusal: {
            serviceId: null,
            step: "files" as const,
            field: null,
            optionKey: null,
            formatCode: null,
            message: LINES_CHANGED,
          },
        }
      : {}),
  }));
  return "stale_listing";
}

/** GRIDGO's own sentence when the shop's lines moved on (`supplier_services_stale`). */
const LINES_CHANGED = "Your services changed. Refresh them and choose your files again.";

/** What GRIDGO holds now for each service of an attempt, and the shop's lines when they were part of it. */
async function readAttemptEvidence(
  body: SaveBody,
  sequence: AddProductsService[],
  isCurrent: () => boolean,
): Promise<{ catalogue: AddProductsCatalogue; evidence: Record<string, ServiceEvidence>; lines: ShopServiceLine[] | null } | null | "stale"> {
  const fresh = await loadAddProducts();
  if (!isCurrent()) return "stale";
  if (fresh.status !== "ok") return null;
  const evidence: Record<string, ServiceEvidence> = {};
  for (const entry of body.services) {
    const id = String(entry.addProductsServiceId);
    const service = sequence.find((s) => s.id === id);
    const listed = fresh.value.services.find((s) => s.id === id);
    if (!service) return null;
    // A catalogue that does not list the service, or lists it without its listings, proves nothing
    // about it: only explicit empty lists prove there is no listing (review C1).
    if (!listed || !listed.listingsRead) {
      evidence[id] = { kind: "unreadable" };
      continue;
    }
    const itemId = listed.addedItemIds[0] ?? null;
    if (!itemId) {
      evidence[id] = typeof entry.expectedVersion === "number" ? { kind: "gone" } : { kind: "none" };
      continue;
    }
    const table = await loadExistingAddProductsTable(itemId);
    if (!isCurrent()) return "stale";
    // The catalogue lists a listing its own read cannot find: the reads disagree, so nothing is proved.
    const current = table.status === "ok" ? hydrateServiceDraft(service, table.value) : null;
    const catalogueVersion = listed.added.find((listing) => listing.id === itemId)?.version ?? null;
    evidence[id] = current ? { kind: "listing", current, catalogueVersion } : { kind: "unreadable" };
  }
  let lines: ShopServiceLine[] | null = null;
  if (body.acceptedFormats) {
    const read = await loadShopLines();
    if (!isCurrent()) return "stale";
    if (read.status !== "ok") return null;
    lines = read.value;
  }
  return { catalogue: fresh.value, evidence, lines };
}

/** Rebase one service's draft onto GRIDGO's latest table (null: gone) and say what changed (review B2/C2). */
function noticeFor(service: AddProductsService, latest: ServicePriceDraft | null): StaleNotice {
  const state = useAddProducts.getState();
  const draft = state.drafts[service.id] ?? defaultServiceDraft(service);
  const rebase = rebaseDraft(service, draft, latest, state.catalogue?.readyTimes ?? []);
  // GRIDGO's latest table may hold saved prices the visit's table cannot show: the same rule as the
  // first load holds the service out of the save (review of #364, 3).
  const { unshownPrices: _before, ...rebased } = rebase.draft;
  const unshown = latest?.unshownPrices ?? [];
  const next = unshown.length ? { ...rebased, unshownPrices: unshown } : rebased;
  useAddProducts.setState((now) => ({ drafts: { ...now.drafts, [service.id]: next } }));
  return {
    serviceId: service.id,
    taken: rebase.taken,
    conflicts: rebase.conflicts,
    choices: {},
    listing: rebase.listing,
    acknowledged: rebase.listing === null,
    latest: rebase.latest,
    mine: rebase.mine,
  };
}

function mergeNotices(current: StaleNotice[], incoming: StaleNotice[]): StaleNotice[] {
  const ids = new Set(incoming.map((n) => n.serviceId));
  return [...current.filter((n) => !ids.has(n.serviceId)), ...incoming];
}

/**
 * Re-read listings GRIDGO says moved on and rebase the shop's drafts onto
 * them (the shop's own edits kept, GRIDGO's taken for the rest), naming what
 * both changed, for the shop to settle before the next save (review B2).
 */
async function readStaleNotices(
  services: AddProductsService[],
  isCurrent: () => boolean,
): Promise<StaleNotice[] | "stale" | null> {
  const fresh = await loadAddProducts();
  if (!isCurrent()) return "stale";
  if (fresh.status !== "ok") return null;
  const notices: StaleNotice[] = [];
  for (const service of services) {
    const itemId = fresh.value.services.find((s) => s.id === service.id)?.addedItemIds[0] ?? null;
    let latest: ServicePriceDraft | null = null;
    if (itemId) {
      const table = await loadExistingAddProductsTable(itemId);
      if (!isCurrent()) return "stale";
      if (table.status === "failed") return null;
      latest = table.status === "ok" ? hydrateServiceDraft(service, table.value) : null;
      if (table.status === "ok" && !latest) return null;
    }
    notices.push(noticeFor(service, latest));
  }
  return notices;
}

/**
 * GRIDGO refused a box its table no longer has (`invalid_template_options`):
 * read the service again, put its current table in the visit, and name the
 * entries that are gone or renamed. Every entry still on the table is kept.
 */
async function refreshServiceTable(
  service: AddProductsService,
  isCurrent: () => boolean,
): Promise<{ message: string; details: string[] } | "stale" | null> {
  const fresh = await loadAddProducts();
  if (!isCurrent()) return "stale";
  if (fresh.status !== "ok") return null;
  const now = fresh.value.services.find((s) => s.id === service.id);
  if (!now?.table) return null;
  const keys = new Set<string>();
  for (const extra of now.table.extraAxis?.values ?? [null])
    for (const row of now.table.rows) for (const col of now.table.columns) keys.add(optionKeyFor(row.key, col.key, extra?.key ?? null));
  const state = useAddProducts.getState();
  const draft = state.drafts[service.id] ?? defaultServiceDraft(service);
  // A price GRIDGO holds for this listing in a box the new table no longer has is never saved over:
  // the same rule as the first load holds the service out of the save (review of #364, 3; CEO 8 Dec 2026, 2A).
  const unshown = [...(draft.unshownPrices ?? [])];
  const savedGonePesos = new Map<string, string>();
  for (const saved of draft.savedPrices) {
    if (keys.has(saved.optionKey)) continue;
    const pesos = saved.priceMinor % 100 === 0 ? String(saved.priceMinor / 100) : (saved.priceMinor / 100).toFixed(2);
    savedGonePesos.set(saved.optionKey, pesos);
    const label = `${boxLabel(service, saved.optionKey)} (₱${pesos})`;
    if (!unshown.includes(label)) unshown.push(label);
  }
  const gone: string[] = [];
  const renamed: string[] = [];
  const cellInputs: Record<string, string> = {};
  for (const [key, value] of Object.entries(draft.cellInputs)) {
    if (!keys.has(key)) {
      // Unchanged saved prices are named once with the 2A support wording in `price-unshown`;
      // a different value the shop typed in this visit is still named in refusal details.
      if (savedGonePesos.get(key) !== value.trim()) gone.push(`${boxLabel(service, key)} (₱${value})`);
      continue;
    }
    cellInputs[key] = value;
    const before = boxLabel(service, key);
    const after = boxLabel(now, key);
    if (before !== after) renamed.push(`${before} → ${after}`);
  }
  const COPY = ADD_PRODUCTS_COPY.optionsChanged;
  useAddProducts.setState((current) => ({
    catalogue: current.catalogue
      ? { ...current.catalogue, services: current.catalogue.services.map((s) => (s.id === service.id ? now : s)) }
      : current.catalogue,
    drafts: {
      ...current.drafts,
      [service.id]: {
        ...draft,
        cellInputs,
        prices: derivePricedOptions(now, cellInputs),
        ...(unshown.length ? { unshownPrices: unshown } : {}),
      },
    },
  }));
  return {
    message: COPY.lead,
    details: [
      ...(gone.length ? [`${COPY.gone} ${gone.join(", ")}`] : []),
      ...(renamed.length ? [`${COPY.renamed} ${renamed.join(", ")}`] : []),
    ],
  };
}

/**
 * The last save's outcome per listing, for the result screen. Kept apart from
 * the visit, which ends (and clears its entries) the moment the flow closes.
 */
export const useAddProductsResult = create<{ generation: number | null; items: SaveResultItem[] }>(() => ({
  generation: null,
  items: [],
}));

/** Whether leaving now would lose something the shop chose or typed. */
export function visitHasEntries(state: Pick<AddProductsState, "picked" | "drafts" | "completed">): boolean {
  if (state.completed) return false;
  return (
    Object.values(state.picked).some((ids) => ids.length > 0) ||
    Object.values(state.drafts).some((draft) => Object.keys(draft.cellInputs).length > 0)
  );
}

// Drop any cached catalogue, ticks, drafts and in-flight load the moment the acting context changes.
subscribeLiveGeneration(() => {
  useAddProducts.getState().reset();
  useAddProductsResult.setState({ generation: null, items: [] });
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

/** Whether the Express Plans companion choice under Document printing is ticked. */
export function usePairWithPlans(): boolean {
  const liveGen = useSyncExternalStore(subscribeLiveGeneration, liveGeneration, liveGeneration);
  return useAddProducts((state) =>
    state.activeScreens > 0 && state.generation === liveGen ? state.pairWithPlans : true,
  );
}

/** Prefill loading state for an already-added service in the active visit. */
export function useServicePrefill(serviceId: string | null): ServicePrefillState | null {
  const liveGen = useSyncExternalStore(subscribeLiveGeneration, liveGeneration, liveGeneration);
  return useAddProducts((state) =>
    serviceId && state.activeScreens > 0 && state.generation === liveGen
      ? (state.prefills[serviceId] ?? null)
      : null,
  );
}

/** One piece of the visit's save state, empty outside an active visit. */
export function useVisitField<T>(pick: (state: AddProductsState) => T, fallback: T): T {
  const liveGen = useSyncExternalStore(subscribeLiveGeneration, liveGeneration, liveGeneration);
  return useAddProducts((state) => (state.activeScreens > 0 && state.generation === liveGen ? pick(state) : fallback));
}

const NO_DRAFTS: Record<string, ServicePriceDraft> = {};

/**
 * What Files shows and the save keeps (CEO answer of 7 December 2026, Q1):
 * the shop's own change once it made one, else its current files.
 */
export function useShownFiles(sequence: AddProductsService[]): FilesChoice {
  const files = useVisitField((s) => s.files, null);
  const drafts = useVisitField((s) => s.drafts, NO_DRAFTS);
  const lines = useVisitField((s) => s.lines, null);
  const baseline = useVisitField((s) => s.filesBaseline, null);
  return resolveFilesChoice(files, baseline ?? currentFilesChoice({ sequence, drafts, lines }));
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
