import { useCallback, useEffect } from "react";

import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useReadVersion } from "@/hooks/useReadVersion";
import { accountHold } from "@/lib/accountHold";
import * as api from "@/lib/api";
import { isMatchable, useSession } from "@/store/session";
import { useShopInboxStore } from "@/store/shopInbox";

/**
 * Keeps the Messages tab's unread badge honest: read once the floor opens and
 * again on every `jobs` hint, which GRIDGO sends to the whole team when a
 * client writes. A failed read keeps the last count rather than flashing zero.
 */
export function useShopInboxBadge(): void {
  const owner = useSession((s) => s.user?.id ?? null);
  const worker = useSession((s) => s.user?.worker?.pinStaffId ?? null);
  const open = useSession((s) => isMatchable(s.user) && accountHold(s.user) == null);
  const setUnreadCount = useShopInboxStore((s) => s.setUnreadCount);
  const nextRead = useReadVersion();

  const pull = useCallback(async () => {
    if (!open) return;
    const current = nextRead();
    try {
      const inbox = await api.getShopChats("all");
      if (current()) setUnreadCount(inbox.unreadCount);
    } catch {
      // Quiet: the badge is a hint, and the tab says a failed read itself.
    }
  }, [nextRead, open, setUnreadCount]);

  useEffect(() => {
    if (!open || !owner) {
      setUnreadCount(0);
      return;
    }
    void pull();
  }, [open, owner, worker, pull, setUnreadCount]);

  useLiveRefresh(["jobs", "notifications"], pull);
}
