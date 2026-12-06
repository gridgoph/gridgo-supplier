import * as api from "@/lib/api";
import { normalizeAddProducts, type AddProductsCatalogue } from "@/lib/addProducts";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import type { BoardOutcome } from "@/lib/listingsApi";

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
