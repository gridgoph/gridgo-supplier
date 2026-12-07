import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";

import * as api from "@/lib/api";
import { addProductsSwitchedOn, hasSavedAddProducts } from "@/lib/addProducts";
import { loadAddProducts } from "@/lib/addProductsApi";
import { askPriceSwitchedOn, noPricesYet } from "@/lib/askPrice";

/**
 * Home's one `GET /settings` read, and what the Owner's floor takes from it.
 *
 * - `noPricesYet`: GRIDGO says the shop has no live Documents price yet
 *   (`GET /me/express-settings` `askPrice.noPricesYet`, gridgo-api#530), shown
 *   only while Ask price is on (`expressAskPriceVisible`). Read on every
 *   visit, so the banner goes once the prices are live.
 * - `addProductsOn`: the Add products switch (`addProducts.enabled`), for
 *   Home's "Change prices or times" (CEO answer of 7 December 2026, Q5).
 *
 * `askPrice` reads both; `addProducts` alone reads settings only, so a shop
 * Home asks about Ask price costs no extra request for the Add products
 * switch. Owner only: a failed or refused read is no banner and no entry.
 */
export function useHomeSettings(askPrice: boolean, addProducts: boolean): { noPricesYet: boolean; addProductsOn: boolean } {
  const [missing, setMissing] = useState(false);
  const [switchOn, setSwitchOn] = useState(false);
  const read = askPrice || addProducts;
  useFocusEffect(
    useCallback(() => {
      if (!read) {
        setMissing(false);
        setSwitchOn(false);
        return;
      }
      let current = true;
      Promise.all([api.getSettings(), askPrice ? api.getExpressSettings() : Promise.resolve(null)])
        .then(([platform, settings]) => {
          if (!current) return;
          setMissing(Boolean(askPrice && settings && askPriceSwitchedOn(platform) && noPricesYet(settings)));
          setSwitchOn(addProductsSwitchedOn(platform));
        })
        .catch(() => {
          if (!current) return;
          setMissing(false);
          setSwitchOn(false);
        });
      return () => {
        current = false;
      };
    }, [read, askPrice]),
  );
  return { noPricesYet: missing, addProductsOn: addProducts && switchOn };
}

/**
 * Whether the shop has saved services to change (CEO answer of 7 December
 * 2026, Q5). `onBoard` is what the board page Home already holds says
 * (`savedAddProductsOnBoard`); only when that page is not the whole board, and
 * only while the switch is on, is `GET /me/add-products` read to settle it.
 */
export function useSavedAddProducts(switchOn: boolean, onBoard: boolean | null): boolean {
  const [read, setRead] = useState(false);
  const ask = switchOn && onBoard === null;
  useFocusEffect(
    useCallback(() => {
      if (!ask) {
        setRead(false);
        return;
      }
      let current = true;
      void loadAddProducts().then((outcome) => {
        if (current) setRead(outcome.status === "ok" && hasSavedAddProducts(outcome.value));
      });
      return () => {
        current = false;
      };
    }, [ask]),
  );
  if (!switchOn) return false;
  return onBoard ?? read;
}
