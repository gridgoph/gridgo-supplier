import { useReadVersion } from "@/hooks/useReadVersion";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useCallback, useEffect, useState } from "react";

import * as api from "@/lib/api";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";

type JobState = {
  job: api.Order | null;
  loading: boolean;
  revoked: boolean;
  error: string | null;
  reload: () => Promise<void>;
  /**
   * Read again and say whether GRIDGO answered: the job, or that it is not
   * this shop's any more (403/404). False when the read did not get through,
   * and the job held is the last one seen.
   */
  refresh: () => Promise<boolean>;
  /**
   * Read again without drawing the loading state: for a screen that already
   * shows the job and must keep what it has on screen (a refusal under the
   * action, a notice) while the read is out.
   */
  quietReload: () => Promise<void>;
};

/**
 * One job, loaded by id.
 *
 * Every flow screen opens on the current server state rather than a copy passed
 * through navigation params — a job that moved while the shop was on another
 * screen must not be actioned from a stale card.
 */
export function useJob(id: string | undefined): JobState {
  const [job, setJob] = useState<api.Order | null>(null);
  const [revoked, setRevoked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestedId, setRequestedId] = useState(id);

  // A changed link starts loading before paint, without an effect-only render.
  if (requestedId !== id) {
    setRequestedId(id);
    setRevoked(false);
    setJob(null);
    setLoading(true);
  }

  const nextRead = useReadVersion();
  const load = useCallback(async (): Promise<boolean> => {
    const current = nextRead();
    if (!id) return false;
    return api.getOrder(id)
      .then((job) => {
        if (current()) {
          setRevoked(false);
          setJob(job);
          setError(null);
        }
        return true;
      })
      .catch((e: unknown) => {
        const gone = e instanceof api.ApiError && (e.status === 403 || e.status === 404);
        if (current()) {
          setRevoked(gone);
          if (gone) setJob(null);
          setError(humanizeApiError(e, offlineMessage("open this job")));
        }
        return gone;
      })
      .finally(() => {
        if (current()) setLoading(false);
      });
  }, [id, nextRead]);

  const reload = useCallback(async () => {
    setLoading(true);
    await load();
  }, [load]);

  const quietReload = useCallback(async () => {
    await load();
  }, [load]);

  const refresh = useCallback(async () => {
    setLoading(true);
    return load();
  }, [load]);

  useLiveRefresh(["orders", "jobs", "dispatch", "escalations", "claims", "payouts"], reload);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    job,
    revoked,
    loading: Boolean(id) && loading,
    error: id ? error : "This job link is incomplete. Open the job from Jobs or Schedule.",
    reload,
    refresh,
    quietReload,
  };
}
