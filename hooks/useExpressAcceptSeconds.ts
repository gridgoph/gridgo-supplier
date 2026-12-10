import { useEffect, useState } from "react";

import * as api from "@/lib/api";
import { readAcceptanceSeconds } from "@/lib/express";

let known: number | null = null;

/**
 * How long a shop has to accept a new Express offer, from `GET /settings`
 * `shopMoney.acceptanceSeconds` (`lib/express.ts` `expressSwitchHint`). Null
 * until read, and after a failed read or on a GRIDGO that does not send it.
 */
export function useExpressAcceptSeconds(): number | null {
  const [seconds, setSeconds] = useState<number | null>(known);
  useEffect(() => {
    let live = true;
    api
      .getSettings()
      .then((settings) => {
        const value = readAcceptanceSeconds(settings.shopMoney);
        if (value == null) return;
        known = value;
        if (live) setSeconds(value);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return seconds;
}
