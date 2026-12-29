import { useCallback, useState } from "react";
import { useFocusEffect, type Href } from "expo-router";

import { checkAddProductsSwitch } from "@/lib/addProductsApi";

const OLD_FLOW = "/shop/add" satisfies Href;
const NEW_FLOW = "/shop/add-products" satisfies Href;

/**
 * Where an "Add a product" control opens: the new Add products flow only when
 * this focus's own `GET /settings` check reads `addProducts.shopFlowEnabled === true`,
 * today's `app/shop/add.tsx` otherwise. Leaving focus clears the local flag so
 * a pending or failed check on the next visit always defaults to today's flow.
 */
export function useAddProductsHref(): typeof OLD_FLOW | typeof NEW_FLOW {
  const [enabled, setEnabled] = useState(false);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void checkAddProductsSwitch().then((on) => {
        if (active) setEnabled(on);
      });
      return () => {
        active = false;
        setEnabled(false);
      };
    }, []),
  );
  return enabled ? NEW_FLOW : OLD_FLOW;
}
