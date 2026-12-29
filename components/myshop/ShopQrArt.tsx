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

type Icon = "lock" | "scan" | "document" | "gift";

export function ShopQrIcon({ name }: { name: Icon }) {
  const outline = useThemeColors().textPrimary;
  return (
    <Svg width={32} height={32} viewBox="0 0 44 44">
      <G fill={white} stroke={ink} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
        {name === "lock" ? <>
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
