import { useContext } from "react";
import { PreviewBrand } from "@/components/PreviewWordmark";
import { ShopTabIcon } from "@/components/ShopTabIcon";
import type { BottomTabBarProps } from "expo-router/js-tabs";
import { FileText, MessageSquare, Trophy, Users, Wallet, type LucideIcon } from "lucide-react-native";
import { Platform, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TourTarget } from "@/components/TourTarget";
import { TAB_SECTION, TABS, type BarTabName, type TabName } from "@/constants/tabs";
import { useShopInboxStore } from "@/store/shopInbox";
import { useThemeColors } from "@/hooks/useTheme";
import { TAB_TOUR_STEPS } from "@/lib/tour";

/* ---------------------------------------------------------------------------
   Bar geometry

   Two platforms with two different published answers, and one rule they agree
   on. Getting either half wrong has been reported by the captain once each.

   **iOS.** The Human Interface Guidelines tab bar is a 49pt content row, and on
   a home-indicator iPhone the bar is 83pt overall — 49 of content plus the 34pt
   bottom safe-area inset. UIKit does not put design padding under the labels on
   top of that inset; the inset *is* the space. This bar did, and stacked an
   80dp column on top of it as well: 80 + 34 + 8 = 122pt against the platform's
   83. That is the "tab bar sits too high" report.

   The exact 49pt row then drew the opposite report (16 Oct 2026, on an
   iPhone, first in gridgo-client): with 4pt above the glyph, a list scrolled
   under the bar met the icons with no gap at all. A card's surface is the
   bar's surface, so the hairline alone cannot separate them in Dark — only air
   can, which is what Android's 20dp does. The iOS row is therefore 57pt: the
   same 12pt above the glyph that Android declares, still nothing added under
   the labels.

   **Android.** Material 3's navigation bar container is 80dp with 12dp above
   the item and 16dp below it, and `NavigationBarDefaults.windowInsets` adds the
   bottom system-bar inset *beneath* that container rather than inside it. So
   80dp is the bar and the inset is what sits under it — never a third gap
   between the two. A bar that had only its 8dp design gap and no inset at all
   was the opposite report, which is why `Math.max(inset, pad)` alone was banned:
   it silently discarded the design gap.

   Under edge-to-edge — `android.edgeToEdgeEnabled` in `app.json`, and mandatory
   from Android 15 anyway — that inset is real on both navigation modes. It is
   the *three-button* bar that reserves the most (48dp) and gesture navigation
   that reserves less (24dp); a zero bottom inset on Android means the nav bar
   is hidden, or Expo web. That is the opposite of the intuition that a
   three-button phone reports nothing, and it is why adding a gap on top of the
   inset overshot on every modern Android device rather than just some of them.

   **The rule both follow.** Where the platform reserves a bottom inset, that
   inset is the breathing room and nothing is added to it. Where it reserves
   none — an iPhone SE, a phone with the nav bar hidden, Expo web — the design
   gap stands in, so labels are never flush against the physical edge.

   Resulting bar heights, content column plus whatever sits under it:
     iOS, home indicator     57 + 34 = 91pt
     iOS, no indicator       57 +  8 = 65pt
     Android, gesture nav    80 + 24 = 104dp
     Android, three-button   80 + 48 = 128dp
     Android/web, no inset   80 +  8 =  88dp

   These are the client's numbers, to the point. All three GRIDGO apps carry the
   same bar arithmetic; only what stands in the columns differs.
   --------------------------------------------------------------------------- */

/** Used only where the platform reserves no bottom inset of its own. */
export const TAB_BAR_MIN_BOTTOM_GAP = 8;

/** One outline size for every destination, so the row is one set. */
export const TAB_ICON_SIZE = 24;

/** The preview stickers carry more detail than an outline, so they draw larger. */
export const SHOP_TAB_ICON_SIZE = 32;

export type TabBarMetrics = {
  /** The content row, above whatever the platform reserves below it. */
  columnHeight: number;
  itemPaddingTop: number;
  itemGap: number;
  itemPaddingBottom: number;
};

/**
 * Pure, so both platforms' geometry can be asserted in one test run rather
 * than only whichever one the suite happens to be executing on.
 */
export function tabBarMetrics(platformOS: string): TabBarMetrics {
  if (platformOS === "ios") {
    // 12 + 24 icon + 2 + 16 label + 3 = 57: the HIG's 49pt row with the air
    // above the glyph that keeps a scrolled list off the icons.
    return { columnHeight: 57, itemPaddingTop: 12, itemGap: 2, itemPaddingBottom: 3 };
  }
  // Material 3: 80dp container, 12dp above the item, 16dp below it, 24dp icon.
  return { columnHeight: 80, itemPaddingTop: 12, itemGap: 4, itemPaddingBottom: 16 };
}

export const TAB_BAR_METRICS = tabBarMetrics(Platform.OS);

/**
 * The preview bar: the same row height, with the larger sticker's 8dp taken
 * from inside it. Labels stay where they are.
 */
export function shopTabBarMetrics(platformOS: string): TabBarMetrics {
  const metrics = tabBarMetrics(platformOS);
  // 6 + 32 icon + 0 + 16 label + 3 = 57. The artwork has its own air inside the
  // 32pt box, so it still clears the hairline and the label.
  if (platformOS === "ios") return { ...metrics, itemPaddingTop: 6, itemGap: 0 };
  // 12 + 32 icon + 4 + 16 label + 16 = 80, which the container already had room for.
  return metrics;
}

/**
 * The preview badge's corner inside the 32dp icon box. Pinned by its left edge,
 * so "9+" grows away from the speech bubbles, and low enough to stay in the bar.
 */
export const SHOP_TAB_BADGE_OFFSET = { left: 25, top: -4 };

/**
 * What sits below the content row: the platform's own inset where there is
 * one, and the design gap only where there is not.
 *
 * Not `inset + gap`: on a home-indicator iPhone that added 8pt to a 34pt
 * keep-out zone the platform had already sized as the bar's breathing room, and
 * on an edge-to-edge Android it added the same 8dp to a 48dp navigation bar.
 * Not a bare `Math.max` either — the intent is the reason, and a future reader
 * needs to see that the design gap is a floor for insetless devices, not an
 * alternative to the inset.
 */
export function tabBarPaddingBottom(insetBottom: number): number {
  return insetBottom > 0 ? insetBottom : TAB_BAR_MIN_BOTTOM_GAP;
}

/**
 * One closed outline each, so the row reads as one set (report 628471C9): a
 * job ticket for the work, a speech bubble for conversations, a wallet for the
 * shop's money, a trophy for where the shop stands and two people for the team.
 */
const ICONS: Record<BarTabName, LucideIcon> = {
  home: FileText,
  messages: MessageSquare,
  money: Wallet,
  leaderboards: Trophy,
  team: Users,
};

/**
 * The GRIDGO supplier tab bar.
 *
 * Five labelled places for an Owner, three for Staff and Managers. No raised action disc — every tab is
 * a place. Each destination owns the same share of the bar (`flex-1`), icon and
 * label centred in that share: equal gaps between marks, and the same distance
 * from the left edge to Jobs as from Team to the right edge. They
 * bottom-align so all share a baseline.
 *
 * All jobs, Schedule, Products and My shop are pages inside a place (`TAB_SECTION`):
 * while one is open the bar lights its place, and tapping that place goes back
 * to it.
 *
 * The surface paints the whole container, so the bar a person sees is exactly
 * `content region + design pad + system inset` and nothing has to be subtracted
 * to reason about it. It used to be inset 16dp from the top of the container,
 * which made every measurement two numbers and existed to keep a raised action
 * disc inside the paint — this app has never had one.
 *
 * The heights themselves are in the geometry note above this file's metrics.
 *
 * Column content is icon (24, or 32 in the preview) + `itemGap` + label (16) inside the platform's
 * own item padding, bottom-aligned; on Android the residual slack inside the
 * 80dp container sits above the icon. The 44dp touch floor is exceeded on both.
 *
 * The open tab is said twice over, in colour and in weight, so the row still
 * reads in grayscale. The open mark is the same off-white the rider bar uses
 * (`textPrimary`); yellow stays on the shop's own buttons, not on the bar.
 */
export function GridgoTabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const unread = useShopInboxStore((s) => s.unreadCount);

  return (
    <View
      testID="gridgo-tab-bar"
      className="relative"
      style={{ paddingBottom: tabBarPaddingBottom(insets.bottom) }}
    >
      <View
        testID="gridgo-tab-bar-surface"
        className="absolute inset-0 border-t border-outline bg-surface"
      />

      <View
        testID="gridgo-tab-bar-row"
        className="w-full flex-row items-end"
        style={{ paddingLeft: insets.left, paddingRight: insets.right }}
      >
        {/*
          Drawn in the bar's own order, not the navigator's: Staff tabs are
          declared first so the Owner's can sit behind a guard, and an Owner
          must still read Jobs, Messages, Money, Leaderboards, Team.
        */}
        {orderedRoutes(state.routes).map(({ route, index }) => {
          const tab = TABS.find((entry) => entry.name === route.name);
          if (!tab) return null;

          const open = state.routes[state.index]?.name as TabName | undefined;
          const focused = state.index === index;
          const lit = focused || (open != null && TAB_SECTION[open] === tab.name);

          const onPress = () => {
            const event = navigation.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            });

            // A page inside this place is open: the tap goes back to the place.
            if (!focused && !event.defaultPrevented) {
              navigation.navigate(route.name);
            }
          };

          const item = (
            <TabItem
              key={route.key}
              name={tab.name}
              label={tab.label}
              focused={lit}
              badge={tab.name === "messages" ? unread : 0}
              onPress={onPress}
            />
          );

          // The tour lights the tab that leads on from the screen it is
          // explaining, so the shop takes itself there with the real control.
          const tourStep = TAB_TOUR_STEPS[tab.name as keyof typeof TAB_TOUR_STEPS];
          return tourStep ? (
            <TourTarget key={route.key} step={tourStep} className="min-w-0 flex-1">
              {item}
            </TourTarget>
          ) : (
            item
          );
        })}
      </View>
    </View>
  );
}

/** The navigator's routes in `TABS` order, each with its index in the navigator. */
export function orderedRoutes<R extends { name: string }>(routes: readonly R[]): { route: R; index: number }[] {
  const rank = (name: string) => {
    const at = TABS.findIndex((tab) => tab.name === name);
    return at === -1 ? TABS.length : at;
  };
  return routes
    .map((route, index) => ({ route, index }))
    .sort((a, b) => rank(a.route.name) - rank(b.route.name));
}

type TabItemProps = {
  name: BarTabName;
  label: string;
  focused: boolean;
  /** The server count for the signed-in person, including team chat in preview. */
  badge: number;
  onPress: () => void;
};

/**
 * One destination.
 *
 * Messages uses the inbox count. Alerts keep their separate bell.
 */
function TabItem({ name, label, focused, badge, onPress }: TabItemProps) {
  const colors = useThemeColors();
  const Icon = ICONS[name];
  const preview = useContext(PreviewBrand);
  const metrics = preview ? shopTabBarMetrics(Platform.OS) : TAB_BAR_METRICS;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityLabel={badge > 0 ? `${label}, ${badge} unread` : label}
      accessibilityState={{ selected: focused }}
      // Height and padding are the platform's, from `tabBarMetrics`. A minimum
      // rather than a fixed height, so the column still grows when the label
      // scales under dynamic type; never a rigid h-13, which clipped it.
      className="min-w-0 flex-1 items-center justify-end"
      style={{
        minHeight: metrics.columnHeight,
        paddingTop: metrics.itemPaddingTop,
        paddingBottom: metrics.itemPaddingBottom,
        rowGap: metrics.itemGap,
      }}
    >
      {({ pressed }) => (
        <>
          <View className={pressed ? "opacity-60" : undefined}>
            {preview ? (
              <ShopTabIcon name={name} focused={focused} size={SHOP_TAB_ICON_SIZE} />
            ) : (
              <Icon size={TAB_ICON_SIZE} strokeWidth={2} color={focused ? colors.textPrimary : colors.textMuted} />
            )}
            {badge > 0 ? (
              <View
                className={`absolute ${preview ? "" : "-right-2 -top-1.5 "}h-4 min-w-4 items-center justify-center rounded-pill bg-error px-1`}
                style={preview ? SHOP_TAB_BADGE_OFFSET : undefined}
                testID="tab-badge-messages"
                aria-hidden
              >
                <Text
                  // The tab already says the count aloud. Held to 1.2 in the
                  // preview, where "9+" would otherwise reach the next column.
                  maxFontSizeMultiplier={preview ? 1.2 : undefined}
                  className="text-nav font-bold"
                  style={{ color: colors.errorOn, includeFontPadding: false }}
                >
                  {badge > 9 ? "9+" : String(badge)}
                </Text>
              </View>
            ) : null}
          </View>
          <Text
            numberOfLines={1}
            /*
              The label still grows with the system font scale, but only to
              14px — the most a 16px line box holds. Left uncapped, a large
              accessibility scale clips the label against the pinned box below,
              and letting the box grow instead would hand the bar's height back
              to text metrics rather than the platform's published figure.
            */
            maxFontSizeMultiplier={1.4}
            /*
              Android pads a text box with the font's own ascent and descent on
              top of the line height. Left on, Satoshi's metrics make this label
              taller than the 16px the type scale promises, which pushes the
              glyph away from its icon and shoves the icon up into the hairline.
              Off, the box is the 16px it claims to be on every platform — which
              is what makes the column exactly 57pt and 80dp.
            */
            style={{
              includeFontPadding: false,
              textAlignVertical: "center",
            }}
            className={
              focused
                ? "h-4 w-full text-center text-nav font-medium text-text-primary"
                : "h-4 w-full text-center text-nav text-text-muted"
            }
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}
