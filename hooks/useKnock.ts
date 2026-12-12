import { useCallback, useEffect, useState } from "react";

import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useReadVersion } from "@/hooks/useReadVersion";
import * as api from "@/lib/api";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";

/** Another shop's knock, or GRIDGO's knock switch off (or an older GRIDGO). */
function isGone(e: unknown): boolean {
  return e instanceof api.ApiError && (e.status === 404 || e.status === 403);
}

/**
 * One knock (`GET /me/knocks/:id`), read on open and again on a refresh hint
 * from the push or the notifications stream — never polled. A `404` is
 * `missing`, not an error. A read that fails after one got through keeps the
 * knock on screen.
 */
export function useKnock(id: string | undefined) {
  const [knock, setKnock] = useState<api.ShopKnock | null>(null);
  const [loading, setLoading] = useState(Boolean(id));
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextRead = useReadVersion();

  const load = useCallback(async (): Promise<void> => {
    const current = nextRead();
    if (!id) return;
    return api.getKnock(id)
      .then((next) => {
        if (!current()) return;
        setKnock(next);
        setMissing(false);
        setError(null);
      })
      .catch((e: unknown) => {
        if (!current()) return;
        if (isGone(e)) setMissing(true);
        else setError(humanizeApiError(e, offlineMessage("open this knock")));
      })
      .finally(() => {
        if (current()) setLoading(false);
      });
  }, [id, nextRead]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefresh(["notifications", "orders"], load);

  return { knock, setKnock, loading, missing, error, reload: load };
}

/** The shop's waiting knocks (`GET /me/knocks`), for a grouped notice. */
export function useKnocks() {
  const [knocks, setKnocks] = useState<api.ShopKnock[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nextRead = useReadVersion();

  const load = useCallback(async (): Promise<void> => {
    const current = nextRead();
    return api.listKnocks()
      .then((next) => {
        if (!current()) return;
        setKnocks(next.knocks);
        setError(null);
      })
      .catch((e: unknown) => {
        if (!current()) return;
        // Switch off or an older GRIDGO: nobody can be knocking.
        if (isGone(e)) setKnocks([]);
        else setError(humanizeApiError(e, offlineMessage("load the knocks")));
      });
  }, [nextRead]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveRefresh(["notifications", "orders"], load);

  return { knocks, error, reload: load };
}
