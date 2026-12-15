import { randomUUID } from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";

import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useReadVersion } from "@/hooks/useReadVersion";
import * as api from "@/lib/api";
import { printRequestError } from "@/lib/apiErrors";
import { liveGeneration } from "@/lib/live";
import { orderFlowOn, requestState, type Deal, type ShopReply } from "@/lib/printRequests";
import { serverNow } from "@/lib/serverClock";
import { askConfirm, type ConfirmRequest } from "@/store/sheets";

function unavailable(error: unknown) {
  return error instanceof api.ApiError && [403, 404, 405].includes(error.status);
}

// Home has already read the switch for this focus. Direct links, foreground
// refreshes and live hints must make their own fresh check.
export function useRequestRead<T>(read: () => Promise<T>, home = false) {
  const [data, setData] = useState<T | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextRead = useReadVersion();
  const reload = useCallback(async (checked = false) => {
    const current = nextRead();
    try {
      const enabled = checked || orderFlowOn(await api.getSettings());
      if (!current()) return;
      const result = enabled ? await read() : null;
      if (!current()) return;
      setMissing(!result);
      setData(result);
      setError(null);
      return result;
    } catch (e) {
      if (!current()) return;
      setData(null);
      setMissing(unavailable(e));
      setError(unavailable(e) ? null : printRequestError(e));
    }
  }, [read, nextRead]);
  const refresh = useCallback(() => reload(), [reload]);
  useFocusEffect(useCallback(() => {
    void reload(home);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
    });
    return () => sub.remove();
  }, [home, reload, refresh]));
  useLiveRefresh(["notifications", "settings"], refresh);
  return { data, missing, error, refresh, setData, nextRead };
}

export function usePrintRequest(id: string) {
  const read = useCallback(() => api.getPrintRequest(id), [id]);
  const { data, missing, error, refresh, nextRead, setData } = useRequestRead(read);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const attempt = useRef<{ input: string; key: string } | null>(null);

  async function send(reply: ShopReply, confirm?: ConfirmRequest): Promise<boolean> {
    if (!data || sending.current) return false;
    const generation = liveGeneration();
    const { deal } = data;
    sending.current = true;
    setBusy(true);
    setFailure(null);
    try {
      if (confirm && !(await askConfirm(confirm))) return false;
      if (generation !== liveGeneration()) return false;
      if (!["regular", "express", "agreed"].includes(requestState(deal, serverNow()))) {
        await refresh();
        return false;
      }
      // A dropped response can be replayed only for this exact revision and input.
      const input = JSON.stringify([id, deal.version, reply]);
      if (attempt.current?.input !== input) attempt.current = { input, key: randomUUID() };
      const result: Deal = await api.replyToPrintRequest(id, deal.version, reply, attempt.current.key);
      if (generation !== liveGeneration()) return false;
      attempt.current = null;
      nextRead();
      setData((prior) => prior && result.id === id && result.version >= prior.deal.version
        ? { ...prior, deal: result } : prior);
      return true;
    } catch (e) {
      if (generation !== liveGeneration()) return false;
      setFailure(printRequestError(e));
      if (unavailable(e) || (e instanceof api.ApiError && e.status === 409)) await refresh();
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return { data, missing, error, refresh, send, busy, failure };
}
