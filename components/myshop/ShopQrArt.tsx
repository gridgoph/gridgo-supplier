import { useMemo } from "react";
import { View } from "react-native";
import Svg, { Circle, G, Path, Rect } from "react-native-svg";

import { colors } from "@/constants/theme";
import { useThemeColors } from "@/hooks/useTheme";
import { qrPath } from "@/lib/qrMatrix";

const ink = colors.light.textPrimary;
const yellow = colors.light.actionYellow;
const white = colors.light.surface;

/** Four clear modules on every side and high correction for the central mark. */
export function CounterQr({ url, edge }: { url: string; edge: number }) {
  const { size, path } = useMemo(() => qrPath(url, "H"), [url]);
  const box = size + 8;
  const centre = box / 2;
  return (
    <View accessibilityRole="image" accessibilityLabel="Shop QR code" className="overflow-hidden rounded-card bg-white">
      <Svg width={edge} height={edge} viewBox={`0 0 ${box} ${box}`}>
        <Path d={path} transform="translate(4 4)" fill={ink} />
        <Rect x={centre - 3.5} y={centre - 3.5} width={7} height={7} rx={1.2} fill={yellow} stroke={white} strokeWidth={0.5} />
        {[-2, 0, 2].flatMap((x) => [-2, 0, 2].map((y) =>
          <Circle key={`${x}-${y}`} cx={centre + x} cy={centre + y} r={0.75} fill={ink} />,
        ))}
      </Svg>
    </View>
  );
}

type Icon = "plans" | "paper" | "price" | "lock" | "scan" | "document" | "gift";

export function ShopQrIcon({ name, size = 32 }: { name: Icon; size?: number }) {
  const outline = useThemeColors().textPrimary;
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44">
      <G fill={white} stroke={ink} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
        {name === "plans" ? <>
          <Rect x={4} y={9} width={28} height={27} rx={3} />
          <Path d="M10 16h11v13H10Zm0 6h6v7M21 20h5" fill="none" />
          <Rect x={31} y={6} width={9} height={32} rx={4.5} fill={yellow} />
          <Path d="M35.5 13v18" strokeWidth={2} />
        </> : name === "paper" ? <>
          <Path d="M12 5h15l6 6v21H12Z" />
          <Path d="M26 5v7h7" fill={yellow} />
          <Path d="M17 17h11m-11 5h11m-11 5h7" />
          <Rect x={4} y={31} width={36} height={8} rx={3} fill={yellow} />
        </> : name === "price" ? (
          <G transform="rotate(8 22 22)">
            <Path d="M8 6h28v33l-7-4-7 4-7-4-7 4Z" />
            <Path d="M6 6h32" strokeWidth={4} />
            <Path d="M13 27h18m-18 5h10" strokeWidth={2} />
            <Circle cx={22} cy={16} r={9.2} fill={yellow} />
            <Path d="M20 21V11h3a3.4 3.4 0 0 1 0 6.8h-3M17 14h11m-11 2h11" fill="none" strokeWidth={1.6} />
          </G>
        ) : name === "lock" ? <>
          <Path d="M13 21v-6a9 9 0 0 1 18 0v6" stroke={outline} fill="none" strokeWidth={3} />
          <Rect x={7} y={19} width={30} height={21} rx={5} fill={yellow} />
          <Path d="M22 27v5" strokeWidth={3.5} />
        </> : name === "scan" ? <>
          <Path d="M5 14V9q0-4 4-4h5M30 5h5q4 0 4 4v5M39 30v5q0 4-4 4h-5M14 39H9q-4 0-4-4v-5" fill="none" stroke={outline} strokeWidth={3} />
          <Path d="M12 12h8v8h-8Zm12 0h8v8h-8ZM12 24h8v8h-8Z" fill={yellow} />
          <Path d="M25 25h2m5 0v2m-7 5h1m5 0h1" stroke={outline} strokeWidth={3} />
        </> : name === "document" ? <>
          <Rect x={6} y={5} width={28} height={34} rx={3} fill={yellow} transform="rotate(-10 20 22)" />
          <Path d="M13 4h17l9 9v24q0 3-3 3H13q-3 0-3-3V7q0-3 3-3Z" />
          <Path d="M29 4v10h10" fill={yellow} />
          <Path d="M16 20h16M16 26h12M16 32h7" />
        </> : <>
          <Path d="M22 15C-1 16 10-7 22 15c12-22 23 1 0 0Z" fill={yellow} />
          <Rect x={7} y={18} width={30} height={21} rx={3} />
          <Rect x={4} y={14} width={36} height={9} rx={2} fill={yellow} />
          <Path d="M19 14h6v25h-6Z" fill={yellow} />
        </>}
      </G>
    </Svg>
  );
}
