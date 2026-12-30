import type { Href } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
import { useRef } from "react";
import { Keyboard, Text, View, useWindowDimensions } from "react-native";
import type { KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { FormScrollView } from "@/components/FormScrollView";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { ShopQrIcon } from "@/components/myshop/ShopQrArt";
import { usePaperPrices } from "@/hooks/usePaperPrices";
import { useThemeColors } from "@/hooks/useTheme";
import { amountText, scannerLabel, services, titles, type PaperPrices, type Service } from "@/lib/paperPrices";
import { actingContextKey, canRunShop, paperAccess, useSession } from "@/store/session";
import { Note, Toggle, type Fields } from "./PaperControls";
import { PrintPrices, PrinterWidthPicker, ScanPrices } from "./ServicePrices";

function Overview({ row, open, ...fields }: Fields & { row: PaperPrices; open: (href: Href) => void }) {
  const { draft, change, disabled } = fields;
  const on = (key: Service) => Boolean(draft[key] ?? row.services[key]);
  const width = row.canEdit && (draft.width ?? row.printerWidthInches);
  const widest = row.canEdit && Math.max(0, ...row.scanners.map(line => line.enabled ? line.maxScanWidthMm ?? 0 : 0));
  const details = {
    documents: "A4, Short, Long, A3 · B&W and colour",
    plans: "Whiteprint, blue ink" + (width ? " · Up to " + width + " in" : " and blue paper"),
    scanCopy: widest ? "Paper originals up to " + scannerLabel(widest) : "Scan and print paper originals",
  };
  return (
    <>
      <View className="gap-1 rounded-xl bg-action-yellow p-4">
        <Text className="text-h3 font-black text-action-yellow-on">You only get jobs you can print</Text>
        <Text className="text-body text-action-yellow-on">Clients find you only for what is on here.</Text>
      </View>
      {!services.some(on) ? <Note>All services are off. Your shop won’t appear on the map for these jobs.</Note> : null}
      {row.canEdit && row.needsPrinterWidth ? <PrinterWidthPicker row={row} {...fields} /> : null}
      {services.map(key => (
        <View key={key} className="flex-row items-center gap-3 rounded-card border border-outline bg-surface px-3 py-3">
          <ShopQrIcon name={key === "documents" ? "document" : key === "plans" ? "plans" : "paper"} size={38} />
          <Pressable className="min-h-11 flex-1 justify-center" disabled={!row.canEdit || disabled}
            accessibilityRole={row.canEdit ? "button" : "text"}
            accessibilityLabel={row.canEdit ? titles[key] + " sizes and prices" : details[key]}
            onPress={() => open(("/paper-prices/" + key) as Href)}>
            <Text className="text-body-lg font-black text-text-primary">{titles[key]}</Text>
            <Text className="text-caption text-text-secondary">{details[key]}</Text>
            {row.canEdit ? <Text className="text-body font-bold text-text-primary underline">Sizes and prices</Text> : null}
          </Pressable>
          <Toggle label={titles[key]} disabled={disabled} value={on(key)} onChange={v => change(key, v)} />
        </View>
      ))}
      <Note>Printer down or out of paper? Switch it off here. Turn it on again anytime. Your prices are kept.</Note>
    </>
  );
}

export function PaperScreen({ service }: { service?: Service }) {
  const shopId = useSession(paperAccess);
  const actor = useSession(actingContextKey);
  const editor = useSession(state => canRunShop(state.user));
  if (!shopId || !actor || (service && !editor)) return null;
  return <Page key={actor + service} shopId={shopId} actor={actor} editor={editor} service={service} />;
}

function Page({ shopId, actor, editor, service }: { shopId: string; actor: string; editor: boolean; service?: Service }) {
  const scroll = useRef<KeyboardAwareScrollViewRef>(null);
  const { row, draft, change, busy, conflict, blocked, checklist, invalid, message, back, open, save, reload } = usePaperPrices(shopId, actor, editor, service);
  const { top, bottom, left, right } = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const pin = height >= 580 && fontScale <= 1.4;
  const colors = useThemeColors();
  const fields = { draft, change, disabled: busy || conflict, open };
  const footer = row || message ? (
    <View className="border-t border-outline bg-surface" style={{ paddingBottom: bottom }}>
      <View className="mx-auto w-full max-w-lg gap-2 px-4 py-3">
        {message ? <Text accessibilityRole="alert" className="text-center text-body text-text-primary">{message}</Text> : null}
        {conflict || !row ? (
          <SecondaryButton label={conflict ? "Reload and discard edits" : "Try again"} disabled={busy} onPress={reload} />
        ) : blocked ? (
          <SecondaryButton label={"Keep ₱" + amountText(blocked.price) + " and show size switches"} disabled={busy}
            onPress={() => {
              Keyboard.dismiss();
              change(blocked.key, amountText(blocked.price));
              scroll.current?.scrollToEnd?.({ animated: true });
            }} />
        ) : <PrimaryButton label={busy ? "Please wait…" : "Save"} disabled={busy || invalid} onPress={save} />}
      </View>
    </View>
  ) : null;
  const parent = service ? "Paper and prices" : checklist ? "Shop setup" : "My shop";
  return (
    <View className="flex-1 bg-canvas" style={{ paddingTop: top, paddingLeft: left, paddingRight: right }}>
      <View className="mx-auto w-full max-w-lg flex-row items-center gap-1 px-2 py-2">
        <Pressable accessibilityRole="button" accessibilityLabel={"Back to " + parent} className="gg-touch items-center justify-center" onPress={back}>
          <ArrowLeft size={24} color={colors.textPrimary} />
        </Pressable>
        <View className="flex-1">
          <Text accessibilityRole="header" className="text-h3 font-black text-text-primary">{service ? titles[service] : "Paper and prices"}</Text>
          <Text className="text-caption text-text-secondary">{parent}</Text>
        </View>
      </View>
      <FormScrollView scrollRef={scroll} bottomOffset={pin ? 96 + bottom : 20}>
        <View className="mx-auto w-full max-w-lg gap-3 px-4 pb-4">
          {!row ? !message && [1, 2, 3, 4].map(n => <SkeletonBlock key={n} className="h-24 w-full rounded-card" />) :
            !service ? <Overview row={row} {...fields} /> :
            !row.canEdit ? null : service === "scanCopy" ? <ScanPrices row={row} {...fields} /> :
              <PrintPrices row={row} product={service} {...fields} />}
        </View>
        {!pin ? footer : null}
      </FormScrollView>
      {pin ? footer : null}
    </View>
  );
}
