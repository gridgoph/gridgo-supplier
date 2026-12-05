import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";

import * as api from "@/lib/api";
import { noPricesYet } from "@/lib/askPrice";

/**
 * Whether GRIDGO says the shop has no live Documents price yet
 * (`GET /me/express-settings` `askPrice.noPricesYet`, gridgo-api#530). Read on
 * every visit, so the banner goes once the prices are live. Owner only: a
 * failed or refused read is simply no banner.
 */
export function useNoPricesYet(enabled: boolean): boolean {
  const [missing, setMissing] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (!enabled) {
        setMissing(false);
        return;
      }
      let current = true;
      api
        .getExpressSettings()
        .then((settings) => {
          if (current) setMissing(noPricesYet(settings));
        })
        .catch(() => {
          if (current) setMissing(false);
        });
      return () => {
        current = false;
      };
    }, [enabled]),
  );
  return missing;
}
