import { router } from "expo-router";
import { View } from "react-native";

import { PlayOptInCard } from "@/components/PlayOptInCard";
import { optInCardVisible, PLAY_OPTIN_ROUTE } from "@/lib/playOptIn";
import { playOptInInstall, usePlayOptIn } from "@/store/playOptIn";
import { useSession } from "@/store/session";

export function HomePlayOptInCard() {
  const userId = useSession((s) => s.user?.id ?? null);
  const state = usePlayOptIn((s) => (s.owner === userId ? s.state : null));
  const closed = usePlayOptIn((s) => s.closed);
  if (closed || !optInCardVisible(state, playOptInInstall())) return null;

  return (
    <View className="mt-6">
      <PlayOptInCard
        onShown={() => usePlayOptIn.getState().shown()}
        onOpen={() => router.push(`${PLAY_OPTIN_ROUTE}?from=card`)}
        onDismiss={() => usePlayOptIn.getState().dismiss()}
      />
    </View>
  );
}
