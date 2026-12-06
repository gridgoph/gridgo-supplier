import { useCallback } from "react";
import { useFocusEffect, type Href } from "expo-router";

import { useAddProducts } from "@/store/addProducts";

const OLD_FLOW = "/shop/add" as Href;
const NEW_FLOW = "/shop/add-products" as Href;

/**
 * Where an "Add a product" control opens: the new Add products flow only when
 * GRIDGO's switch reads exactly on, today's `app/shop/add.tsx` otherwise. Reads
 * the switch on every focus, so turning it off takes the new flow away at the
 * next visit. Until the read answers, the control opens today's flow.
 */
export function useAddProductsHref(): Href {
  const on = useAddProducts((state) => state.switchOn);
  const refresh = useAddProducts((state) => state.refreshSwitch);
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );
  return on ? NEW_FLOW : OLD_FLOW;
}
