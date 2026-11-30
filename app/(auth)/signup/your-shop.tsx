import { router } from "expo-router";
import { UserRound, UsersRound } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";

import { BusyOverlay } from "@/components/BusyOverlay";
import { ErrorNotice } from "@/components/ErrorNotice";
import { PrimaryButton } from "@/components/PrimaryButton";
import { FieldShell } from "@/components/controls/FieldShell";
import { TextField } from "@/components/controls/TextField";
import { ChoiceCard } from "@/components/onboarding/ChoiceCard";
import { LineStep } from "@/components/onboarding/LineStep";
import { TickRow } from "@/components/onboarding/TickRow";
import { useGuidedStepDraft } from "@/hooks/useApplyEntry";
import { isHomeKind, shopValue } from "@/lib/guidedSignup";
import { HOME_NOT_OPEN_YET, homeKindHonoured } from "@/lib/homePrinter";
import { lineStepLabel, resumeRoute } from "@/lib/shopOnboarding";
import { useGuidedSignup } from "@/store/guidedSignup";
import { useSignupDraft } from "@/store/signupDraft";

type Role = "owner" | "team";

/**
 * Step 3 of the line: the shop's name, who is signing up, and 18+
 * (report 2EBCAAF0).
 *
 * Only an owner opens a shop on this line. A manager or staff member is sent
 * to the team QR instead (report R9): their owner adds them to the shop that
 * already exists. Saving this step also records the answers from step 1 —
 * GRIDGO takes them together, once there is a session.
 */
export default function SignupYourShopStep() {
  useGuidedStepDraft();
  const signup = useGuidedSignup((s) => s.signup);
  const save = useGuidedSignup((s) => s.save);
  const draft = useSignupDraft((s) => s.draft);
  const patch = useSignupDraft((s) => s.patch);
  const eligibility = draft.eligibility ?? { shopKind: null, registrantRole: null, adult: false };
  const home = isHomeKind(eligibility) || isHomeKind(signup?.steps.eligibility);
  const [role, setRole] = useState<Role>("owner");
  const [showProblems, setShowProblems] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prefilled = useRef(false);

  useEffect(() => {
    const saved = signup?.steps.shop;
    if (prefilled.current || !saved) return;
    prefilled.current = true;
    if (!draft.shopName) patch({ shopName: saved.shopName });
  }, [draft.shopName, patch, signup]);

  const nameProblem = draft.shopName.trim() ? null : "Enter your shop's name.";
  const adultProblem = eligibility.adult ? null : "You must be 18 or older to open a shop on GRIDGO.";

  async function next() {
    setError(null);
    if (role === "team") {
      router.push("/join-team");
      return;
    }
    if (nameProblem || adultProblem) {
      setShowProblems(true);
      return;
    }
    setBusy(true);
    try {
      const shopKind = home ? "home_printer" : "print_shop";
      const saved = signup?.steps.eligibility;
      if (!saved || saved.shopKind !== shopKind || saved.registrantRole !== "owner") {
        const before = useGuidedSignup.getState().terms?.locationConsentWording ?? "";
        const result = await save("eligibility", { shopKind, registrantRole: "owner", adult: true });
        if (result.status !== "ok") {
          setError(result.status === "failed" ? result.message : "Try again in a moment.");
          return;
        }
        // A GRIDGO without home printers would open a print shop: say so, and ask again.
        if (home && !homeKindHonoured(before, result.terms.locationConsentWording)) {
          useGuidedSignup.setState({ homeUnavailable: true });
          patch({ eligibility: { ...eligibility, shopKind: null } });
          setError(HOME_NOT_OPEN_YET);
          router.replace("/(auth)/signup/start");
          return;
        }
      }
      const result = await save(
        "shop",
        shopValue({ shopName: draft.shopName, contactName: draft.contactName, phone: draft.phone, ownerPhone: "" }, false),
      );
      if (result.status === "ok") {
        router.push(resumeRoute(result.signup, { home, haveContact: true }));
        return;
      }
      if (result.status === "enrolled") {
        router.replace("/setup");
        return;
      }
      if (result.status === "failed" && /confirm your mobile/i.test(result.message)) {
        router.replace("/(auth)/signup/account");
        return;
      }
      setError(result.status === "failed" ? result.message : "Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <LineStep
      label={lineStepLabel(3)}
      filled={3}
      title="Your shop"
      lede="This is the name students see on the map."
      overlay={<BusyOverlay visible={busy} label="Saving…" />}
      footer={
        <>
          {error ? <ErrorNotice message={error} /> : null}
          <PrimaryButton label="Continue" hint="Padayon" disabled={busy} onPress={() => void next()} testID="shop-continue" />
        </>
      }
    >
      <FieldShell label="Shop name" error={showProblems ? nameProblem : null}>
        <TextField
          value={draft.shopName}
          onChange={(shopName) => patch({ shopName })}
          kind="name"
          placeholder="Your shop's name"
          accessibilityLabel="Shop name"
        />
      </FieldShell>
      <FieldShell label="You are the">
        <View className="gap-3">
          <ChoiceCard
            selected={role === "owner"}
            onPress={() => setRole("owner")}
            title="I own the shop"
            local="Ako ang tag-iya"
            Icon={UserRound}
            testID="role-owner"
          />
          <ChoiceCard
            selected={role === "team"}
            onPress={() => setRole("team")}
            title="Manager or staff?"
            detail="Ask the owner for a team QR instead"
            local="Pangayo og QR sa tag-iya"
            Icon={UsersRound}
            testID="role-team"
          />
        </View>
      </FieldShell>
      {role === "owner" ? (
        <View>
          <TickRow
            checked={eligibility.adult}
            onChange={(adult) => patch({ eligibility: { ...eligibility, adult } })}
            label="I am 18 or older"
            local="18 anyos pataas ko"
            testID="adult-tick"
          />
          {showProblems && adultProblem ? <ErrorNotice message={adultProblem} /> : null}
        </View>
      ) : null}
    </LineStep>
  );
}
