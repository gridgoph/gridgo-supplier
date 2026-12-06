import * as api from "@/lib/api";
import { addProductsSwitchedOn, normalizeAddProducts, type AddProductsCatalogue } from "@/lib/addProducts";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import type { BoardOutcome } from "@/lib/listingsApi";

/**
 * Fresh read of `GET /settings` for the Add products switch.
 * Never cached across visits: a failed, absent or false read always means off,
 * so the shop stays on today's `app/shop/add.tsx` flow.
 */
export async function checkAddProductsSwitch(): Promise<boolean> {
  try {
    return addProductsSwitchedOn(await api.getSettings());
  } catch {
    return false;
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
    return { status: "failed", message: humanizeApiError(error, offlineMessage("load your current prices")) };
  }
}
