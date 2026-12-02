import { RotateCcw, Trash2 } from "lucide-react-native";
import { useEffect } from "react";
import { AccessibilityInfo, Platform, Pressable, Text } from "react-native";

import { useThemeColors } from "@/hooks/useTheme";
import { uploadStageLabel, type UploadItem } from "@/lib/files";

type RowAction = (key: string) => void;

export type UploadRowActions = {
  onRetry: RowAction;
  onRemove: RowAction;
  onCancel?: RowAction;
  onReplace?: RowAction;
};

/** Keep percentage updates out of the live region. The bar is still readable on focus. */
export function UploadPhaseAnnouncement({ message }: { message: string }) {
  useEffect(() => {
    if (message && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  if (Platform.OS === "ios") return null;
  return (
    <Text
      accessibilityLiveRegion="polite"
      style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", color: "transparent" }}
    >
      {message}
    </Text>
  );
}

export function UploadRowAnnouncement({ item, wording }: { item: UploadItem; wording?: "proof" | "photo" }) {
  const message = item.stage === "uploading" ? "Sending file" : uploadStageLabel(item, wording);
  return (
    <UploadPhaseAnnouncement message={item.stage === "idle" ? "" : `${item.fileName}. ${message}`} />
  );
}

export function UploadRowControls({
  item, onRetry, onRemove, onCancel, onReplace,
}: UploadRowActions & { item: UploadItem }) {
  const colors = useThemeColors();
  const moving = item.stage === "uploading" || item.stage === "processing";
  if (item.stage === "attached") return null;

  if (moving) {
    return onCancel ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Cancel upload of ${item.fileName}`}
        className="gg-touch items-center justify-center"
        onPress={() => onCancel(item.key)}
      >
        <Text className="text-caption font-medium text-text-secondary underline">Cancel</Text>
      </Pressable>
    ) : null;
  }

  return (
    <>
      {item.stage === "failed" && item.needsReplacement && onReplace ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Replace ${item.fileName}`}
          className="gg-touch items-center justify-center"
          onPress={() => onReplace(item.key)}
        >
          <Text className="text-caption font-medium text-text-primary underline">Replace</Text>
        </Pressable>
      ) : null}
      {item.stage === "failed" && !item.needsReplacement && (item.uri || item.file) ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Send ${item.fileName} again`}
          className="gg-touch items-center justify-center"
          onPress={() => onRetry(item.key)}
        >
          <RotateCcw size={20} color={colors.textPrimary} strokeWidth={2} />
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove ${item.fileName}`}
        className="gg-touch items-center justify-center"
        onPress={() => onRemove(item.key)}
      >
        <Trash2 size={20} color={colors.textMuted} strokeWidth={2} />
      </Pressable>
    </>
  );
}
