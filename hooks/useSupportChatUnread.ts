import { useEffect } from "react";

import { accountHold } from "@/lib/accountHold";
import { getSupportChatMe } from "@/lib/api";
import { openSupportChatStream } from "@/lib/supportChatStream";
import { liveGeneration } from "@/lib/live";
import { actingContextKey, useSession } from "@/store/session";
import { useSupportChatStore } from "@/store/supportChat";

function unreadFromMe(me: {
  unreadCount?: number;
  threads?: { unreadCount: number }[];
  thread?: { unreadCount: number } | null;
}): number {
  if (typeof me.unreadCount === "number") return me.unreadCount;
  if (me.threads?.length) return me.threads.reduce((sum, row) => sum + (row.unreadCount || 0), 0);
  return me.thread?.unreadCount ?? 0;
}

/** Keeps the header badge honest across every Operations conversation. */
export function useSupportChatUnread(enabled = true): void {
  const acting = useSession(actingContextKey);
  const held = useSession((s) => accountHold(s.user) != null);
  const setUnreadCount = useSupportChatStore((s) => s.setUnreadCount);

  useEffect(() => {
    setUnreadCount(0);
    if (!enabled || !acting || held) return;
    const generation = liveGeneration();
    let cancelled = false;
    const pull = () => {
      void getSupportChatMe()
        .then((me) => {
          if (!cancelled && generation === liveGeneration()) setUnreadCount(unreadFromMe(me));
        })
        .catch(() => {});
    };
    pull();
    const stream = openSupportChatStream({
      onEvent: () => pull(),
    });
    return () => {
      cancelled = true;
      stream.close();
    };
  }, [enabled, acting, held, setUnreadCount]);
}
