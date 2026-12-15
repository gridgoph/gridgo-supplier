import { randomUUID } from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useReadVersion } from "@/hooks/useReadVersion";
import * as api from "@/lib/api";
import { printRequestError, REQUEST_CHANGED } from "@/lib/apiErrors";
import { liveGeneration } from "@/lib/live";
import { orderFlowOn, requestState, type Deal, type ShopReply } from "@/lib/printRequests";
import { oneOrderFlowOn, type NewReply } from "@/lib/newOrders";
import { serverNow } from "@/lib/serverClock";
import { askConfirm, type ConfirmRequest } from "@/store/sheets";

function unavailable(error: unknown) {
  return error instanceof api.ApiError && [403, 404, 405].includes(error.status);
}

// Home has already read the switch for this focus. Direct links, foreground
// refreshes and live hints must make their own fresh check.
export function useRequestRead<T>(read: () => Promise<T>, home = false, enabledFor: (settings: api.Settings) => boolean = orderFlowOn) {
  const [data, setData] = useState<T | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextRead = useReadVersion();
  // A reply only carries the deal. It cannot restore files after access was lost.
  const needsFullRead = useRef(true);
  const reload = useCallback(async (checked = false) => {
    const current = nextRead();
    try {
      const enabled = checked || enabledFor(await api.getSettings());
      if (!current()) return;
      const result = enabled ? await read() : null;
      if (!current()) return;
      needsFullRead.current = !result;
      setMissing(!result);
      setData(result);
      setError(null);
      return result;
    } catch (e) {
      if (!current()) return;
      const gone = unavailable(e);
      if (gone || (e instanceof api.ApiError && [401, 409].includes(e.status))) {
        needsFullRead.current = true;
        setData(null);
      }
      setMissing(gone);
      setError(gone ? null : printRequestError(e));
    }
  }, [read, nextRead, enabledFor]);
  const refresh = useCallback(() => reload(), [reload]);
  useFocusEffect(useCallback(() => {
    void reload(home);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
    });
    return () => sub.remove();
  }, [home, reload, refresh]));
  useLiveRefresh(["notifications", "settings"], refresh);

  function applyReply(update: (prior: T) => T) {
    if (needsFullRead.current) {
      void refresh();
      return;
    }
    nextRead();
    setError(null);
    setData((prior) => prior === null ? null : update(prior));
  }

  return { data, missing, error, refresh, applyReply };
}

export function usePrintRequest(id: string) {
  const read = useCallback(() => api.getPrintRequest(id), [id]);
  return useRequestDetail(id, read, api.replyToPrintRequest, orderFlowOn);
}

export function useNewOrder(id: string) {
  const read = useCallback(() => api.getNewOrder(id), [id]);
  return useRequestDetail(id, read, api.replyToNewOrder, oneOrderFlowOn);
}

function useRequestDetail<T extends { deal: Deal }, R extends ShopReply | NewReply>(
  id: string, read: () => Promise<T>,
  post: (id: string, version: number, reply: R, key: string) => Promise<T["deal"]>,
  enabledFor: (settings: api.Settings) => boolean,
) {
  const { data, missing, error, refresh: reload, applyReply } = useRequestRead(read, false, enabledFor);
  const [failure, setFailure] = useState<{ action: ShopReply["action"]; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const revision = useRef(data?.deal.version);
  useLayoutEffect(() => {
    revision.current = data?.deal.version;
    return () => { revision.current = undefined; };
  }, [data?.deal.version]);
  const attempt = useRef<{ input: string; key: string } | null>(null);

  const refresh = useCallback(async () => {
    const current = await reload();
    if (current) setFailure(null);
    return current;
  }, [reload]);

  async function send(reply: R, confirm?: ConfirmRequest): Promise<boolean> {
    if (!data || sending.current) return false;
    const generation = liveGeneration();
    const { deal } = data;
    sending.current = true;
    setBusy(true);
    setFailure(null);
    try {
      if (confirm && !(await askConfirm(confirm))) return false;
      if (generation !== liveGeneration()) return false;
      if (revision.current !== deal.version) {
        if (revision.current != null) setFailure({ action: reply.action, message: REQUEST_CHANGED });
        return false;
      }
      if (!["regular", "express", "agreed"].includes(requestState(deal, serverNow()))) {
        await refresh();
        return false;
      }
      // A dropped response can be replayed only for this exact revision and input.
      const input = JSON.stringify([id, deal.version, reply]);
      if (attempt.current?.input !== input) attempt.current = { input, key: randomUUID() };
      const result = await post(id, deal.version, reply, attempt.current.key);
      if (generation !== liveGeneration()) return false;
      attempt.current = null;
      applyReply((prior) => result.id === id && result.version >= prior.deal.version
        ? { ...prior, deal: result } : prior);
      return true;
    } catch (e) {
      if (generation !== liveGeneration()) return false;
      if (unavailable(e) || (e instanceof api.ApiError && e.status === 409)) {
        const latest = await reload();
        if (generation !== liveGeneration()) return false;
        // Another owner may have accepted first. The agreement is the result.
        if (reply.action === "accept_counter" && latest?.deal.status === "agreed") return false;
      }
      const accepting = reply.action === "accept" ? deal.priceMode : undefined;
      setFailure({ action: reply.action, message: printRequestError(e, accepting) });
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return { data, missing, error, refresh, send, busy, failure };
}
