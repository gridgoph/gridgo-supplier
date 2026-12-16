import { useAuth } from "@clerk/expo";
import { router } from "expo-router";
import { House, Store } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";

import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SessionWait } from "@/components/SessionWait";
import { ChoiceCard } from "@/components/onboarding/ChoiceCard";
import { LineStep } from "@/components/onboarding/LineStep";
import { useApplyEntry } from "@/hooks/useApplyEntry";
import { EMPTY_ELIGIBILITY, isHomeKind, type ShopKind } from "@/lib/guidedSignup";
import { HOME_NOT_OPEN_YET, homePrintingOffered, type HomeOffer } from "@/lib/homePrinter";
import { lineStepLabel } from "@/lib/shopOnboarding";
import { useGuidedSignup } from "@/store/guidedSignup";
import { useSignupDraft } from "@/store/signupDraft";

const KINDS: readonly { value: ShopKind; title: string; detail: string; local: string; Icon: typeof Store }[] = [
  {
    value: "print_shop",
    title: "Print shop",
    detail: "Students walk in to your counter",
    local: "Imprentahan nga tindahan",
    Icon: Store,
  },
  {
    value: "home_printer",
    title: "Home printer",
    detail: "You print from home, Short, A4 and Long",
    local: "Nag-print sa balay",
    Icon: House,
  },
];

/**
 * Step 1 of the line: how the shop prints (report 2EBCAAF0).
 *
 * Asked before any account exists, and kept on the phone until there is a
 * session to save it with. "Home printer" is drawn only while GRIDGO offers
 * home printing, so an API without it keeps one honest choice. A phone
 * already signed in goes straight to wherever GRIDGO says the line stands.
 */
export default function SignupStartStep() {
  const { isSignedIn } = useAuth();
  const draft = useSignupDraft((s) => s.draft);
  const patch = useSignupDraft((s) => s.patch);
  const { enter, entering, entryError } = useApplyEntry();
  const [checking, setChecking] = useState(Boolean(isSignedIn) && !useGuidedSignup.getState().homeUnavailable);
  const checked = useRef(false);
  const [offer, setOffer] = useState<HomeOffer>("unknown");
  const homeUnavailable = useGuidedSignup((s) => s.homeUnavailable);
  const homeOffered = offer === "offered" || (offer === "unknown" && !homeUnavailable);

  useEffect(() => {
    let live = true;
    void homePrintingOffered().then((answer) => {
      if (live) setOffer(answer);
    });
    return () => {
      live = false;
    };
  }, []);

  const stored = draft.eligibility ?? EMPTY_ELIGIBILITY;
  const kind: ShopKind = !homeOffered && isHomeKind(stored) ? "print_shop" : (stored.shopKind ?? "print_shop");

  // Signed in already (back from Sign in, or reopening the app): GRIDGO knows
  // where the line stands once it has the first answer.
  useEffect(() => {
    if (!isSignedIn || checked.current || useGuidedSignup.getState().homeUnavailable) return;
    checked.current = true;
    void (async () => {
      const mode = await useGuidedSignup.getState().load();
      if (mode === "legacy" || useGuidedSignup.getState().signup?.steps.eligibility) await enter();
      setChecking(false);
    })();
  }, [enter, isSignedIn]);

  async function next() {
    patch({ eligibility: { ...stored, shopKind: kind } });
    if (isSignedIn) {
      await enter();
      return;
    }
    router.push("/(auth)/signup/account");
  }

  if (checking) return <SessionWait tone="in" role="supplier" />;

  return (
    <LineStep
      label={lineStepLabel(1)}
      filled={1}
      title="How do you print?"
      lede="Pick one. You can add more later."
      footer={
        <>
          {entryError ? <ErrorNotice message={entryError} /> : null}
          <PrimaryButton
            label={entering ? "Opening…" : entryError ? "Try again" : "Continue"}
            hint={entryError ? undefined : "Padayon"}
            disabled={entering}
            onPress={() => void next()}
            testID="start-continue"
          />
          {isSignedIn ? null : (
            <Pressable
              onPress={() => router.replace("/(auth)/login")}
              accessibilityRole="link"
              accessibilityLabel="I already have an account"
              className="gg-touch items-center justify-center"
              style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
            >
              <Text className="text-body-lg font-medium text-text-primary">
                I already have an account · Naa na koy account
              </Text>
            </Pressable>
          )}
        </>
      }
    >
      <View className="gap-3">
        {KINDS.filter((option) => homeOffered || option.value !== "home_printer").map((option) => (
          <ChoiceCard
            key={option.value}
            selected={kind === option.value}
            onPress={() => patch({ eligibility: { ...stored, shopKind: option.value } })}
            title={option.title}
            detail={option.detail}
            local={option.local}
            Icon={option.Icon}
            testID={`kind-${option.value}`}
          />
        ))}
      </View>
      {homeUnavailable ? (
        <Text className="text-caption text-text-muted" testID="home-not-open">
          {HOME_NOT_OPEN_YET}
        </Text>
      ) : null}
    </LineStep>
  );
}
