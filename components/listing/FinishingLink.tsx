import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { SecondaryButton } from "@/components/SecondaryButton";
import { getSettings } from "@/lib/api";
import { supportsFinishing } from "@/lib/finishing";
import type { Listing } from "@/lib/listings";
import { oneOrderFlowOn } from "@/lib/newOrders";
import { isShopOwner, useSession } from "@/store/session";

export function FinishingLink({ listing, disabled, dirty }: {
  listing: Listing; disabled: boolean; dirty?: boolean;
}) {
  const owner = useSession(s => isShopOwner(s.user));
  const eligible = owner && supportsFinishing(listing);
  const [enabled, setEnabled] = useState(false);
  useFocusEffect(useCallback(() => {
    setEnabled(false);
    if (!eligible) return;
    let current = true;
    void getSettings().then(settings => {
      if (current) setEnabled(oneOrderFlowOn(settings));
    }).catch(() => undefined);
    return () => { current = false; };
  }, [eligible]));
  if (!eligible || !enabled) return null;
  return (
    <View className="gap-1">
      <SecondaryButton label={listing.pricedByColour ? "Finishing prices" : "Finishing and rush prices"}
        disabled={disabled || dirty}
        onPress={() => router.push({ pathname: "/shop/[id]/finishing", params: { id: listing.id } })} />
      {dirty ? <Text className="text-caption text-text-secondary">Save your changes first.</Text> : null}
    </View>
  );
}
