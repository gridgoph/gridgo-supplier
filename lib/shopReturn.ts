import { router } from "expo-router";

/** Minimal navigation shape needed to check whether a route sits on the parent stack. */
export type ParentStackNavigation = {
  getParent?: () => { getState?: () => { routes?: readonly { name?: string }[] } | undefined } | undefined;
};

/** Whether the parent stack already holds a route with `routeName`. */
export function hasRouteOnParentStack(
  navigation: ParentStackNavigation | null | undefined,
  routeName: string,
): boolean {
  const routes = navigation?.getParent?.()?.getState?.()?.routes;
  return Array.isArray(routes) && routes.some((route) => route?.name === routeName);
}

/**
 * Return to the shop's Products board after finishing a listing flow.
 *
 * When `catalogues` is already below the nested `shop` stack on the root stack,
 * `dismissTo` unwinds straight back to it so back never shows Products twice or
 * reopens the add screen. When the flow was entered without Products on the
 * stack (e.g., from Home or My shop's product rail), `replace` swaps the `shop`
 * stack for `/catalogues` so the shop lands cleanly on its board.
 */
export function returnToCatalogues(navigation: ParentStackNavigation | null | undefined): void {
  if (hasRouteOnParentStack(navigation, "catalogues")) {
    router.dismissTo("/catalogues");
  } else {
    router.replace("/catalogues");
  }
}
