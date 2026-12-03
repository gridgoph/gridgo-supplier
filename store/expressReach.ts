import { create } from "zustand";

import * as api from "@/lib/api";
import { expressReach, type ExpressReach } from "@/lib/expressReach";
import { normalizeBoardPage } from "@/lib/listings";

/**
 * Whether any product takes Express, for the "Express on" chip, the To do
 * pill and the status sheet (UX review S-02). One capped read of the board,
 * like the kind-of-work picker's: a shop with more products than one page
 * reads `unknown` unless one on that page takes Express.
 */
type State = {
  reach: ExpressReach;
  load: () => Promise<void>;
  reset: () => void;
};

let generation = 0;

export const useExpressReach = create<State>((set) => ({
  reach: { kind: "unknown" },
  load: async () => {
    const mine = ++generation;
    let next: ExpressReach;
    try {
      next = expressReach(normalizeBoardPage(await api.listCatalogItems({ limit: 50 })));
    } catch {
      // Staff, an older GRIDGO or no signal: say nothing extra.
      next = { kind: "unknown" };
    }
    if (mine === generation) set({ reach: next });
  },
  reset: () => {
    generation += 1;
    set({ reach: { kind: "unknown" } });
  },
}));
