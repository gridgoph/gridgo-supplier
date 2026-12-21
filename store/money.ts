import { create, createStore } from "zustand";

import * as api from "@/lib/api";
import { ApiError } from "@/lib/apiErrors";
import type { MoneyPeriod, ShopMoneyRead } from "@/lib/shopMoney";

type Statement = {
  period: MoneyPeriod;
  /** The period last asked for, so a refresh before it answers keeps the tap. */
  requestedPeriod: MoneyPeriod;
  read: ShopMoneyRead | null;
  terms: Awaited<ReturnType<typeof api.getShopMoneySettings>> | null;
  settled: boolean;
  /** True while a balances request is in flight. */
  loading: boolean;
  readFailed: boolean;
  settingsFailed: boolean;
};

const initial: Statement = {
  period: "week",
  requestedPeriod: "week",
  read: null,
  terms: null,
  settled: false,
  loading: false,
  readFailed: false,
  settingsFailed: false,
};

/** The statement survives remounts. Payment and receipt screens get private, fresh reads. */
export function createMoneyStore(initialPeriod: MoneyPeriod = "week") {
  let balanceTicket = 0;
  let settingsTicket = 0;
  const base: Statement = { ...initial, period: initialPeriod, requestedPeriod: initialPeriod };
  return createStore<Statement & {
    load: (period: MoneyPeriod) => Promise<void>;
    loadSettings: () => Promise<void>;
    reset: () => void;
  }>((set, get) => ({
    ...base,
    async load(period: MoneyPeriod) {
      const ticket = ++balanceTicket;
      const state = get();
      if (state.requestedPeriod !== period || !state.loading) {
        set({ requestedPeriod: period, loading: true });
      }
      try {
        const read = await api.getShopMoney(period);
        // The activity and its Week/Month label must always change together.
        if (ticket === balanceTicket) {
          set({ period, read, settled: true, loading: false, readFailed: false });
        }
      } catch {
        if (ticket === balanceTicket) set({ settled: true, loading: false, readFailed: true });
      }
    },
    async loadSettings() {
      const ticket = ++settingsTicket;
      try {
        const terms = await api.getShopMoneySettings();
        if (ticket !== settingsTicket) return;
        if (terms.failed) set({ settingsFailed: true });
        else set({ terms, settingsFailed: false });
      } catch {
        if (ticket === settingsTicket) set({ settingsFailed: true });
      }
    },
    reset() {
      ++balanceTicket;
      ++settingsTicket;
      set(base);
    },
  }));
}

export const statementMoney = createMoneyStore();

type Earnings = {
  jobs: api.Order[] | null;
  error: unknown;
  load: () => Promise<api.Order[]>;
  reset: () => void;
};

/** Home already reads the full /jobs response. Reuse it without adding a startup request. */
export const useEarnings = create<Earnings>((set) => {
  let latest = 0;
  return {
    jobs: null,
    error: null,
    async load() {
      const ticket = ++latest;
      try {
        const jobs = await api.listJobs();
        if (ticket === latest) set({ jobs, error: null });
        return jobs;
      } catch (error) {
        if (ticket === latest) {
          // A refusal is not a temporary connectivity failure.
          if (error instanceof ApiError && [401, 403].includes(error.status)) set({ jobs: null, error });
          else set({ error });
        }
        throw error;
      }
    },
    reset() {
      ++latest;
      set({ jobs: null, error: null });
    },
  };
});
