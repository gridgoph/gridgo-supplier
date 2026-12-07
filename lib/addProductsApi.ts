import * as api from "@/lib/api";
import {
  addProductsAutoApprove,
  addProductsSwitchedOn,
  normalizeAddProducts,
  normalizeShopLines,
  type AddProductsCatalogue,
  type ShopServiceLine,
} from "@/lib/addProducts";
import { addProductsRefusal, humanizeApiError, offlineMessage, type AddProductsRefusal } from "@/lib/apiErrors";
import type { BoardOutcome } from "@/lib/listingsApi";

/**
 * Fresh read of `GET /settings` for the Add products switch.
 * Never cached across visits: a failed, absent or false read always means off,
 * so the shop stays on today's `app/shop/add.tsx` flow.
 */
export async function checkAddProductsSwitch(): Promise<boolean> {
  return (await readAddProductsSwitch()).enabled;
}

/** The same read, with `autoApprove` for Review's "as soon as you save" line. */
export async function readAddProductsSwitch(): Promise<{ enabled: boolean; autoApprove: boolean }> {
  try {
    const settings = await api.getSettings();
    return { enabled: addProductsSwitchedOn(settings), autoApprove: addProductsAutoApprove(settings) };
  } catch {
    return { enabled: false, autoApprove: false };
  }
}

/**
 * `GET /me/add-products` with the board's three outcomes: a 404 or 405 is
 * `not_open_yet` (a GRIDGO before the release), and the screen answers it by
 * handing the shop back to today's add flow, never with a red error.
 */
export async function loadAddProducts(): Promise<BoardOutcome<AddProductsCatalogue>> {
  try {
    return { status: "ok", value: normalizeAddProducts(await api.getAddProducts()) };
  } catch (error) {
    if (error instanceof api.ApiError && (error.status === 404 || error.status === 405)) {
      return { status: "not_open_yet" };
    }
    return { status: "failed", message: humanizeApiError(error, offlineMessage("load the products you can add")) };
  }
}

/**
 * `GET /me/template-products/:id` to prefill an already-added service's price
 * table (e.g. an existing Plans table reached through the Express pair) so it
 * is updated rather than duplicated.
 */
export async function loadExistingAddProductsTable(itemId: string): Promise<BoardOutcome<unknown>> {
  try {
    return { status: "ok", value: await api.getTemplateProduct(itemId) };
  } catch (error) {
    // The listing is gone (or never was the shop's): no second read will find it.
    if (error instanceof api.ApiError && error.status === 404) return { status: "not_open_yet" };
    return { status: "failed", message: humanizeApiError(error, offlineMessage("load your current prices")) };
  }
}

/**
 * The shop's service lines with their versions (`GET /me/supplier-services`):
 * "Same for all my services" names every one, and a category with two lines
 * saves under the live one (CEO Q4).
 */
export async function loadShopLines(): Promise<BoardOutcome<ShopServiceLine[]>> {
  try {
    return { status: "ok", value: normalizeShopLines(await api.listMyCatalogServices()) };
  } catch (error) {
    return { status: "failed", message: humanizeApiError(error, offlineMessage("load your services")) };
  }
}

export type SaveVisitOutcome =
  | { status: "ok"; value: unknown }
  | { status: "refused"; refusal: AddProductsRefusal }
  | { status: "failed"; message: string };

/** `POST /me/add-products/save`, once. A dead connection keeps every entry for the next try. */
export async function sendAddProductsSave(body: Record<string, unknown>, idempotencyKey: string): Promise<SaveVisitOutcome> {
  try {
    return { status: "ok", value: await api.saveAddProducts(body, idempotencyKey) };
  } catch (error) {
    const refusal = addProductsRefusal(error);
    if (refusal) return { status: "refused", refusal };
    return { status: "failed", message: humanizeApiError(error, offlineMessage("save your products")) };
  }
}
