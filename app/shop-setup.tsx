import { router, type Href } from "expo-router";
import { Circle, CircleCheck, CircleDot } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SetupIcon, ShopfrontExample } from "@/components/myshop/SetupArt";
import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { sheetBottomPadding } from "@/components/SheetSurface";
import { jobNotice, useShopSetup } from "@/hooks/useShopSetup";
import { stillSetupOwner, useSetupShop } from "@/hooks/useSetupShop";
import { useThemeColors } from "@/hooks/useTheme";
import { snoozeShopSetup } from "@/lib/api";
import { liveGeneration } from "@/lib/live";
import { canOfferSetup, readShopSetup, setupCopy, setupHref, type ShopSetup } from "@/lib/shopSetup";
import { useExpressAlert } from "@/store/expressAlert";
import { productPreviewOwner, useSession } from "@/store/session";
import { useToasts } from "@/store/toasts";
import { closeSetupNudge, useSetupNudge } from "@/store/setupNudge";

export default function ShopSetupRoute() {
  const shop = useSetupShop();
  const request = useSetupNudge((s) => s.checklist);
  useEffect(() => {
    if (!request || request.setup.shopId !== shop) {
      if (router.canGoBack()) router.back();
      else router.replace("/(tabs)/home");
    }
    return closeSetupNudge;
  }, [request, shop]);
  return request && request.setup.shopId === shop ? <Checklist {...request} /> : null;
}

function Checklist({ setup: initial, onMarket, manual }: { setup: ShopSetup; onMarket: boolean; manual: boolean }) {
  const colors = useThemeColors();
  const { top, bottom } = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const productOwner = useSession(productPreviewOwner);
  const { setup, checking, failed, focused, refresh } = useShopSetup(initial.shopId, initial);
  const [skipPrices, setSkipPrices] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const acting = useRef(false);
  const notice = useToasts(jobNotice);
  const allowed = setup && canOfferSetup(setup, notice, manual);
  const express = useExpressAlert((s) => !!(s.pending || s.open));
  useEffect(() => {
    // The Express presenter already dismisses an open setup sheet.
    if (!express && focused.current && useSetupNudge.getState().sheetOpen && (notice || (!failed && !allowed))) {
      useSetupNudge.setState({ sheetOpen: false });
      router.back();
    }
  }, [allowed, express, failed, focused, notice]);
  if (failed && !express && !notice) return (
    <View className="mx-auto w-full max-w-xl gap-3 rounded-t-xl bg-surface px-5 pt-6"
      style={{ paddingBottom: sheetBottomPadding(bottom) }}>
      <ErrorNotice message="Couldn’t refresh shop setup." retryLabel="Retry shop setup" onRetry={refresh} />
      <SecondaryButton label="Back to Jobs" onPress={() => { if (focused.current) router.back(); }} />
    </View>
  );
  if (!setup || !allowed || !setup.current || express) return null;
  const later = setup.steps.slice(2).find((step) => !step.done);
  const skipped = setup.current === "prices" && skipPrices && later;
  const key = skipped ? skipped.key : setup.current;
  const number = skipped ? setup.steps.indexOf(skipped) + 1 : setup.currentNumber;
  const copy = setupCopy[key];
  const active = () => focused.current && useSetupNudge.getState().sheetOpen && stillSetupOwner(initial.shopId) &&
    !jobNotice(useToasts.getState()) && !useExpressAlert.getState().pending && !useExpressAlert.getState().open;

  function openStep(href: Href) {
    if (acting.current || !active()) return;
    acting.current = true;
    useSetupNudge.setState({ sheetOpen: false });
    router.replace(href);
  }

  async function snooze() {
    if (acting.current || !active()) return;
    acting.current = true;
    const generation = liveGeneration();
    setSending(true);
    setError("");
    try {
      const saved = readShopSetup(await snoozeShopSetup(), initial.shopId);
      if (generation !== liveGeneration() || !active()) return;
      if (!saved.snoozedUntil && !saved.complete) throw new Error("No reminder deadline");
      useSetupNudge.setState({ sheetOpen: false });
      router.back();
    } catch {
      if (generation === liveGeneration() && stillSetupOwner(initial.shopId)) {
        setError("Couldn’t save your reminder. Check your connection and try again.");
      }
    } finally {
      acting.current = false;
      setSending(false);
    }
  }

  return (
    <View className="mx-auto w-full max-w-xl rounded-t-xl bg-surface" accessibilityViewIsModal>
      <ScrollView nestedScrollEnabled style={{ maxHeight: height - top - 32 }}
        contentContainerStyle={{ gap: 12, paddingHorizontal: 20, paddingTop: 24, paddingBottom: sheetBottomPadding(bottom) }}>
        <View className="flex-row items-center gap-3">
          <Text className="text-body font-medium text-text-secondary">{number} of {setup.total} · shop setup</Text>
          <View className="flex-1 flex-row gap-1">
            {setup.steps.map((step) => (
              <View key={step.key} className={step.done || step.key === key
                ? "h-1 flex-1 rounded-pill bg-action-yellow" : "h-1 flex-1 rounded-pill bg-outline"} />
            ))}
          </View>
        </View>
        {key === "photo" ? (
          <View className="h-44 overflow-hidden rounded-card">
            <ShopfrontExample />
          </View>
        ) : (
          <View className="h-16 w-16 items-center justify-center rounded-card bg-surface-variant">
            <SetupIcon name={key} size={40} />
          </View>
        )}
        <Text className="text-h2 font-bold text-text-primary" accessibilityRole="header">{copy.title}</Text>
        <View className={key === "payoutQr" ? "self-start rounded-pill border border-error px-3 py-1" : "self-start rounded-pill bg-action-yellow px-3 py-1"}>
          <Text className={key === "payoutQr" ? "text-caption font-bold text-error" : "text-caption font-bold text-action-yellow-on"}>{copy.badge.toUpperCase()}</Text>
        </View>
        <Text className="text-body-lg text-text-secondary">{key === "prices" && !onMarket ? "Set your own prices so clients see the right total." : copy.body}</Text>
        {copy.local ? <Text className="text-body text-text-secondary">{copy.local}</Text> : null}
        <PrimaryButton label={copy.action} disabled={sending} onPress={() => openStep(setupHref(key))} />
        {key === "prices" && productOwner && !checking ? (
          <SecondaryButton label="Add a product" disabled={sending} onPress={() => {
            if (productPreviewOwner(useSession.getState()) === productOwner) openStep("/preview-products/pick" as Href);
          }} />
        ) : null}
        {key === "prices" && later ? (
          <Pressable className="gg-touch items-center justify-center" accessibilityRole="button"
            disabled={sending} onPress={() => setSkipPrices(true)}>
            <Text className="text-body-lg font-medium text-text-secondary underline">
              {later.key === "payoutQr" ? "Next: payout QR" : "Next: shop photo"}
            </Text>
          </Pressable>
        ) : null}
        {error ? <ErrorNotice message={error} announce /> : null}
        <Pressable className="gg-touch items-center justify-center" accessibilityRole="button"
          disabled={sending} onPress={() => void snooze()}>
          <Text className="text-body-lg font-medium text-text-secondary underline">{sending ? "Saving reminder…" : "Remind me later"}</Text>
        </Pressable>
        <View className="gap-2 border-t border-outline-subtle pt-3">
          {setup.steps.map((step) => {
            const current = step.key === key;
            const Mark = step.done ? CircleCheck : current ? CircleDot : Circle;
            const label = setupCopy[step.key].label;
            return (
              <View key={step.key} className="flex-row items-center gap-2" accessible
                accessibilityLabel={label + (step.done ? ", done" : current ? ", current step" : ", to do")}>
                <Mark size={18} color={step.done ? colors.success : current ? colors.textPrimary : colors.textMuted} aria-hidden />
                <Text className={current ? "text-body font-bold text-text-primary" : step.done ? "text-body text-success" : "text-body text-text-secondary"}>{label}</Text>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}
