import { useCallback, useMemo } from "react";
import { useFocusEffect } from "expo-router";
import { useStore } from "zustand";

import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import type { MoneyPeriod } from "@/lib/shopMoney";
import { createMoneyStore, statementMoney, useEarnings } from "@/store/money";
import { moneyOwnerKey, useSession } from "@/store/session";

/** Only the read-only statement can reuse figures. Never pay from a cached request. */
export function useShopMoney(period: MoneyPeriod, mode: "fresh" | "statement" = "fresh") {
  const owner = useSession(moneyOwnerKey);
  const store = useMemo(
    () => owner && mode === "statement" ? statementMoney : createMoneyStore(period),
    [mode, owner, period],
  );
  const { read, terms, settled, loading, readFailed, settingsFailed, period: shownPeriod } = useStore(store);
  const jobsLoaded = useEarnings((s) => s.jobs !== null);

  const reload = useCallback(async () => {
    if (!owner) return;
    const money = store.getState();
    // Publish each answer as it arrives. Only refresh completion waits for both.
    await Promise.all([money.load(money.requestedPeriod), money.loadSettings()]);
  }, [owner, store]);

  const onPeriod = useCallback(
    (next: MoneyPeriod) => {
      if (!owner) return;
      void store.getState().load(next);
    },
    [owner, store],
  );

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  useLiveRefresh(["payouts", "jobs", "orders", "identity", "availability", "settings"], reload);

  return {
    owner,
    read: owner ? read : null,
    schedule: owner ? terms?.schedule ?? null : null,
    rules: owner ? terms?.rules ?? null : null,
    gatewayName: owner ? terms?.gatewayName ?? null : null,
    settled,
    // Show placeholders on first load, and while retrying after a failed first load
    // only when no jobs are on screen yet (so loaded job earnings never jump away on refresh).
    balancesLoading: owner ? !read && (!settled || (loading && readFailed && !jobsLoaded)) : false,
    failed: readFailed || settingsFailed,
    period: shownPeriod,
    onPeriod,
    reload,
  };
}
