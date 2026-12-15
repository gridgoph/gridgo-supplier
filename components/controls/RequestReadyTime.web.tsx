import type { RequestTimeProps } from "@/components/controls/RequestReadyTime";
import { useThemeName } from "@/hooks/useTheme";
import { toDayKey } from "@/lib/day";

function localTime(value: Date) {
  const hh = String(value.getHours()).padStart(2, "0");
  const mm = String(value.getMinutes()).padStart(2, "0");
  return `${toDayKey(value)}T${hh}:${mm}`;
}

// The community picker only implements the native dialogs.
export function RequestReadyTime({ value, onChange, minimumDate, disabled }: RequestTimeProps) {
  const colorScheme = useThemeName();
  return (
    <input
      aria-label="Ready time"
      type="datetime-local"
      className="gg-field w-full min-w-0 px-4"
      style={{ colorScheme }}
      disabled={disabled}
      min={localTime(minimumDate)}
      value={value ? localTime(value) : ""}
      onChange={(event) => onChange(event.target.value ? new Date(event.target.value) : null)}
    />
  );
}
