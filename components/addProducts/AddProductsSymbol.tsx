import {
  BookOpen,
  CreditCard,
  FileText,
  Map,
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
import { View } from "react-native";

import { useThemeColors } from "@/hooks/useTheme";

/**
 * GRIDGO names a symbol (`addProducts.symbol`, a lowercase word); the app owns
 * the drawing. A symbol this version does not know gets a neutral box, so a new
 * service still draws without an app update.
 */
const SYMBOLS: Record<string, LucideIcon> = {
  document: FileText,
  megaphone: Megaphone,
  plans: SquareMenu,
  shirt: Shirt,
  trophy: Trophy,
  id_photo: SquareUser,
  booklet: BookOpen,
  printer: Printer,
  binding: Notebook,
  flyer: FileText,
  brochure: Map,
  sticker: StickyNote,
  business_card: CreditCard,
  standee: Presentation,
  banner: RectangleHorizontal,
};

export function AddProductsSymbol({ symbol, muted }: { symbol: string | null; muted?: boolean }) {
  const colors = useThemeColors();
  const Icon = (symbol && SYMBOLS[symbol]) || Package;
  return (
    <View className="h-11 w-11 shrink-0 items-center justify-center rounded-field bg-surface-variant">
      <Icon size={22} color={muted ? colors.textMuted : colors.brand} aria-hidden />
    </View>
  );
}
