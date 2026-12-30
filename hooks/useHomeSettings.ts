import { oneOrderFlowOn } from "@/lib/newOrders";
import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";

import { knockOn } from "@/lib/knock";
import { orderFlowOn } from "@/lib/printRequests";
import * as api from "@/lib/api";
import { addProductsSwitchedOn, hasSavedAddProducts } from "@/lib/addProducts";
import { loadAddProducts } from "@/lib/addProductsApi";
import { askPriceSwitchedOn, noPricesYet } from "@/lib/askPrice";

/**
 * Home's Ask price read, and what the Owner's floor takes from it.
 *
 * - `noPricesYet`: GRIDGO says the shop has no live Documents price yet
 *   (`GET /me/express-settings` `askPrice.noPricesYet`, gridgo-api#530), shown
 *   only while Ask price is on (`expressAskPriceVisible`). Read on every
 *   visit, so the banner goes once the prices are live.
 * - `addProductsOn`: the Add products switch (`addProducts.shopFlowEnabled`), for
 *   Home's "Change prices or times" (CEO answer of 7 December 2026, Q5).
 *
 * `askPrice` reads both. `addProducts` reads `GET /settings` alone, and Home
 * passes it only where the entry may show: for an approved Owner that read is
 * the Ask price one already made, and a shop still with Operations (no Ask
 * price read) makes one settings read only when its board page shows an Add
 * products listing or cannot tell (a longer board), since Review promised it
 * this entry. A complete page with none makes no read.
 * The switch counts only once this focus's read has settled: an "on" from an
 * earlier visit shows nothing while the new read is out. Owner only: a failed
 * or refused read is no banner and no entry.
 */
export function useHomeSettings(askPrice: boolean, addProducts: boolean, attempt = 0) {
  const [readAttempt, setReadAttempt] = useState(-1);
  const [settingsFailed, setSettingsFailed] = useState(false);
  const [newOrdersOn, setNewOrdersOn] = useState<boolean | null>(null);
  const [knocksOn, setKnocksOn] = useState(false);
  const [requestsOn, setRequestsOn] = useState(false);
  const [missing, setMissing] = useState(false);
  const [switchOn, setSwitchOn] = useState(false);
  // Whether to read at all: an approved Owner's read is the Ask price one, so the entry never adds another.
  const read = askPrice || addProducts;
  useFocusEffect(
    useCallback(() => {
      setSettingsFailed(false);
      setSwitchOn(false);
      setKnocksOn(false);
      setRequestsOn(false);
      setNewOrdersOn(null);
      if (!askPrice) setMissing(false);
      if (!read) return;
      let current = true;
      const platform = api.getSettings();
      platform
        .then((settings) => {
          if (!current) return;
          if (!settings) throw new Error("Missing settings");
          setReadAttempt(attempt);
          setSwitchOn(addProductsSwitchedOn(settings));
          setNewOrdersOn(askPrice && oneOrderFlowOn(settings));
          setKnocksOn(askPrice && knockOn(settings));
          setRequestsOn(askPrice && orderFlowOn(settings));
        })
        .catch(() => {
          if (!current) return;
          setReadAttempt(attempt);
          setSettingsFailed(askPrice);
          setNewOrdersOn(false);
        });
      if (!askPrice) {
        return () => {
          current = false;
        };
      }
      Promise.all([platform, api.getExpressSettings()])
        .then(([settings, express]) => {
          if (current) setMissing(askPriceSwitchedOn(settings) && noPricesYet(express));
        })
        .catch(() => {
          if (current) setMissing(false);
        });
      return () => {
        current = false;
      };
    }, [read, askPrice, attempt]),
  );
  const checkingOrders = askPrice && (newOrdersOn === null || attempt !== readAttempt);
  return {
    checkingOrders, settingsFailed: !checkingOrders && settingsFailed,
    newOrdersOn: askPrice && !checkingOrders && !!newOrdersOn,
    knocksOn: askPrice && !checkingOrders && knocksOn,
    requestsOn: askPrice && !checkingOrders && requestsOn,
    noPricesYet: missing, addProductsOn: addProducts && switchOn,
  };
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
