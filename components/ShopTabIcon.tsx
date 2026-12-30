import Svg, { Circle, G, Path, Rect } from "react-native-svg";
import type { BarTabName } from "@/constants/tabs";
import { colors } from "@/constants/theme";
import { useThemeColors } from "@/hooks/useTheme";

/** The shop prototype's five stickers in the existing navigation geometry. */
export function ShopTabIcon({ name, focused, size }: { name: BarTabName; focused: boolean; size: number }) {
  const c = useThemeColors();
  const dark = c.canvas === colors.dark.canvas;
  const ink = focused || dark ? c.actionYellowOn : c.textSecondary;
  const front = focused ? c.actionYellow : dark ? c.textPrimary : c.paper;
  const back = focused ? c.actionYellow : dark ? c.textSecondary : c.outline;
  return (
    <Svg width={size} height={size} viewBox="0 0 36 36" testID={"shop-tab-" + name}>
      <G fill="none" stroke={ink} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        {name === "home" ? (
          <>
            <Path d="M9 13V6q0-2 2-2h10l6 5v4Z" fill={back} />
            <Rect x="3" y="11" width="30" height="16" rx="5" fill={front} />
            <Path d="M9 16h2m-3 6h20" />
            <Path d="M11 22h15q0 7-2 9H8q3-3 3-9Z" fill={c.paper} />
            <Path d="M15 26.5h6" strokeWidth="2" />
          </>
        ) : null}
        {name === "messages" ? (
          <>
            <Path d="M13 13h14q6 0 6 6v4q0 4-4 5l1 4-7-4h-5q-5 0-5-5Z" fill={back} />
            <Path d="M3 12q0-7 8-7h8q7 0 7 7v4q0 7-7 7h-6l-7 5 1-6q-4-1-4-6Z" fill={front} />
            <Path d="M9 14h.1m5.4 0h.1m5.4 0h.1" strokeWidth="3.2" />
          </>
        ) : null}
        {name === "money" ? (
          <>
            <Rect x="5" y="10" width="26" height="20" rx="3" transform="rotate(8 18 18)" fill={back} />
            <G transform="rotate(-8 18 18)">
              <Rect x="4" y="6" width="28" height="21" rx="3" fill={front} />
              <Circle cx="18" cy="16.5" r="5" fill={c.paper} />
              <Path d="M9 16.5h.1m17.9 0h.1" strokeWidth="3" />
            </G>
          </>
        ) : null}
        {name === "leaderboards" ? (
          <>
            <G transform="rotate(7 18 18)">
              <Path d="M10 8H3q0 11 10 11m13-11h7q0 11-10 11" fill={c.paper} />
              <Path d="M16 20v4q0 3-5 3-2 0-2 2v2h18v-2q0-2-2-2-5 0-5-3v-4Z" fill={back} />
              <Path d="M8 4.5h20v6Q28 22 18 22T8 10.5Z" fill={front} />
              <Path
                d="m18 8 1.6 3.1 3.5.5-2.5 2.4.6 3.5-3.2-1.6-3.2 1.6.6-3.5-2.5-2.4 3.5-.5Z"
                fill={c.paper}
                strokeWidth="1.8"
              />
            </G>
          </>
        ) : null}
        {name === "team" ? (
          <>
            <Path d="M16 28v-2q0-9 8.5-9T33 26v2Z" fill={back} />
            <Circle cx="24.5" cy="12.5" r="5.8" fill={back} />
            <Path d="M3 30v-2q0-10 10-10t10 10v2Z" fill={front} />
            <Circle cx="13" cy="12" r="7.5" fill={front} />
            <Path d="M10.5 14q2.5 2.5 5 0" strokeWidth="1.9" />
          </>
        ) : null}
      </G>
    </Svg>
  );
}
