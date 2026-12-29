import { useCallback, useEffect, useState } from "react";
import { AppState, Linking, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { UpdateSupportConversation } from "@/components/SupportChatConversation";
import { Screen } from "@/components/Screen";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { G, Path, Rect } from "react-native-svg";

import { colors } from "@/constants/theme";
import { useAlertStream } from "@/hooks/useAlertStream";
import { installChannel } from "@/lib/buildDistribution";
import { openRelease, supplierUpdate } from "@/lib/releasePush";
import { isShopOwner, useSession } from "@/store/session";
import { shopAccountKey } from "@/lib/shopContext";

function Printer() {
  return (
    <Svg width={110} height={110} viewBox="0 0 44 44">
      <G fill={colors.light.surface} stroke={colors.light.textPrimary} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M11 18V4q0-2 2-2h13l7 7v9" />
        <Path d="M26 2v7h7" fill={colors.light.actionYellow} />
        <Rect x={3} y={13} width={38} height={22} rx={6} />
        <Path d="M16 19v1m12-1v1m-9 1q3 4 6 0" fill="none" />
        <Path d="M9 29h26" strokeWidth={4.5} />
        <Path d="M12 29h20l-2 12H8q3-2 4-12Z" fill={colors.light.actionYellow} />
        <Path d="M16 35h9" strokeWidth={2} />
      </G>
    </Svg>
  );
}

/** Replaces the navigator, including any open offer or optional update sheet. */
export function RequiredUpdate() {
  const user = useSession((state) => state.user);
  const [invalidated, setInvalidated] = useState<typeof user>(null);
  // Hide owner messages immediately, even when the role read is slow or fails.
  // Only a fresh projection may give this login owner chat again.
  const onInvalidated = useCallback(() => setInvalidated(useSession.getState().user), []);
  useAlertStream(true, { onInvalidated });
  const owner = isShopOwner(user) && invalidated !== user;
  // Losing the owner role also closes the current conversation and its draft.
  const scope = JSON.stringify([shopAccountKey(user), user?.shopRole ?? "owner", owner]);
  return <UpdateScreen key={scope} owner={owner} />;
}

function UpdateScreen({ owner }: { owner: boolean }) {
  const { top, bottom, left, right } = useSafeAreaInsets();
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const check = useCallback(async () => {
    setChecking(true);
    const before = useSession.getState();
    await before.refresh();
    setChecking(false);
    setMessage(useSession.getState().user === before.user
      ? "Couldn’t check for updates. Check your connection and try again."
      : "This version still needs an update.");
  }, []);

  // The usual foreground reconciliation lives in the unmounted shop stack.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") void check();
    });
    return () => subscription.remove();
  }, [check]);

  async function update() {
    const channel = installChannel();
    if (!channel || !(await openRelease(supplierUpdate(channel)))) {
      setMessage("Couldn’t open the update. Check your connection and try again.");
    }
  }

  async function help() {
    if (owner) {
      setChatOpen(true);
      return;
    }
    try {
      await Linking.openURL("https://gridgo.talasora.com/support");
    } catch {
      setMessage("For help, open gridgo.talasora.com/support in your browser.");
    }
  }

  return (
    <View className="flex-1 bg-action-yellow" style={{ paddingTop: top, paddingBottom: bottom, paddingLeft: left, paddingRight: right }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
        <View className="mx-auto w-full max-w-lg flex-1 gap-6 px-5 py-6">
          <View className="flex-1 items-center justify-center gap-4">
            <Printer />
            <Text accessibilityRole="header" className="text-center text-display font-black text-action-yellow-on">
              Update GRIDGO to continue
            </Text>
            <Text className="text-center text-body-lg text-action-yellow-on">
              This version is too old for new jobs. Your jobs and earnings are safe.
            </Text>
            <View className="rounded-card bg-surface px-4 py-3">
              <Text className="text-center text-body font-bold text-text-primary">Your shop stays on the map while you update.</Text>
            </View>
          </View>
          <View className="gap-2">
            {message ? <Text accessibilityRole="alert" className="text-center text-body text-action-yellow-on">{message}</Text> : null}
            <Pressable accessibilityRole="button" onPress={update} className="rounded-field bg-action-yellow-on p-4 active:opacity-75">
              <Text className="text-center text-body-lg font-bold text-action-yellow">Update now</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={checking} onPress={check} className="gg-touch justify-center">
              <Text className="text-center text-button text-action-yellow-on underline">{checking ? "Checking…" : "Check again"}</Text>
            </Pressable>
          </View>
          <Pressable accessibilityRole={owner ? "button" : "link"} className="gg-touch justify-center" onPress={help}>
            <Text className="text-center text-button text-action-yellow-on underline">{owner ? "Chat with GRIDGO" : "Contact GRIDGO support"}</Text>
          </Pressable>
        </View>
      </ScrollView>
      {owner && chatOpen && (
        <Modal animationType="slide" onRequestClose={() => setChatOpen(false)}>
          <Screen edges={["top", "left", "right"]}>
            <Pressable accessibilityRole="button" className="min-h-12 justify-center px-4" onPress={() => setChatOpen(false)}>
              <Text className="text-body-lg font-bold text-text-primary">Back to update</Text>
            </Pressable>
            <UpdateSupportConversation />
          </Screen>
        </Modal>
      )}
    </View>
  );
}
