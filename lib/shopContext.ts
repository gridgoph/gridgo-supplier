/**
 * The API remembers the last selection across devices. Pin this screen's
 * requests to its own shop until a fresh supplier projection replaces it.
 * Kept in memory only so a cold sign-in follows the server's saved choice.
 */
let currentShop: string | null = null;

/** An owner's own projection can omit shopId. */
export function activeShopId(user: { id: string; shopId?: string } | null): string | null {
  return user?.shopId ?? user?.id ?? null;
}

/** Local decisions belong to both the login and the shop it is working for. */
export function shopAccountKey(user: { id: string; shopId?: string } | null): string | null {
  if (!user) return null;
  return user.shopId && user.shopId !== user.id ? `${user.id}:${user.shopId}` : user.id;
}

export function setCurrentShop(id: string | null) {
  currentShop = id;
}

export function shopHeaders(shopId = currentShop): Record<string, string> {
  return shopId ? { "X-GRIDGO-Shop-Id": shopId } : {};
}
