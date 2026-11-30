import { router } from "expo-router";
import { Lock } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { BusyOverlay } from "@/components/BusyOverlay";
import { ErrorNotice } from "@/components/ErrorNotice";
import { PrimaryButton } from "@/components/PrimaryButton";
import { ChoiceCard } from "@/components/onboarding/ChoiceCard";
import { LineStep } from "@/components/onboarding/LineStep";
import { PinMap } from "@/components/onboarding/PinMap";
import { useGuidedStepDraft } from "@/hooks/useApplyEntry";
import { useThemeColors } from "@/hooks/useTheme";
import {
  lineStepLabel,
  metresApart,
  PICKUP_MODES,
  PICKUP_PRIVACY_NOTE,
  pickupStepValue,
  resumeRoute,
  type PickupMode,
} from "@/lib/shopOnboarding";
import { useGuidedSignup } from "@/store/guidedSignup";

/**
 * Step 4.1, home printers only: where students pick up (report 2EBCAAF0,
 * gridgo-api `docs/SHOP_ONBOARDING_API.md`).
 *
 * The home pin stays private. The point chosen here starts on it and is
 * dragged away to the gate, the guardhouse or a landmark; GRIDGO shows it only
 * to the student the printer accepts, until pickup. Delivery only needs no
 * point at all. GRIDGO's two sentences — who sees the point, and how client
 * files are kept — are drawn word for word, and Continue agrees to them.
 */
export default function SignupPickupStep() {
  useGuidedStepDraft();
  const colors = useThemeColors();
  const signup = useGuidedSignup((s) => s.signup);
  const terms = useGuidedSignup((s) => s.terms);
  const save = useGuidedSignup((s) => s.save);
  const home = signup?.steps.location?.point ?? null;
  const savedPickup = signup?.steps.pickup;
  const [mode, setMode] = useState<PickupMode>((savedPickup?.mode as PickupMode | undefined) ?? "guardhouse");
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(savedPickup?.point ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = point ?? (home ? { lat: home.lat, lng: home.lng } : null);

  async function next() {
    setError(null);
    const value = pickupStepValue(mode, shown, {
      pickup: terms?.homePickupPointConsentWording ?? "",
      privacy: terms?.homeFilePrivacyWording ?? "",
    });
    if (!value || !terms?.homeFilePrivacyWording) {
      setError("GRIDGO has not loaded your pickup choices yet. Try again in a moment.");
      return;
    }
    setBusy(true);
    const result = await save("pickup", value);
    setBusy(false);
    if (result.status === "ok") router.push(resumeRoute(result.signup, { home: true, haveContact: true }));
    else if (result.status === "enrolled") router.replace("/setup");
    else setError(result.status === "failed" ? result.message : "Try again in a moment.");
  }

  return (
    <LineStep
      label={lineStepLabel(4, true)}
      filled={4}
      title="Where do students pick up?"
      local="Asa kuhaon sa estudyante ang print?"
      contentClassName="gap-3 pb-4 pt-5"
      overlay={<BusyOverlay visible={busy} label="Saving…" />}
      footer={
        <>
          {error ? <ErrorNotice message={error} /> : null}
          <PrimaryButton label="Continue" hint="Padayon" disabled={busy} onPress={() => void next()} testID="pickup-continue" />
        </>
      }
    >
      <View className="gap-2">
        {PICKUP_MODES.map((option) => (
          <ChoiceCard
            key={option.value}
            selected={mode === option.value}
            onPress={() => setMode(option.value)}
            title={option.label}
            detail={option.detail}
            marker="radio"
            testID={`pickup-${option.value}`}
          />
        ))}
      </View>
      {mode !== "delivery_only" && shown ? (
        <PinMap
          pin={shown}
          label="Pickup point"
          height={150}
          onMove={setPoint}
          accessibilityLabel="Map around your home. Drag the pickup point to where students meet you."
          testID="pickup-map"
        >
          <View className="self-start rounded-pill bg-surface px-3 py-1">
            <Text className="text-caption text-text-secondary">
              {`Drag to move · ${home ? metresApart(home, shown) : 0} m from your home`}
            </Text>
          </View>
        </PinMap>
      ) : null}
      <View className="flex-row gap-2 rounded-card border border-outline px-4 py-3">
        <Lock size={16} color={colors.brand} aria-hidden />
        <Text className="min-w-0 flex-1 text-body text-text-secondary">{PICKUP_PRIVACY_NOTE}</Text>
      </View>
      {terms ? (
        <Text className="text-caption text-text-muted" testID="pickup-consent">
          {[mode === "delivery_only" ? null : terms.homePickupPointConsentWording, terms.homeFilePrivacyWording]
            .filter(Boolean)
            .join(" ")}
        </Text>
      ) : null}
    </LineStep>
  );
}
