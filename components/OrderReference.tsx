import { Hash } from "lucide-react-native";
import { Text, View } from "react-native";

import { useThemeColors } from "@/hooks/useTheme";
import { orderReference, orderReferenceSpoken } from "@/lib/orderReference";

type Props = {
  id: string | null | undefined;
};

/**
 * The order's reference, set as a tag.
 *
 * A hash mark and the grouped reference on a quiet pill: it reads as "this
 * job's number" at a glance, the way a ticket or a receipt carries one, and it
 * is the same shape on the notification, the list and the order itself, so a
 * client learns it once. The pill never carries colour — it is identity, not
 * status, and the state chip beside it is the thing that changes.
 */
export function OrderReference({ id }: Props) {
  const colors = useThemeColors();
  const reference = orderReference(id);
  if (!reference) return null;

  /*
    A full UUID reference ("3F2C1A9E-1B2C-4D5E-8F90-123456789ABC") is longer than any
    grouped one. On one line its ellipsis ran past the pill on a Finished job card at text
    2.0 on 320 dp (Astra, dev-layout-20261219). It stays inside the card instead, wraps at
    its hyphens so every digit shows. Its corner is 12, not a pill's: on one line (22 tall)
    that draws exactly as the pill does, and on two or three it does not cut into the
    text. The hash keeps its size beside the wrapped text. min-w-0 lets a group break
    inside itself when even one is wider than a narrow column (Schedule's job row, 2.0). A grouped reference is the pill
    it always was.
  */
  const long = reference.length > LONGEST_GROUPED;
  return (
    <View
      className={`max-w-full flex-row items-center gap-1 self-start border border-outline-subtle bg-surface-variant px-2 py-0.5 ${long ? "rounded-md" : "rounded-pill"}`}
      accessible
      accessibilityRole="text"
      accessibilityLabel={orderReferenceSpoken(id) ?? undefined}
      testID="order-reference"
    >
      <Hash size={11} color={colors.textMuted} strokeWidth={2.25} style={{ flexShrink: 0 }} />
      <Text
        className={long ? "min-w-0 shrink text-caption font-medium text-text-secondary" : "text-caption font-medium text-text-secondary"}
        style={{ letterSpacing: 0.6 }}
        numberOfLines={long ? undefined : 1}
      >
        {reference}
      </Text>
    </View>
  );
}

/** "3FF0-128E-105A-77C1": the longest a grouped id runs in practice. */
const LONGEST_GROUPED = 19;
