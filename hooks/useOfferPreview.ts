import { useEffect, useMemo, useState } from "react";
import { previewNewOrderOffer } from "@/lib/api";
import { ApiError, earliestOfferTime, printRequestError } from "@/lib/apiErrors";
import { hasShopPay } from "@/lib/printRequests";

// Only GRIDGO knows the final shop pay, including options and the selected
// speed. A changed rate, ready time or revision invalidates it on this render.
export function useOfferPreview(id: string, expectedVersion: number, unitMinor: number | null, readyAt: string | null) {
  const input = useMemo(() => unitMinor && readyAt ? { expectedVersion, unitMinor, readyAt } : null,
    [expectedVersion, unitMinor, readyAt]);
  const [result, setResult] = useState<{
    id: string; input: typeof input; pay?: number; error?: string; earliestReadyAt?: string;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!input) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { shopPayMinor } = await previewNewOrderOffer(id, input, controller.signal);
        if (controller.signal.aborted) return;
        setResult(hasShopPay(shopPayMinor) ? { id, input, pay: shopPayMinor }
          : { id, input, error: "Shop pay is unavailable. Check the total again." });
      } catch (error) {
        if (controller.signal.aborted) return;
        const detail = error instanceof ApiError ? printRequestError(error) : "Check your connection and try again.";
        setResult({ id, input, earliestReadyAt: earliestOfferTime(error), error: `Couldn’t check your shop pay. ${detail}` });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [id, input, attempt]);

  const current = result?.id === id && result.input === input ? result : null;
  return {
    earliestReadyAt: current?.earliestReadyAt,
    pay: current?.pay, error: current?.error, loading: !!input && !current,
    retry: () => { setResult(null); setAttempt(n => n + 1); },
  };
}
