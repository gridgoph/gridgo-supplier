import { create, createStore } from "zustand";

import * as api from "@/lib/api";
import { ApiError } from "@/lib/apiErrors";
import type { MoneyPeriod, ShopMoneyRead } from "@/lib/shopMoney";

type Statement = {
  period: MoneyPeriod;
  read: ShopMoneyRead | null;
  terms: Awaited<ReturnType<typeof api.getShopMoneySettings>> | null;
  settled: boolean;
  readFailed: boolean;
  settingsFailed: boolean;
};

const initial: Statement = {
  period: "week",
  read: null,
  terms: null,
  settled: false,
  readFailed: false,
  settingsFailed: false,
};

/** The statement survives remounts. Payment and receipt screens get private, fresh reads. */
export function createMoneyStore(period: MoneyPeriod = "week") {
  let balanceTicket = 0;
  let settingsTicket = 0;
  return createStore<Statement & {
    load: (period: MoneyPeriod) => Promise<void>;
    loadSettings: () => Promise<void>;
    reset: () => void;
  }>((set) => ({
    ...initial,
    period,
    async load(period: MoneyPeriod) {
      const ticket = ++balanceTicket;
      try {
        const read = await api.getShopMoney(period);
        // The activity and its Week/Month label must always change together.
        if (ticket === balanceTicket) set({ period, read, settled: true, readFailed: false });
      } catch {
        if (ticket === balanceTicket) set({ settled: true, readFailed: true });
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
      set(initial);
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
