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
 * deal." reaches it. Off until `enabled`.
 *
 * `settled` is true once a read has answered (or failed) since it was last
 * enabled, so a screen can hold its actions until it knows where things
 * stand instead of drawing a stale offer.
 */
export function usePriceDiscussion(orderId: string | undefined, enabled: boolean) {
  const [discussion, setDiscussion] = useState<PriceDiscussion | null>(null);
  const [settled, setSettled] = useState(false);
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
      .catch(() => undefined)
      .finally(() => {
        if (current === sequence.current) setSettled(true);
      });
  }, [enabled, orderId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useLiveRefresh(["jobs", "orders", "notifications"], reload);

  return { discussion, settled: enabled && settled, reload };
}
