import { useHomePrinter } from "@/store/homePrinter";
import { setupOwner, useSession } from "@/store/session";

/** Home checks shop kind on focus. Unknown, failed and home-printer reads stay closed. */
export function useSetupShop() {
  const owner = useSession(setupOwner);
  const storefront = useHomePrinter((s) => s.home === false && !s.error);
  return storefront ? owner : null;
}

export function stillSetupOwner(shopId: string) {
  const { home, error } = useHomePrinter.getState();
  return home === false && !error && setupOwner(useSession.getState()) === shopId;
}
