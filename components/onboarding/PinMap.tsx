import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { View } from "react-native";

import { MapFrame, type MapFrameHandle } from "@/components/MapFrame";
import { useThemeName } from "@/hooks/useTheme";
import { buildShopMapHtml, PIN_ZOOM, type LatLng, type ShopMapEvent } from "@/lib/mapHtml";

type Props = {
  pin: LatLng;
  /** The pin's tooltip: "Pickup point", the shop's name. */
  label: string;
  height: number;
  /** Omit for a map that only shows the pin (the finish screen). */
  onMove?: (pin: LatLng) => void;
  accessibilityLabel: string;
  /** Drawn over the map's lower edge: "Drag to move · 60 m from your home". */
  children?: ReactNode;
  testID?: string;
};

/**
 * A small map around one pin, for the onboarding line (report 2EBCAAF0): the
 * home printer's pickup point and the "You're live" preview. The same Leaflet
 * document as the shop pin picker, without its search and address panel —
 * this pin is placed relative to one GRIDGO already has.
 */
export function PinMap({ pin, label, height, onMove, accessibilityLabel, children, testID }: Props) {
  const theme = useThemeName();
  const frame = useRef<MapFrameHandle>(null);

  const initialHtml = useMemo(
    () => buildShopMapHtml({ theme, pin, label, recentre: true, zoom: PIN_ZOOM - 1 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- first paint only
    [],
  );

  const push = useCallback(
    (recentre: boolean) => {
      frame.current?.post(JSON.stringify({ theme, pin, label, recentre, zoom: recentre ? PIN_ZOOM - 1 : undefined }));
    },
    [label, pin, theme],
  );

  useEffect(() => {
    push(false);
  }, [push]);

  function onEvent(event: ShopMapEvent) {
    if (event.type !== "pin") return;
    if (onMove) onMove({ lat: event.lat, lng: event.lng });
    else push(true);
  }

  return (
    <View testID={testID} className="overflow-hidden rounded-card border border-outline bg-surface-variant" style={{ height }}>
      <MapFrame
        ref={frame}
        html={initialHtml}
        onReady={() => push(true)}
        onEvent={onEvent}
        accessibilityLabel={accessibilityLabel}
      />
      {children ? (
        <View pointerEvents="none" className="absolute inset-x-0 bottom-0 p-3">
          {children}
        </View>
      ) : null}
    </View>
  );
}
