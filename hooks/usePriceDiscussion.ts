import { useCallback, useEffect, useRef, useState } from "react";

import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import * as api from "@/lib/api";
import type { PriceDiscussion } from "@/lib/priceDiscussion";

/**
 * An Express price discussion read on its own route (`lib/priceDiscussion.ts`).
 *
 * The job's own read carries the discussion while the job is this shop's, but
 * after no deal the job moves to another shop and that read is refused. The
 * shop that discussed it can still read the result here, which is how "No
 * deal. It went to another shop." reaches it. Off until `enabled`.
 */
export function usePriceDiscussion(orderId: string | undefined, enabled: boolean) {
  const [discussion, setDiscussion] = useState<PriceDiscussion | null>(null);
  const sequence = useRef(0);

  const reload = useCallback(async () => {
    if (!orderId || !enabled) return;
    const current = ++sequence.current;
    await api
      .getPriceDiscussion(orderId)
      .then((next) => {
        if (current === sequence.current) setDiscussion(next);
      })
      // The job's own read is the main signal; a failed read keeps what is held.
      .catch(() => undefined);
  }, [enabled, orderId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useLiveRefresh(["jobs", "orders", "notifications"], reload);

  return { discussion, reload };
}
