import { useEffect, useState } from "react";

import * as api from "@/lib/api";
import { priceLoweringSwitchedOn } from "@/lib/priceLowering";

/**
 * GRIDGO's `expressPriceLoweringEnabled`, read from `GET /settings` each time
 * a screen that can lower a price opens (`lib/priceLowering.ts`). Off until
 * the read answers `true`: an older GRIDGO, a failed read and a read still out
 * all leave the form going up only, exactly as before. `ask` false (Staff, a
 * job that is not Express) makes no read.
 */
export function usePriceLoweringSwitch(ask: boolean): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!ask) return;
    let live = true;
    api
      .getSettings()
      .then((settings) => {
        if (live) setOn(priceLoweringSwitchedOn(settings));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [ask]);
  return ask && on;
}
