import { useEffect, useState } from "react";
import { router, type Href } from "expo-router";

import { liveGeneration } from "@/lib/live";
import type { AddProductsCatalogue } from "@/lib/addProducts";
import { useAddProducts, useAddProductsVisit, type AddProductsLoadStatus } from "@/store/addProducts";

const OLD_FLOW = "/shop/add" as Href;
const CATEGORY_START = "/shop/add-products" as Href;

/**
 * A later Add products step (Files, Review) joins the visit that is already
 * open. Opened cold (a deep link, a refresh) it has no entries to show, so it
 * proves the switch and starts again at Category, or hands the shop to
 * today's add flow when the switch is off: the same rule as Prices.
 */
export function useAddProductsStep(): {
  ready: boolean;
  liveGen: number;
  catalogue: AddProductsCatalogue | null;
  loadStatus: AddProductsLoadStatus;
  loadError: string | null;
  retry: () => void;
} {
  const [verifiedVisitGen] = useState<number | null>(() => {
    const current = useAddProducts.getState();
    const gen = liveGeneration();
    return current.activeScreens > 0 && current.catalogue && current.generation === gen ? gen : null;
  });
  const { liveGen, catalogue, loadStatus, loadError } = useAddProductsVisit();
  const [attempt, setAttempt] = useState(0);
  const ready = verifiedVisitGen !== null && verifiedVisitGen === liveGen && catalogue !== null;

  useEffect(() => {
    if (verifiedVisitGen !== null && verifiedVisitGen === liveGen) return;
    let active = true;
    void useAddProducts
      .getState()
      .loadForVisit(liveGen)
      .then((outcome) => {
        if (!active || liveGeneration() !== liveGen) return;
        if (outcome === "not_open_yet") router.replace(OLD_FLOW);
        else if (outcome === "ready") router.replace(CATEGORY_START);
      });
    return () => {
      active = false;
    };
  }, [attempt, liveGen, verifiedVisitGen]);

  return { ready, liveGen, catalogue, loadStatus, loadError, retry: () => setAttempt((n) => n + 1) };
}
