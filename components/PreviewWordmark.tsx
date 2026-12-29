import { createContext, useContext } from "react";
import { Text } from "react-native";

import { useThemeColors } from "@/hooks/useTheme";

export const PreviewBrand = createContext(false);

/** Only the letters change. The mark and action colours keep their own tokens. */
export function WordmarkGo({ onYellow = false }: { onYellow?: boolean }) {
  const preview = useContext(PreviewBrand);
  const colors = useThemeColors();
  return (
    <Text
      testID="wordmark-go"
      className={preview ? undefined : onYellow ? "text-action-yellow-on-muted" : "text-brand"}
      style={preview ? {
        color: colors.previewGo,
        ...(onYellow ? { backgroundColor: colors.actionYellowOn } : {}),
      } : undefined}
    >GO</Text>
  );
}
