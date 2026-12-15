import { useEffect, useState } from "react";

import { getSettings } from "@/lib/api";
import { orderFlowOn } from "@/lib/printRequests";

/** Shared job screens only need the switch for a coded spec or an ended offer. */
export function useOrderFlowEnabled(needed: boolean) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (!needed) return;
    let current = true;
    getSettings().then(
      (settings) => { if (current) setEnabled(orderFlowOn(settings)); },
      () => { if (current) setEnabled(false); },
    );
    return () => { current = false; };
  }, [needed]);
  return needed && enabled;
}
