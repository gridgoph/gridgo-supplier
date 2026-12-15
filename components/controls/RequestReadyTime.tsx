import { DateTimeField } from "@/components/controls/DateTimeField";

export type RequestTimeProps = {
  value: Date | null;
  onChange: (value: Date | null) => void;
  minimumDate: Date;
  disabled: boolean;
};

export function RequestReadyTime(props: RequestTimeProps) {
  return <DateTimeField {...props} placeholder="Choose a ready time" accessibilityLabel="Ready time" />;
}
