import { useCallback, useEffect } from "react";
import { AppState } from "react-native";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useReadVersion } from "@/hooks/useReadVersion";
import { accountHold } from "@/lib/accountHold";
import * as api from "@/lib/api";
import { teamDenied } from "@/lib/teamChats";
import { actingContextKey, isMatchable, previewFloor, useSession } from "@/store/session";
import { useShopInboxStore as inbox } from "@/store/shopInbox";

/** The tab shell stays mounted above the shop floor, including during pushed conversations. */
export function useShopInboxBadge(): void {
  const acting = useSession(actingContextKey);
  const actor = useSession(previewFloor);
  const open = useSession((s) => isMatchable(s.user) && accountHold(s.user) == null);
  const nextRead = useReadVersion();
  const pull = useCallback(async () => {
    if (!open || (actor && AppState.currentState !== "active")) return;
    const current = nextRead();
    const { teamEpoch, resetTeam, setUnreadCount } = inbox.getState();
    const valid = () =>
      current() && teamEpoch === inbox.getState().teamEpoch && actor === previewFloor(useSession.getState());
    if (actor) {
      try {
        // Counts span every page. Never add local unread estimates to this sum.
        const result = await api.teamChats.inbox("all", 0, 1);
        if (valid()) {
          if (inbox.getState().teamDenied) resetTeam();
          setUnreadCount(result.unreadCount);
        }
        return;
      } catch (e) {
        if (!valid() || !teamDenied(e)) return;
        if (!inbox.getState().teamDenied) resetTeam(true);
      }
    }
    try {
      const result = await api.getShopChats("all");
      if (current() && actor === previewFloor(useSession.getState()) && (!actor || inbox.getState().teamDenied))
        setUnreadCount(result.unreadCount);
    } catch {
      /* The inbox displays its own errors. */
    }
  }, [open, actor, nextRead]);

  useEffect(() => {
    if (!acting || !open) {
      inbox.getState().setUnreadCount(0);
      return;
    }
    if (!actor) {
      void pull();
      return;
    }
    let turn = 0;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let count: ReturnType<typeof setInterval> | undefined;
    function beat() {
      const id = turn;
      const epoch = inbox.getState().teamEpoch;
      if (AppState.currentState !== "active" || actor !== previewFloor(useSession.getState())) return;
      void api.teamChats.presence().catch((e) => {
        const state = inbox.getState();
        if (id === turn && epoch === state.teamEpoch && teamDenied(e) && !state.teamDenied) {
          state.resetTeam(true);
          void pull();
        }
      });
    }
    function stop() {
      ++turn;
      nextRead();
      clearInterval(heartbeat);
      clearInterval(count);
    }
    function change(state: string) {
      stop();
      if (state !== "active") return;
      beat();
      void pull();
      heartbeat = setInterval(beat, 60000);
      count = setInterval(() => void pull(), 20000);
    }
    change(AppState.currentState);
    const listener = AppState.addEventListener("change", change);
    const unsubscribe = inbox.subscribe((s, last) => {
      if (s.changedAt && s.changedAt !== last.changedAt) void pull();
    });
    return () => {
      stop();
      listener.remove();
      unsubscribe();
    };
  }, [actor, acting, nextRead, open, pull]);
  useLiveRefresh(["jobs", "notifications", "identity"], pull);
}
