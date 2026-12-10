import { Check, Link, Upload, type LucideIcon } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pressable } from "@/components/Pressable";
import { useThemeColors, useThemeName } from "@/hooks/useTheme";
import type { FormatChip } from "@/lib/addProductsSave";

const ICONS = { upload: Upload, link: Link } satisfies Record<string, LucideIcon>;

/**
 * One card of "Files you accept" (reference image 5): a symbol, a title and
 * hint, then the chips. A ticked chip is yellow with a check, as drawn; an
 * unticked one is outlined. Each chip is a checkbox for assistive technology.
 */
export function FormatChipCard({
  icon,
  title,
  hint,
  chips,
  ticked,
  refusedCode = null,
  onToggle,
  disabled = false,
  testID,
}: {
  icon: keyof typeof ICONS;
  title: string;
  hint: string;
  chips: readonly FormatChip[];
  ticked: string[];
  /** The chip GRIDGO refused, marked until the shop changes it. */
  refusedCode?: string | null;
  onToggle: (code: string) => void;
  /** Not yet answerable: the shop's current files are still being read (review of #364, 2). */
  disabled?: boolean;
  testID: string;
}) {
  const colors = useThemeColors();
  const Icon = ICONS[icon];
  return (
    <View className="gap-3.5 rounded-card border border-outline bg-surface p-4" testID={testID}>
      <View className="flex-row items-center gap-3">
        <View className="h-11 w-11 items-center justify-center rounded-field bg-surface-variant">
          <Icon size={20} color={colors.brand} aria-hidden />
        </View>
        <View className="min-w-0 flex-1">
          <Text className="text-body-lg font-bold text-text-primary">{title}</Text>
          <Text className="text-caption text-text-muted">{hint}</Text>
        </View>
      </View>
      <View className="flex-row flex-wrap gap-2">
        {chips.map((chip) => {
          const on = ticked.includes(chip.code);
          return (
            <Pressable
              key={chip.code}
              onPress={() => onToggle(chip.code)}
              disabled={disabled}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled }}
              accessibilityLabel={chip.label}
              testID={`files-chip-${chip.code}`}
              className={
                on
                  ? refusedCode === chip.code
                    ? "gg-touch flex-row items-center justify-center gap-1 rounded-pill border-2 border-error bg-action-yellow px-3"
                    : "gg-touch flex-row items-center justify-center gap-1 rounded-pill bg-action-yellow px-3"
                  : refusedCode === chip.code
                    ? "gg-touch items-center justify-center rounded-pill border-2 border-error px-3"
                    : "gg-touch items-center justify-center rounded-pill border border-outline px-3"
              }
              style={({ pressed }) => (disabled ? { opacity: 0.5 } : pressed ? { opacity: 0.85 } : undefined)}
            >
              {on ? <Check size={13} color={colors.actionYellowOn} strokeWidth={3} aria-hidden /> : null}
              <Text className={on ? "text-body font-bold text-action-yellow-on" : "text-body text-text-primary"}>
                {chip.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * "Same for all my services" / "Just this service", as drawn: both labels
 * bold on one line at 390pt (a narrower screen or larger text wraps, never
 * cuts), the chosen one on a raised panel (near-white with dark ink in Dark,
 * white in Light, where a black slab is not used). Each half stays at least
 * 44 tall.
 */
export function FilesScopeChoice<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  disabled = false,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
  disabled?: boolean;
}) {
  const colors = useThemeColors();
  const dark = useThemeName() === "dark";
  return (
    <View
      className="flex-row gap-1 rounded-card border border-outline bg-surface-variant p-1"
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled }}
            aria-checked={on}
            accessibilityLabel={option.label}
            className="gg-touch min-w-0 flex-1 items-center justify-center rounded-field px-1 py-1"
            style={{
              ...(on ? { backgroundColor: dark ? colors.accent : colors.surface } : {}),
              ...(disabled ? { opacity: 0.5 } : {}),
            }}
          >
            <Text
              className="text-center text-body font-bold"
              style={{ color: on && dark ? colors.accentOn : colors.textPrimary }}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Per-service tabs under "Just this service" when a visit saves more than one
 * service (CEO answer of 8 December 2026, 3A): lets the shop inspect and edit
 * each service's own ticks without overwriting the others.
 */
export function FilesServiceTabs({
  services,
  value,
  onChange,
  disabled = false,
}: {
  services: readonly { id: string; label: string }[];
  value: string;
  onChange: (serviceId: string) => void;
  disabled?: boolean;
}) {
  return (
    <View className="flex-row flex-wrap gap-2" accessibilityRole="tablist">
      {services.map((service) => {
        const on = service.id === value;
        return (
          <Pressable
            key={service.id}
            onPress={() => onChange(service.id)}
            disabled={disabled}
            accessibilityRole="tab"
            accessibilityState={{ selected: on, disabled }}
            aria-selected={on}
            accessibilityLabel={service.label}
            testID={`files-service-${service.id}`}
            className={
              on
                ? "gg-touch items-center justify-center rounded-pill border border-accent bg-accent px-4"
                : "gg-touch items-center justify-center rounded-pill border border-outline bg-surface px-4"
            }
            style={({ pressed }) => (disabled ? { opacity: 0.5 } : pressed ? { opacity: 0.85 } : undefined)}
          >
            <Text className={on ? "text-body font-bold text-accent-on" : "text-body text-text-primary"}>
              {service.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
