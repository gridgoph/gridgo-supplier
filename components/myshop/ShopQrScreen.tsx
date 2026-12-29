import { router, type Href } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ArrowLeft } from "lucide-react-native";
import { ActivityIndicator, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { WordmarkGo } from "@/components/PreviewWordmark";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { CounterQr, ShopQrIcon } from "@/components/myshop/ShopQrArt";
import { useShopCode } from "@/hooks/useShopCode";
import { useThemeColors } from "@/hooks/useTheme";
import type { ShopCode, ShopPrint } from "@/lib/shopCode";
import { shopCodeAccess, useSession } from "@/store/session";

const stats = [
  ["scansThisWeek", "scan", "Scans this week", "Clients who opened your page"],
  ["orders", "document", "Orders from your QR", "In-store orders"],
  ["newUsers", "gift", "New GRIDGO users", "They downloaded from your shop"],
] as const;

const statusLabels = {
  requested: "Official sign requested",
  printing: "Your official sign is printing",
  installed: "Official sign installed",
};

const formats: [ShopPrint, string][] = [
  ["sign.pdf", "Download sign PDF"],
  ["sign.svg", "Download sign SVG"],
  ["qr.svg", "Download QR only (SVG)"],
];

function Summary({ row }: { row: ShopCode }) {
  return (
    <View className="gap-3">
      <View className="items-center rounded-xl bg-action-yellow px-3 py-4">
        <CounterQr edge={168} url={row.url} />
        <Text className="mt-2 text-center text-body-lg font-black text-action-yellow-on">{row.shopName}</Text>
        <Text selectable className="text-h1 font-black text-action-yellow-on" style={{ letterSpacing: 1 }}>{row.code}</Text>
      </View>
      <View className="flex-row items-center gap-3 rounded-card border border-outline bg-surface p-3">
        <ShopQrIcon name="lock" />
        <View className="flex-1">
          <Text className="text-body-lg font-black text-text-primary">This code never changes</Text>
          <Text className="text-body text-text-secondary">Your sign keeps working even if you move or change your name.</Text>
        </View>
      </View>
      <View className="rounded-card border border-outline bg-surface">
        {stats.map(([key, icon, title, subtitle], index) => (
          <View key={key} className={`flex-row items-center gap-3 px-3 py-2 ${index ? "border-t border-outline" : ""}`}>
            <ShopQrIcon name={icon} />
            <View className="flex-1">
              <Text className="text-body-lg font-black text-text-primary">{title}</Text>
              <Text className="text-caption text-text-secondary">{subtitle}</Text>
            </View>
            <View className="rounded-md bg-success-soft px-3 py-1">
              <Text className="text-body font-black text-success">{row.stats[key]}</Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function Sign({ row }: { row: ShopCode }) {
  return (
    <View className="gap-4">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <View className="rounded-sm bg-action-yellow-on px-2 py-1">
          <Text className="text-h2 font-black text-white">GRID<WordmarkGo /></Text>
        </View>
        <View className="rounded-pill bg-action-yellow-on px-3 py-2">
          <Text className="text-caption font-bold text-action-yellow">Official partner</Text>
        </View>
      </View>
      <Text className="font-black text-action-yellow-on" style={{ fontSize: 52, lineHeight: 54 }}>
        {"Scan.\nPrint.\nDone."}
      </Text>
      <View className="self-center rounded-xl border-2 border-action-yellow-on bg-white p-1">
        <CounterQr edge={210} url={row.url} />
      </View>
      <View className="flex-row items-center justify-between gap-3 rounded-lg bg-action-yellow-on px-4 py-3">
        <Text className="flex-1 text-body-lg font-bold text-white">{row.shopName}</Text>
        <Text className="text-body-lg font-black text-action-yellow">{row.code}</Text>
      </View>
      <Text className="text-center text-body font-medium text-action-yellow-on">
        {"See prices, order and pay on your phone.\nNo app yet? The same code gets it for you."}
      </Text>
    </View>
  );
}

export function ShopQrScreen({ printing = false }: { printing?: boolean }) {
  const shopId = useSession(shopCodeAccess);
  return shopId ? <ShopPage key={shopId} shopId={shopId} printing={printing} /> : null;
}

function ShopPage({ shopId, printing }: { shopId: string; printing: boolean }) {
  const { row, message, busy, retry, act } = useShopCode(shopId);
  const colors = useThemeColors();
  const { top, bottom, left, right } = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const pin = height >= 580 && fontScale <= 1.4;
  const footer = row ? (
    <View className="border-t border-outline bg-surface" style={{ paddingBottom: bottom }}>
      <View className="mx-auto w-full max-w-lg gap-2 px-4 py-3">
        {message ? <Text accessibilityRole="alert" className="text-center text-body text-text-primary">{message}</Text> : null}
        {printing ? formats.map(([file, title], index) => {
          const Button = index === 0 ? PrimaryButton : SecondaryButton;
          return <Button key={file} label={busy === file ? "Saving…" : title} disabled={!!busy} onPress={() => void act(file)} />;
        }) : <>
          <PrimaryButton label="Download for printing" disabled={!!busy} onPress={() => router.push("/shop-sign" as Href)} />
          {row.signStatus === "not_ordered" ? (
            <SecondaryButton
              label={busy ? "Requesting…" : "Order an official GRIDGO sign"}
              disabled={!!busy}
              onPress={() => void act("request")}
            />
          ) : (
            <Text className="py-2 text-center text-body font-bold text-text-primary">{statusLabels[row.signStatus]}</Text>
          )}
        </>}
      </View>
    </View>
  ) : null;
  return (
    <View
      className={printing ? "flex-1 bg-action-yellow" : "flex-1 bg-canvas"}
      style={{ paddingTop: top, paddingLeft: left, paddingRight: right }}
    >
      {printing ? <StatusBar style="dark" /> : null}
      <View className="mx-auto w-full max-w-lg flex-row items-center gap-1 px-2 py-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={printing ? "Back to My shop QR" : "Back to My shop"}
          className="gg-touch items-center justify-center"
          onPress={() => router.canGoBack() ? router.back() : router.replace((printing ? "/shop-qr" : "/account") as Href)}
        >
          <ArrowLeft size={24} color={printing ? colors.actionYellowOn : colors.textPrimary} />
        </Pressable>
        <View className="flex-1">
          <Text accessibilityRole="header" className={printing ? "text-h3 font-black text-action-yellow-on" : "text-h3 font-black text-text-primary"}>
            {printing ? "The counter sign" : "My shop QR"}
          </Text>
          {!printing ? <Text className="text-caption text-text-secondary">For your counter</Text> : null}
        </View>
      </View>
      <ScrollView className="flex-1">
        <View className="mx-auto w-full max-w-lg gap-3 px-4 pb-4">
          {row?.paused ? (
            <Text className="rounded-field bg-surface p-3 text-body font-bold text-text-primary">This code is paused. Scans won’t open your shop.</Text>
          ) : null}
          {row ? printing ? <Sign row={row} /> : <Summary row={row} /> : message ? (
            <View className="gap-3 rounded-card bg-surface p-4">
              <Text accessibilityRole="alert" className="text-body text-text-primary">{message}</Text>
              <SecondaryButton label="Try again" onPress={retry} />
            </View>
          ) : <ActivityIndicator accessibilityLabel="Loading your shop QR" color={printing ? colors.actionYellowOn : colors.textPrimary} />}
        </View>
        {!pin ? footer : null}
      </ScrollView>
      {pin ? footer : null}
    </View>
  );
}
