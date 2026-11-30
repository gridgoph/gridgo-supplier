import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Keyboard, Text, View } from "react-native";
import type { KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";

import { BusyOverlay } from "@/components/BusyOverlay";
import { ErrorNotice } from "@/components/ErrorNotice";
import { LineStep } from "@/components/onboarding/LineStep";
import { PrimaryButton } from "@/components/PrimaryButton";
import { ShopLocationPicker } from "@/components/ShopLocationPicker";
import { HomePinFields } from "@/components/home/HomePinFields";
import { isHomeKind, isHomeSignup, locationValue, pinStepProblem } from "@/lib/guidedSignup";
import { homePinDraftFrom, homePinProblems, homePinValue, type HomePinDraft } from "@/lib/homePrinter";
import { useGuidedStepDraft } from "@/hooks/useApplyEntry";
import { lineStepLabel, resumeRoute } from "@/lib/shopOnboarding";
import { useGuidedSignup } from "@/store/guidedSignup";
import { useSignupDraft } from "@/store/signupDraft";

/**
 * Step 4 of the line: the pin (report 2EBCAAF0) — search, Use my location,
 * drag, and the arrows to move it a little, all in `ShopLocationPicker`.
 *
 * GRIDGO stores its own location consent with the time it received it and
 * refuses any other wording, so the sentence is drawn above the action word
 * for word, and "Use this pin" is the agreement to it.
 */
export default function SignupPinStep() {
  useGuidedStepDraft();
  const signup = useGuidedSignup((s) => s.signup);
  if (isHomeSignup(signup)) return <HomePinStep />;
  return <ShopPinStep />;
}

/**
 * A home printer's pin (gridgo-api#412): their home, kept private. The same
 * map, plus barangay, street and house type, and GRIDGO's own consent about
 * who sees what — with the plain-words version right above it.
 */
function HomePinStep() {
  const signup = useGuidedSignup((s) => s.signup);
  const terms = useGuidedSignup((s) => s.terms);
  const save = useGuidedSignup((s) => s.save);
  const saved = signup?.steps.location;
  const [draft, setDraft] = useState<HomePinDraft>(() => homePinDraftFrom(saved ?? null));
  const [consented, setConsented] = useState(Boolean(saved?.barangay));
  const [showProblems, setShowProblems] = useState(false);
  const [blocker, setBlocker] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wording = terms?.locationConsentWording ?? "";
  const problems = homePinProblems(draft, consented);
  const shown = showProblems ? { ...problems, ...(blocker ? { pin: blocker } : {}) } : {};

  async function next() {
    setError(null);
    const value = homePinValue(draft, wording);
    if (Object.keys(problems).length || blocker || !value) {
      setShowProblems(true);
      return;
    }
    setBusy(true);
    const result = await save("location", value);
    setBusy(false);
    if (result.status === "ok") router.push(resumeRoute(result.signup, { home: isHomeKind(result.signup.steps.eligibility), haveContact: true }));
    else if (result.status === "enrolled") router.replace("/setup");
    else setError(result.status === "failed" ? result.message : "Try again in a moment.");
  }

  return (
    <>
      <LineStep
        label={lineStepLabel(4, true)}
        filled={4}
        title="Pin your home"
        lede="Only GRIDGO sees your home. You choose where students pick up next."
        overlay={<BusyOverlay visible={busy} label="Saving…" />}
        footer={
          <>
            {error ? <ErrorNotice message={error} /> : null}
            <PrimaryButton label="Use this pin" hint="Gamita kini nga pin" disabled={busy} onPress={() => void next()} />
          </>
        }
      >
        <HomePinFields
          draft={draft}
          onChange={(change) => setDraft((current) => ({ ...current, ...change }))}
          problems={shown}
          wording={wording}
          consented={consented}
          onConsent={setConsented}
          onBlockerChange={setBlocker}
        />
      </LineStep>
    </>
  );
}

function ShopPinStep() {
  const signup = useGuidedSignup((s) => s.signup);
  const terms = useGuidedSignup((s) => s.terms);
  const save = useGuidedSignup((s) => s.save);
  const draft = useSignupDraft((s) => s.draft);
  const patch = useSignupDraft((s) => s.patch);
  const saved = signup?.steps.location;
  const consented = true;
  const [showProblem, setShowProblem] = useState(false);
  const [blocker, setBlocker] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const pickerTop = useRef(0);
  const [searchFocused, setSearchFocused] = useState(false);

  // Resume: the saved pin, if the phone has none of its own.
  useEffect(() => {
    if (saved && !draft.pin) patch({ pin: saved.point });
  }, [draft.pin, patch, saved]);

  useEffect(() => {
    if (!searchFocused) return;
    const showMap = () => scrollRef.current?.scrollTo({ y: pickerTop.current, animated: false });
    showMap();
    const subscription = Keyboard.addListener("keyboardDidShow", showMap);
    return () => subscription.remove();
  }, [searchFocused]);

  const wording = terms?.locationConsentWording ?? "";
  const problem = blocker ?? pinStepProblem(draft.pin, consented);

  async function next() {
    setError(null);
    if (problem || !draft.pin) {
      setShowProblem(true);
      return;
    }
    const value = locationValue(draft.pin, wording);
    if (!value) {
      setShowProblem(true);
      return;
    }
    setBusy(true);
    const result = await save("location", value);
    setBusy(false);
    if (result.status === "ok") router.push(resumeRoute(result.signup, { home: isHomeKind(result.signup.steps.eligibility), haveContact: true }));
    else if (result.status === "enrolled") router.replace("/setup");
    else setError(result.status === "failed" ? result.message : "Try again in a moment.");
  }

  return (
    <LineStep
      label={lineStepLabel(4)}
      filled={4}
      title="Pin your shop"
      lede="Students find you by this pin. Put it on your door."
      fill
      contentClassName="gap-3 pb-4 pt-5"
      scrollRef={scrollRef}
      overlay={<BusyOverlay visible={busy} label="Saving…" />}
      footer={
        <>
          {/* GRIDGO's own consent, word for word: "Use this pin" agrees to it. */}
          {wording ? (
            <Text className="text-caption text-text-muted" testID="location-consent">
              {wording}
            </Text>
          ) : null}
          {showProblem && problem ? <Text className="text-caption text-error">{problem}</Text> : null}
          {error ? <ErrorNotice message={error} /> : null}
          <PrimaryButton
            label="Use this pin"
            hint="Gamita kini nga pin"
            disabled={busy}
            onPress={() => void next()}
          />
        </>
      }
    >
      <View
        onLayout={(event) => {
          pickerTop.current = event.nativeEvent.layout.y;
        }}
      >
        <ShopLocationPicker
          pin={draft.pin}
          onChange={(pin) => patch({ pin })}
          searchPlaceholder="Search address"
          onSearchFocusChange={setSearchFocused}
          onBlockerChange={setBlocker}
        />
      </View>
    </LineStep>
  );
}
