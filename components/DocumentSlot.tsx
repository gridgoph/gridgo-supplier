import { FileCheck, FilePlus2, Trash2 } from "lucide-react-native";
import { Text, View } from "react-native";
import { Pressable } from "@/components/Pressable";

import { UploadPhaseAnnouncement } from "@/components/UploadRowDetails";
import { SecondaryButton } from "@/components/SecondaryButton";
import { fileSizeText } from "@/lib/pickFile";
import type { VerificationDocument } from "@/lib/verification";
import type { PickedDocument } from "@/store/signupDraft";
import { useThemeColors } from "@/hooks/useTheme";

type Props = {
  definition: VerificationDocument;
  picked: PickedDocument | undefined;
  onTakePhoto: () => void;
  onChooseFile: () => void;
  onRemove: () => void;
  /** Names what went wrong on the last attempt, and how to fix it. */
  problem?: string | null;
  progress?: number;
  needsReplacement?: boolean;
};

/**
 * One paper Operations asks a shop for.
 *
 * Empty and filled are genuinely different states, so they are drawn
 * differently rather than a filled slot being an empty one with text in it: an
 * empty slot offers the two ways in, a filled one names the file and offers
 * only the way out. Neither is yellow — the screen's single action is Continue.
 */
export function DocumentSlot({
  definition,
  picked,
  onTakePhoto,
  onChooseFile,
  onRemove,
  problem,
  progress,
  needsReplacement,
}: Props) {
  const colors = useThemeColors();
  const phase = progress == null ? null : progress >= 1 ? "Checking file…" : "Sending file";
  const status = progress == null ? "Sent when your account opens"
    : progress >= 1 ? "Checking file…"
    // A photo is made smaller before its first byte leaves the phone.
    : progress === 0 ? "Preparing file…" : `Sending ${Math.floor(progress * 100)}%`;

  return (
    <View className="gg-card gap-3">
      <View className="flex-row items-start gap-3">
        <View className="pt-0.5">
          {picked ? (
            <FileCheck size={20} color={colors.success} strokeWidth={2} />
          ) : (
            <FilePlus2 size={20} color={colors.textMuted} strokeWidth={2} />
          )}
        </View>
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-body font-medium text-text-primary">{definition.title}</Text>
          <Text className="text-caption text-text-muted">{definition.detail}</Text>
        </View>
        {definition.expected ? null : (
          <Text className="text-caption text-text-muted">Optional</Text>
        )}
      </View>

      {picked ? (
        <View className="flex-row items-center gap-3 rounded-field border border-outline bg-surface-variant px-3 py-2">
          <UploadPhaseAnnouncement message={phase ? `${picked.fileName}. ${phase}` : problem ? `${picked.fileName}. ${problem}` : ""} />
          <View className="min-w-0 flex-1 gap-0.5">
            <Text className="text-body text-text-primary" numberOfLines={1}>
              {picked.fileName}
            </Text>
            <Text className="text-caption text-text-muted">
              {[fileSizeText(picked.sizeBytes), problem ? "" : status]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            {problem ? <Text className="text-caption text-error">{problem}</Text> : null}
          </View>
          {needsReplacement ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Replace ${picked.fileName}`}
              onPress={onChooseFile} className="gg-touch items-center justify-center">
              <Text className="text-caption font-medium text-text-primary underline">Replace</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={onRemove}
            accessibilityRole="button"
            accessibilityLabel={phase ? `Cancel upload of ${picked.fileName}` : `Remove ${definition.title}`}
            className="gg-touch items-center justify-center"
            style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
          >
            {phase ? <Text className="text-caption text-text-secondary underline">Cancel</Text>
              : <Trash2 size={20} color={colors.textMuted} strokeWidth={2} />}
          </Pressable>
        </View>
      ) : (
        <View className="flex-row gap-3">
          <View className="flex-1">
            <SecondaryButton label="Take photo" onPress={onTakePhoto} />
          </View>
          <View className="flex-1">
            <SecondaryButton label="Choose file" onPress={onChooseFile} />
          </View>
        </View>
      )}

      {problem && !picked ? <Text className="text-caption text-error">{problem}</Text> : null}
    </View>
  );
}
