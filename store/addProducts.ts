import { create } from "zustand";

import * as api from "@/lib/api";
import { addProductsSwitchedOn, type AddProductsCatalogue } from "@/lib/addProducts";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";

export type SwitchCheck = { status: "on" } | { status: "off" } | { status: "failed"; message: string };

/**
 * The new Add products flow (gridgo-supplier#347): whether it is switched on,
 * and the one draft every step reads.
 *
 * The draft is the ticks, kept per category so backing out to Category and
 * coming back finds them where the shop left them. It lives for one visit to
 * the flow: the Category step clears it when the shop leaves the flow. The
 * price step reads `picked[categoryCode]` and `catalogue` from here rather than
 * from route params, so a long list of ticks never rides in a URL.
 */
type AddProductsState = {
  /** `GET /settings` `addProducts.enabled === true`. Anything else, unread included, is off. */
  switchOn: boolean;
  refreshSwitch: () => Promise<SwitchCheck>;
  catalogue: AddProductsCatalogue | null;
  setCatalogue: (catalogue: AddProductsCatalogue) => void;
  /** Ticked template IDs per category code, in tick order. */
  picked: Record<string, string[]>;
  toggle: (categoryCode: string, templateId: string) => void;
  reset: () => void;
};

let inFlight: Promise<SwitchCheck> | null = null;

export const useAddProducts = create<AddProductsState>((set) => ({
  switchOn: false,
  refreshSwitch: () => {
    inFlight ??= api
      .getSettings()
      .then((settings): SwitchCheck => {
        const on = addProductsSwitchedOn(settings);
        set({ switchOn: on });
        return on ? { status: "on" } : { status: "off" };
      })
      .catch((error): SwitchCheck => {
        set({ switchOn: false });
        return {
          status: "failed",
          message: humanizeApiError(error, offlineMessage("load the products you can add")),
        };
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  },
  catalogue: null,
  setCatalogue: (catalogue) => set({ catalogue }),
  picked: {},
  toggle: (categoryCode, templateId) =>
    set((state) => {
      const current = state.picked[categoryCode] ?? [];
      const next = current.includes(templateId)
        ? current.filter((id) => id !== templateId)
        : [...current, templateId];
      return { picked: { ...state.picked, [categoryCode]: next } };
    }),
  reset: () => set({ picked: {}, catalogue: null }),
}));

const NONE: string[] = [];

/** The ticks for one category, stable when there are none. */
export function usePicked(categoryCode: string): string[] {
  return useAddProducts((state) => state.picked[categoryCode] ?? NONE);
}
