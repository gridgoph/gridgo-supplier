import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * A canvas-coloured band behind the status bar on the tab screens.
 *
 * Each tab draws its own masthead inside its scroll view, so with Android's
 * edge-to-edge window a scrolled page ran its cards under the clock and the
 * battery icons (UX review S-06). The band is exactly the system inset — the
 * keep-out zone — and takes no touches.
 */
export function StatusBarScrim() {
  const insets = useSafeAreaInsets();
  if (insets.top <= 0) return null;
  return (
    <View
      pointerEvents="none"
      className="absolute left-0 right-0 top-0 bg-canvas"
      style={{ height: insets.top }}
      testID="status-bar-scrim"
    />
  );
}
