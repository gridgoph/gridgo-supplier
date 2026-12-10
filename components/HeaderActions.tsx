import { Platform, View } from "react-native";

import { AlertsBell } from "@/components/AlertsBell";
import { ChatButton } from "@/components/ChatButton";
import { spacing } from "@/constants/theme";

/**
 * Usual right-side actions for pushed shop headers (My shop, Products):
 * Operations chat (Owner only; `ChatButton` hides itself for Staff and Managers)
 * and the alerts bell (hidden on a shared shop phone).
 *
 * Styled with tokens inline because React Navigation's native header slots sit
 * outside NativeWind's screen tree on iOS and Android.
 */
export function HeaderActions() {
  return (
    <View
      testID="stack-header-actions"
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingRight: Platform.OS === "web" ? spacing.lg : 0,
      }}
    >
      <ChatButton />
      <AlertsBell />
    </View>
  );
}
