import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";

import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { ApiError, getShopCode, requestShopSign } from "@/lib/api";
import { liveGeneration } from "@/lib/live";
import { saveShopPrint } from "@/lib/saveShopPrint";
import type { ShopCode, ShopPrint } from "@/lib/shopCode";
import { shopCodeAccess, useSession } from "@/store/session";

type Action = "request" | ShopPrint;
const unavailable = "Your shop QR isn’t available right now.";

/** Mount only for the eligible owner, keyed by the current shop. */
export function useShopCode(shopId: string) {
  const [row, setRow] = useState<ShopCode | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [message, setMessage] = useState("");
  const sequence = useRef(0);
  const acting = useRef(false);
  const run = useCallback(async (action?: Action, code?: string) => {
    if (acting.current || shopCodeAccess(useSession.getState()) !== shopId) return;
    const generation = liveGeneration();
    const request = ++sequence.current;
    const current = () => sequence.current === request && liveGeneration() === generation &&
      shopCodeAccess(useSession.getState()) === shopId;
    acting.current = !!action;
    setBusy(action ?? null);
    setMessage("");
    try {
      if (action && action !== "request" && code) {
        const saved = await saveShopPrint(action, code, current);
        if (saved && current()) setMessage("Print file ready.");
      } else {
        const next = await (action === "request" ? requestShopSign(shopId) : getShopCode(shopId));
        if (!current()) return;
        setRow(next);
        if (action === "request" && next.signStatus === "requested") {
          setMessage("GRIDGO will contact you about the sign.");
        }
      }
    } catch (error) {
      if (!current()) return;
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
        setRow(null);
        setMessage(unavailable);
        void useSession.getState().refresh();
      } else if (action) {
        setMessage(action === "request" ? "Couldn’t request a sign. Try again." : "Couldn’t save the file. Try again.");
      } else {
        setRow(null);
        setMessage("Couldn’t load your shop QR. Check your connection and try again.");
      }
    } finally {
      if (request === sequence.current) {
        acting.current = false;
        setBusy(null);
      }
    }
  }, [shopId]);

  useFocusEffect(useCallback(() => {
    void run();
    return () => {
      ++sequence.current;
      acting.current = false;
    };
  }, [run]));
  useLiveRefresh(["identity", "settings"], () => run());

  return { row, message, busy, retry: () => run(), act: (action: Action) => row && run(action, row.code) };
}
