import { Text } from "react-native";
import { Pressable } from "@/components/Pressable";

export function OrderAction({ label, onPress, disabled, kind }: {
  label: string; onPress: () => void; disabled: boolean; kind: "accept" | "discuss" | "decline";
}) {
  const color = kind === "accept" ? "bg-action-yellow" : kind === "decline" ? "border border-rush" : "border border-text-muted bg-surface";
  const ink = kind === "accept" ? "text-action-yellow-on" : kind === "decline" ? "text-rush-text" : "text-text-primary";
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
      onPress={onPress} className={`min-h-[52px] justify-center rounded-pill px-4 py-3 ${color}`}
      style={({ pressed }) => ({ opacity: disabled ? 0.5 : pressed ? 0.75 : 1 })}>
      <Text className={`text-center text-body-lg font-bold ${ink}`}>{label}</Text>
    </Pressable>
  );
}
