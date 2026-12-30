import { ShopPhotosEditor } from "@/components/myshop/ShopPhotosEditor";
import { useSetupShop } from "@/hooks/useSetupShop";
import { actingContextKey, useSession } from "@/store/session";

export default function ShopPhotos() {
  const shopId = useSetupShop();
  const actor = useSession(actingContextKey);
  return shopId ? <ShopPhotosEditor key={actor} shopId={shopId} /> : null;
}
