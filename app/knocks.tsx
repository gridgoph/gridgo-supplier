import { ScrollView, Text, View } from "react-native";
import { router, type Href } from "expo-router";
import { ChevronRight } from "lucide-react-native";

import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { SkeletonBlock } from "@/components/Skeleton";
import { useKnocks } from "@/hooks/useKnock";
import { useNow } from "@/hooks/useNow";
import { useThemeColors } from "@/hooks/useTheme";
import { knockHandoffLine, knockJobLine, knockPath, knockSizeLine, knockState, minutesLeft } from "@/lib/knock";

/**
 * "3 clients are knocking": several unanswered knocks arrive as one counted
 * notice with no buttons ("Open GRIDGO to see each job"). This lists the ones
 * still waiting, newest first, each opening its own "Can you take this job?".
 */
export default function KnocksScreen() {
  const { knocks, error, reload } = useKnocks();
  const now = useNow(knocks?.length ? 15_000 : null);
  const colors = useThemeColors();
  const waiting = (knocks ?? []).filter((knock) => knockState(knock, now) === "waiting");

  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-3 px-4 pt-4 pb-8" testID="knocks-screen">
      {knocks == null && !error ? (
        <>
          <SkeletonBlock className="h-20 w-full rounded-card" />
          <SkeletonBlock className="h-20 w-full rounded-card" />
        </>
      ) : knocks == null ? (
        <ErrorNotice message={error ?? "Could not load the knocks."} onRetry={() => void reload()} />
      ) : waiting.length === 0 ? (
        <EmptyState title="No one is knocking" body="When a client asks your closed shop to take a job, it shows here." />
      ) : (
        waiting.map((knock) => (
          <Pressable
            key={knock.id}
            onPress={() => router.push(knockPath(knock.id) as Href)}
            accessibilityRole="button"
            className="min-h-16 flex-row items-center gap-3 rounded-card border border-outline bg-surface px-4 py-3"
            style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
            testID="knock-list-row"
          >
            <View className="min-w-0 flex-1">
              <Text className="text-body-lg font-bold text-text-primary">{knockJobLine(knock)}</Text>
              <Text className="text-body text-text-secondary">{`${knockSizeLine(knock)} · ${knockHandoffLine(knock)}`}</Text>
            </View>
            <Text className="text-body text-text-muted">{`${minutesLeft(knock, now)} min left`}</Text>
            <ChevronRight size={20} color={colors.textMuted} strokeWidth={2} aria-hidden />
          </Pressable>
        ))
      )}
    </ScrollView>
  );
}
