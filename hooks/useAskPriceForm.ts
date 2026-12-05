import { useCallback, useEffect, useRef, useState } from "react";

import * as api from "@/lib/api";
import { askPriceError } from "@/lib/apiErrors";
import type { AskPriceForm } from "@/lib/askPrice";

export type AskPriceFormRead = {
  form: AskPriceForm | null;
  loading: boolean;
  error: string | null;
  /** GRIDGO says the form is closed to this shop: time up, not the Owner, or gone. */
  closed: string | null;
  retry: () => void;
};

/** `GET /orders/:id/express/ask-price` (`lib/askPrice.ts`); read once, again on retry. Nothing is read while disabled. */
export function useAskPriceForm(orderId: string, enabled: boolean): AskPriceFormRead {
  const [form, setForm] = useState<AskPriceForm | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState<string | null>(null);
  const run = useRef(0);

  const load = useCallback(async () => {
    if (!enabled) return;
    const mine = ++run.current;
    await api
      .getAskPriceForm(orderId)
      .then((next) => {
        if (mine !== run.current) return;
        if (next) setForm(next);
        else setError("GRIDGO sent prices this app can't read. Update GRIDGO Supplier, then try again.");
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (mine !== run.current) return;
        const refusal = askPriceError(e, "load");
        if (refusal.closed) setClosed(refusal.message);
        else setError(refusal.message);
        setLoading(false);
      });
  }, [enabled, orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  const retry = useCallback(() => {
    setLoading(true);
    setError(null);
    void load();
  }, [load]);

  return { form, loading, error, closed, retry };
}
