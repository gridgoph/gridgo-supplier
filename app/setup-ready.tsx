import { router, useLocalSearchParams } from "expo-router";
import { Check, Store } from "lucide-react-native";
import { useEffect } from "react";
import { Text, View } from "react-native";

import { PrimaryButton } from "@/components/PrimaryButton";
import { LineStep } from "@/components/onboarding/LineStep";
import { PinMap } from "@/components/onboarding/PinMap";
import { useReadiness } from "@/hooks/useReadiness";
import { useThemeColors } from "@/hooks/useTheme";
import { finishChecklist, finishCopy, hoursDraftFrom, hoursSummary, LINE_STEPS, verifyNote } from "@/lib/shopOnboarding";
import { useGuidedSignup } from "@/store/guidedSignup";
import { useSession } from "@/store/session";

/**
 * Step 8: the finish (report 2EBCAAF0).
 *
 * "You're live!" is said only when GRIDGO says so twice: the finish answered
 * `live`, and the shop's own readiness (`GET /me/supplier-readiness`,
 * `operational.ready`) agrees. With GRIDGO's release switches off — the
 * production default — the same moment is still a finish: the setup is
 * saved, and the screen says GRIDGO checks the shop before students see it.
 *
 * The note under the action is the shop's own verification window and
 * payout limit, read from GRIDGO; with no verification summary it is left out.
 */
export default function SetupReadyScreen() {
  const colors = useThemeColors();
  const live = useLocalSearchParams<{ live?: string }>().live === "1";
  const user = useSession((s) => s.user);
  const signup = useGuidedSignup((s) => s.signup);
  const { readiness } = useReadiness();

  useEffect(() => {
    if (!useGuidedSignup.getState().signup) void useGuidedSignup.getState().loadShop();
  }, []);

  const onMap = live && readiness?.ready !== false;
  const shopName = signup?.steps.shop?.shopName ?? "";
  const copy = finishCopy(shopName, onMap);
  const point = signup?.steps.location?.point ?? null;
  const hours = signup?.steps.hours ? hoursSummary(hoursDraftFrom(signup.steps.hours.schedule)) : null;
  const note = verifyNote(user?.verification);

  return (
    <LineStep
      label={copy.badge}
      filled={LINE_STEPS}
      final
      title={copy.title}
      lede={copy.lede}
      contentClassName="gap-4 pb-4 pt-5"
      footer={
        <>
          <PrimaryButton
            label="Go to Home"
            hint="Adto sa Home"
            onPress={() => router.replace("/(tabs)/home")}
            testID="go-home"
          />
          {note ? (
            <Text className="text-center text-caption text-text-muted" testID="verify-note">
              {note}
            </Text>
          ) : null}
        </>
      }
    >
      {point ? (
        <PinMap
          pin={point}
          label={shopName || "Your shop"}
          height={190}
          accessibilityLabel={`Map showing ${shopName || "your shop"}`}
          testID="live-map"
        >
          <View className="flex-row items-center gap-2 rounded-field bg-surface px-3 py-2">
            <Store size={14} color={colors.textSecondary} aria-hidden />
            <Text className="min-w-0 flex-1 text-body text-text-primary">{copy.mapLine}</Text>
          </View>
        </PinMap>
      ) : null}
      <View className="gap-3 rounded-card bg-surface-variant p-4" testID="live-checklist">
        {finishChecklist(hours).map((item) => (
          <View key={item} className="flex-row items-center gap-3">
            <View className="h-6 w-6 items-center justify-center rounded-pill bg-success">
              <Check size={14} color={colors.accentOn} strokeWidth={3} aria-hidden />
            </View>
            <Text className="min-w-0 flex-1 text-body-lg text-text-primary">{item}</Text>
          </View>
        ))}
      </View>
    </LineStep>
  );
}
