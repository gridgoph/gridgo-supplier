import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";
import { AppState } from "react-native";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { liveGeneration } from "@/lib/live";
import { previewFloor, useSession } from "@/store/session";

/** Private reads live only on the focused foreground screen and in this actor's turn. */
export function useFloorRefresh(
  actor: string,
  interval: number,
  read: (current: () => boolean) => Promise<void>,
  clear: () => void,
) {
  const visible = useRef(false);
  const pending = useRef(false);
  const version = useRef(0);
  const refresh = useCallback(async () => {
    if (!visible.current || previewFloor(useSession.getState()) !== actor) return;
    const request = ++version.current;
    const generation = liveGeneration();
    pending.current = true;
    try {
      await read(
        () =>
          visible.current &&
          request === version.current &&
          generation === liveGeneration() &&
          previewFloor(useSession.getState()) === actor,
      );
    } finally {
      if (request === version.current) pending.current = false;
    }
  }, [actor, read]);

  useFocusEffect(
    useCallback(() => {
      const stop = () => {
        ++version.current;
        visible.current = false;
        clear();
      };
      const change = (state: string) => {
        if (state !== "active") return stop();
        visible.current = true;
        void refresh();
      };
      change(AppState.currentState);
      const listener = AppState.addEventListener("change", change);
      const timer = setInterval(() => {
        if (!pending.current) void refresh();
      }, interval);
      return () => {
        listener.remove();
        clearInterval(timer);
        stop();
      };
    }, [clear, refresh, interval]),
  );
  useLiveRefresh(["jobs", "orders", "identity", "settings", "notifications"], refresh);
  return refresh;
}
