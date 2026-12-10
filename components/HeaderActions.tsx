import { Platform, View } from "react-native";

import { AlertsBell } from "@/components/AlertsBell";
import { ChatButton } from "@/components/ChatButton";
import { spacing } from "@/constants/theme";

/**
 * Usual right-side actions for pushed shop headers (My shop, Products):
 * Operations chat (Owner only; `ChatButton` hides itself for Staff and Managers)
 * and the alerts bell (hidden on a shared shop phone).
 */
export function HeaderActions() {
  return (
    <View
      testID="stack-header-actions"
      className="flex-row items-center"
      // Web headers draw their right slot flush to the viewport edge; native insets it.
      style={Platform.OS === "web" ? { paddingRight: spacing.lg } : undefined}
    >
      <ChatButton />
      <AlertsBell />
    </View>
  );
}
