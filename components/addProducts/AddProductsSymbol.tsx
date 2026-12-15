import {
  BookOpen,
  CreditCard,
  FileText,
  Map as MapIcon,
  Megaphone,
  Notebook,
  Package,
  Presentation,
  Printer,
  RectangleHorizontal,
  Shirt,
  SquareMenu,
  SquareUser,
  StickyNote,
  Trophy,
  type LucideIcon,
} from "lucide-react-native";
import { createElement } from "react";
import { View } from "react-native";

import { useThemeColors } from "@/hooks/useTheme";

/**
 * GRIDGO names a symbol (`symbol`, a lowercase `[a-z][a-z0-9_]*` word); the app
 * owns the drawing. Stored in a `Map` (never a plain object lookup) so allowed
 * prototype-key spellings such as `constructor` or `toString`, as well as any
 * future symbol this version does not know, safely fall back to a neutral box.
 */
const SYMBOLS = new Map<string, LucideIcon>([
  ["document", FileText],
  ["megaphone", Megaphone],
  ["plans", SquareMenu],
  ["shirt", Shirt],
  ["jacket", Shirt],
  ["trophy", Trophy],
  ["id_photo", SquareUser],
  ["booklet", BookOpen],
  ["printer", Printer],
  ["binding", Notebook],
  ["flyer", FileText],
  ["brochure", MapIcon],
  ["sticker", StickyNote],
  ["business_card", CreditCard],
  ["standee", Presentation],
  ["banner", RectangleHorizontal],
]);

export function iconForSymbol(symbol: string | null | undefined): LucideIcon {
  return (symbol ? SYMBOLS.get(symbol) : undefined) ?? Package;
}

export function AddProductsSymbol({ symbol, muted }: { symbol: string | null; muted?: boolean }) {
  const colors = useThemeColors();
  return (
    <View className="h-11 w-11 shrink-0 items-center justify-center rounded-field bg-surface-variant">
      {createElement(iconForSymbol(symbol), {
        size: 22,
        color: muted ? colors.textMuted : colors.brand,
        "aria-hidden": true,
      })}
    </View>
  );
}
