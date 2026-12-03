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
 * `settled` is true once a read has answered since it was last enabled, so a
 * screen can hold its actions until it knows where things stand instead of
 * drawing a stale offer. `failed` says the last read did not get through, so
 * the screen can offer to try again rather than wait.
 */
export function usePriceDiscussion(orderId: string | undefined, enabled: boolean) {
  const [discussion, setDiscussion] = useState<PriceDiscussion | null>(null);
  const [settled, setSettled] = useState(false);
  const [failed, setFailed] = useState(false);
  const sequence = useRef(0);

  const reload = useCallback(async () => {
    if (!orderId || !enabled) return;
    const current = ++sequence.current;
    await api
      .getPriceDiscussion(orderId)
      .then((next) => {
        if (current !== sequence.current) return;
        setDiscussion(next);
        setSettled(true);
        setFailed(false);
      })
      // GRIDGO refusing the read is still an answer; a read that did not get
      // through keeps what is held and says so.
      .catch((error: unknown) => {
        if (current !== sequence.current) return;
        if (error instanceof api.ApiError && (error.status === 403 || error.status === 404)) {
          setSettled(true);
          setFailed(false);
        } else {
          setFailed(true);
        }
      });
  }, [enabled, orderId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useLiveRefresh(["jobs", "orders", "notifications"], reload);

  return { discussion, settled: enabled && settled, failed: enabled && failed && !settled, reload };
}
