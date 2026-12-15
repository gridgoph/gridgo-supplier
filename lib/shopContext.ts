/**
 * The API remembers the last selection across devices. Pin this screen's
 * requests to its own shop until a fresh supplier projection replaces it.
 * Kept in memory only so a cold sign-in follows the server's saved choice.
 */
let currentShop: string | null = null;

export function setCurrentShop(id: string | null) {
  currentShop = id;
}

export function shopHeaders(shopId = currentShop): Record<string, string> {
  return shopId ? { "X-GRIDGO-Shop-Id": shopId } : {};
}
