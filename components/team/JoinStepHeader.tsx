import { router } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pressable } from "@/components/Pressable";
import { useThemeColors } from "@/hooks/useTheme";

const STEPS = 3;

/**
 * The top of "Join a shop's team" (report 628471C9): back, "Step n of 3" and
 * three bars, the ones reached in yellow — the active-step yellow the design
 * system allows.
 */
export function JoinStepHeader({ step, onBack }: { step: 1 | 2 | 3; onBack?: () => void }) {
  const colors = useThemeColors();
  return (
    <View className="gap-4">
      <View className="flex-row items-center justify-between">
        <Pressable
          onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace("/(auth)/welcome")))}
          accessibilityRole="button"
          accessibilityLabel="Back"
          className="gg-touch -ml-2 h-11 w-11 items-center justify-center"
          style={({ pressed }) => (pressed ? { opacity: 0.6 } : undefined)}
        >
          <ArrowLeft size={24} color={colors.textPrimary} aria-hidden />
        </Pressable>
        <Text className="text-body font-bold text-text-secondary">{`Step ${step} of ${STEPS}`}</Text>
      </View>
      <View className="flex-row gap-2" aria-hidden>
        {Array.from({ length: STEPS }, (_, index) => (
          <View
            key={index}
            className={index < step ? "h-1 flex-1 rounded-pill bg-action-yellow" : "h-1 flex-1 rounded-pill bg-outline"}
          />
        ))}
      </View>
    </View>
  );
}
