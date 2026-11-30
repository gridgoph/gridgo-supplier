import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";

import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useReadVersion } from "@/hooks/useReadVersion";
import * as api from "@/lib/api";
import type { LeaderboardPeriod, ShopLeaderboard } from "@/lib/leaderboard";
import { isShopOwner, useSession } from "@/store/session";

export type LeaderboardStatus = "loading" | "ready" | "unavailable" | "failed";

/**
 * The Owner's local leaderboard for a period (`lib/leaderboard.ts`). Only the
 * Owner reads it — Staff, Managers and a PIN worker are never asked, and
 * GRIDGO refuses them anyway.
 *
 * A screen that has loaded once keeps its board when a refresh fails; one with
 * nothing yet says so. `unavailable` is a GRIDGO without the route.
 */
export function useShopLeaderboard(period: LeaderboardPeriod): {
  board: ShopLeaderboard | null;
  status: LeaderboardStatus;
  reload: () => Promise<void>;
} {
  const user = useSession((s) => s.user);
  const enabled = isShopOwner(user) && !user?.worker;
  const [boards, setBoards] = useState<Partial<Record<LeaderboardPeriod, ShopLeaderboard>>>({});
  const [status, setStatus] = useState<LeaderboardStatus>("loading");
  const beginRead = useReadVersion();

  const reload = useCallback(async () => {
    if (!enabled) {
      setStatus("unavailable");
      return;
    }
    const current = beginRead();
    try {
      const board = await api.getShopLeaderboard(period);
      if (!current()) return;
      if (board) setBoards((prev) => ({ ...prev, [period]: board }));
      setStatus(board ? "ready" : "unavailable");
    } catch {
      if (current()) setStatus("failed");
    }
  }, [enabled, period, beginRead]);

  // `reload` changes with the period, so the switch reads again at once.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  useLiveRefresh(["jobs", "orders", "identity"], reload);

  return { board: enabled ? boards[period] ?? null : null, status, reload };
}
