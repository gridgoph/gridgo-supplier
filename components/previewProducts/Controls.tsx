import { ChevronRight } from "lucide-react-native";
import type { ReactNode } from "react";
import { Image, Platform, Switch, Text, View } from "react-native";
import { NoteField } from "@/components/controls/NoteField";
import { TextField } from "@/components/controls/TextField";
import { Pressable } from "@/components/Pressable";
import { SamplePhoto } from "@/components/SamplePhoto";
import { images } from "@/constants/images";
import { useThemeColors } from "@/hooks/useTheme";
import { illustration } from "@/lib/productForm";
import type { ProductDraft } from "@/lib/previewProducts";

export function Sticker({ name, size = 36 }: { name: keyof typeof images.previewProducts; size?: number }) {
  return (
    <Image
      source={images.previewProducts[name]}
      style={{ width: size, height: size }}
      resizeMode="contain"
      accessible={false}
    />
  );
}
export function Cover({ draft: d }: { draft: ProductDraft }) {
  return (
    <View className="w-20 overflow-hidden rounded-field bg-surface-variant">
      {d.photoFileIds.length ? (
        <SamplePhoto fileId={d.photoFileIds[0]} altText={d.name} gutter="tight" enlarge={false} />
      ) : (
        <Image
          style={{ width: "100%", height: 64 }}
          source={images.previewProducts[illustration(d.subcategoryCode)]}
          resizeMode="contain"
          accessible={false}
        />
      )}
    </View>
  );
}
export function Label({ children }: { children: ReactNode }) {
  return <Text className="text-body font-bold text-text-primary">{children}</Text>;
}
export function Hint({ children }: { children: ReactNode }) {
  return <Text className="text-body text-text-secondary">{children}</Text>;
}
export function Field({
  label,
  value,
  onChange,
  placeholder = "",
  inputMode = "text",
  maxLength = 70,
  multiline = false,
  compact = false,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  placeholder?: string;
  inputMode?: "text" | "decimal" | "numeric" | "search";
  maxLength?: number;
  multiline?: boolean;
  compact?: boolean;
}) {
  const colors = useThemeColors();
  return (
    <View className="min-w-0 gap-1">
      {!compact ? <Label>{label}</Label> : null}
      {multiline ? (
        <NoteField
          accessibilityLabel={label}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          placeholderTextColor={colors.textSecondary}
          maxLength={maxLength}
        />
      ) : (
        <TextField
          accessibilityLabel={label}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          placeholderTextColor={colors.textSecondary}
          inputMode={inputMode}
          maxLength={maxLength}
        />
      )}
    </View>
  );
}

/** Compact 44 × 44 action button for flex rows so controls never spill past narrow cards. */
export function IconAction({
  label,
  accessibilityLabel,
  onPress,
  disabled,
}: {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      className={[
        "gg-touch shrink-0 items-center justify-center rounded-field border border-outline bg-surface px-3",
        disabled ? "gg-disabled" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ minWidth: 44, minHeight: 44 }}
    >
      <Text className="text-button text-text-primary">{label}</Text>
    </Pressable>
  );
}
export function ProductSwitch({
  accessibilityLabel,
  value,
  onValueChange,
}: {
  accessibilityLabel: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}) {
  if (Platform.OS !== "web") {
    return (
      <View className="gg-touch items-center justify-center">
        <Switch
          hitSlop={12}
          accessibilityLabel={accessibilityLabel}
          value={value}
          onValueChange={onValueChange}
        />
      </View>
    );
  }
  // The web Switch sizes its track from its hit area. Keep a compact track
  // inside a full-size, keyboard-operable control.
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="switch"
      aria-checked={value}
      accessibilityState={{ checked: value }}
      className="gg-touch items-center justify-center"
      onPress={() => onValueChange(!value)}
    >
      <View
        className={
          value
            ? "h-6 w-11 flex-row items-center justify-end rounded-pill bg-accent px-1"
            : "h-6 w-11 flex-row items-center justify-start rounded-pill border-2 border-text-secondary bg-surface px-0.5"
        }
      >
        <View
          className={value ? "size-4 rounded-pill bg-accent-on" : "size-4 rounded-pill bg-text-secondary"}
        />
      </View>
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={onPress}
      className={
        selected
          ? "gg-touch max-w-full justify-center rounded-pill bg-accent px-3 py-2"
          : "gg-touch max-w-full justify-center rounded-pill border border-outline bg-surface px-3 py-2"
      }
    >
      <Text className={selected ? "text-button text-accent-on" : "text-body text-text-primary"}>{label}</Text>
    </Pressable>
  );
}
export function Row({
  title,
  detail,
  icon,
  onPress,
}: {
  title: string;
  detail?: string;
  icon: keyof typeof images.previewProducts;
  onPress?: () => void;
}) {
  const colors = useThemeColors();
  const body = (
    <>
      <Sticker name={icon} />
      <View className="min-w-0 flex-1">
        <Label>{title}</Label>
        {detail ? <Hint>{detail}</Hint> : null}
      </View>
    </>
  );
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={detail}
      className="gg-touch flex-row items-center gap-3"
      onPress={onPress}
    >
      {body}
      <ChevronRight size={18} color={colors.textMuted} />
    </Pressable>
  ) : (
    <View className="flex-row items-center gap-3">{body}</View>
  );
}
