import { useAuth, useClerk, useUser } from "@clerk/expo";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";

import { BusyOverlay } from "@/components/BusyOverlay";
import { DigitBoxes, digitsOf } from "@/components/DigitBoxes";
import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { FieldShell } from "@/components/controls/FieldShell";
import { PasswordField } from "@/components/controls/PasswordField";
import { TextField } from "@/components/controls/TextField";
import { LineStep } from "@/components/onboarding/LineStep";
import { useApplyEntry, useClerkSignUpFlow } from "@/hooks/useApplyEntry";
import {
  clerkOffersPhoneNumbers,
  confirmPhoneCode,
  PHONE_CHECK_FAILED,
  resendPhoneCode,
  startPhoneConfirm,
  type ClerkPhoneNumber,
  type ClerkPhoneUser,
} from "@/lib/clerkPhone";
import { philippineMobile } from "@/lib/guidedSignup";
import { isEmailish } from "@/lib/onboardingSteps";
import { PASSWORD_RULE, newPasswordProblem } from "@/lib/signup";
import { lineStepLabel, maskedMobile } from "@/lib/shopOnboarding";
import { useSignupDraft } from "@/store/signupDraft";

const RESEND_SECONDS = 60;

type Phase =
  | { kind: "form" }
  | { kind: "email_code" }
  /** Signed in; waiting for Clerk's user record before texting the mobile. */
  | { kind: "texting" }
  | { kind: "phone_code"; phone: ClerkPhoneNumber };

/**
 * Step 2 of the line: one account for the person and the shop, then the
 * texted code (report 2EBCAAF0).
 *
 * GRIDGO checks the mobile on Clerk's own record, never on what was typed,
 * so the number is confirmed here with a code before the shop is saved. A
 * Clerk instance that also wants the email confirmed asks for that code
 * first. A shop resuming after Sign in sees only its name and mobile: the
 * email and password already exist.
 */
export default function SignupAccountStep() {
  const { isSignedIn } = useAuth();
  const clerk = useClerk();
  const { user } = useUser();
  const clerkUser = user as unknown as ClerkPhoneUser | null;
  const draft = useSignupDraft((s) => s.draft);
  const passwordError = useSignupDraft((s) => s.passwordError);
  const patch = useSignupDraft((s) => s.patch);
  const flow = useClerkSignUpFlow();
  const { enter, entering, entryError } = useApplyEntry();
  const [phase, setPhase] = useState<Phase>({ kind: "form" });
  const [showProblems, setShowProblems] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const texting = useRef(false);

  const mobile = philippineMobile(draft.phone);
  const problems = {
    contactName: draft.contactName.trim() ? null : "Enter your name.",
    phone: mobile ? null : "Enter a mobile number like 0917 123 4567.",
    email: isSignedIn || isEmailish(draft.email) ? null : "Enter your email, like you@gmail.com.",
    password: isSignedIn ? null : newPasswordProblem(draft.password),
  };
  const shown = (field: keyof typeof problems) => (showProblems ? problems[field] : null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((left) => left - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  // Once Clerk hands over the signed-in user, text the mobile.
  useEffect(() => {
    if (phase.kind !== "texting" || !clerkUser || !mobile || texting.current) return;
    texting.current = true;
    void (async () => {
      const started = await startPhoneConfirm(clerkUser, mobile);
      texting.current = false;
      if (started.status === "verified") {
        if (!(await enter(true))) setPhase({ kind: "form" });
      } else if (started.status === "code_sent") {
        setCode("");
        setResendIn(RESEND_SECONDS);
        setPhase({ kind: "phone_code", phone: started.phone });
      } else {
        setError(started.message);
        setPhase({ kind: "form" });
      }
    })();
  }, [clerkUser, enter, mobile, phase.kind]);

  /** Signed in: text the mobile, or carry on in the older steps where Clerk keeps no mobiles. */
  async function afterSignIn() {
    const enabled = await clerkOffersPhoneNumbers(clerk.publishableKey);
    if (enabled === null) {
      setPhase({ kind: "form" });
      setError(PHONE_CHECK_FAILED);
      return;
    }
    if (!enabled) {
      setPhase({ kind: "form" });
      await enter(false);
      return;
    }
    setPhase({ kind: "texting" });
  }

  async function sendCode() {
    if (working) return;
    setError(null);
    if (Object.values(problems).some(Boolean)) {
      setShowProblems(true);
      return;
    }
    setBusy(true);
    try {
      if (isSignedIn) {
        await afterSignIn();
        return;
      }
      const outcome = await flow.create({ email: draft.email, password: draft.password });
      if (outcome === "email_code") {
        setCode("");
        setPhase({ kind: "email_code" });
      } else if (outcome === "ready") {
        await afterSignIn();
      }
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    if (digitsOf(code).length < 6) return;
    setError(null);
    setBusy(true);
    try {
      if (phase.kind === "email_code") {
        const outcome = await flow.verify(code);
        if (outcome === "ready") {
          setCode("");
          await afterSignIn();
        }
        return;
      }
      if (phase.kind === "phone_code" && clerkUser) {
        const problem = await confirmPhoneCode(clerkUser, phase.phone, code);
        if (problem) {
          setError(problem);
          return;
        }
        if (!(await enter(true))) setPhase({ kind: "form" });
      }
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError(null);
    if (phase.kind === "phone_code") {
      const problem = await resendPhoneCode(phase.phone);
      if (problem) setError(problem);
      else setResendIn(RESEND_SECONDS);
    } else if (phase.kind === "email_code") {
      await flow.resend();
      setResendIn(RESEND_SECONDS);
    }
  }

  const working = busy || entering || phase.kind === "texting";
  const shownError = error ?? flow.error ?? entryError;

  if (phase.kind === "email_code" || phase.kind === "phone_code") {
    const sentTo = phase.kind === "phone_code" ? maskedMobile(phase.phone.phoneNumber) : draft.email.trim();
    return (
      <LineStep
        label={lineStepLabel(2)}
        filled={2}
        title="Enter the code"
        lede={`Sent to ${sentTo}.`}
        footer={
          <>
            {shownError ? <ErrorNotice message={shownError} /> : null}
            <PrimaryButton
              label={working ? "Checking…" : "Verify"}
              hint="I-verify"
              disabled={working || digitsOf(code).length < 6}
              onPress={() => void verify()}
              testID="code-verify"
            />
          </>
        }
      >
        <DigitBoxes value={code} onChange={setCode} onSubmit={() => void verify()} editable={!working} oneTimeCode />
        <View className="flex-row flex-wrap items-center">
          {resendIn > 0 ? (
            <Text className="text-body-lg text-text-secondary">
              Resend code in <Text className="font-bold text-text-primary">{`0:${String(resendIn).padStart(2, "0")}`}</Text>
            </Text>
          ) : (
            <Pressable onPress={() => void resend()} accessibilityRole="button" className="gg-touch justify-center">
              <Text className="text-body-lg text-text-primary underline">Resend code</Text>
            </Pressable>
          )}
          <Text className="text-body-lg text-text-secondary">{" · "}</Text>
          <Pressable
            onPress={() => {
              setError(null);
              setPhase({ kind: "form" });
            }}
            accessibilityRole="button"
            className="gg-touch justify-center"
          >
            <Text className="text-body-lg text-text-primary underline">
              {phase.kind === "phone_code" ? "Change number" : "Change email"}
            </Text>
          </Pressable>
        </View>
      </LineStep>
    );
  }

  return (
    <LineStep
      label={lineStepLabel(2)}
      filled={2}
      title={isSignedIn ? "Your contact details" : "Create your account"}
      lede={isSignedIn ? "Confirm the mobile number for your shop." : "One account for you and your shop."}
      contentClassName="gap-3 pb-4 pt-5"
      overlay={<BusyOverlay visible={working} label={isSignedIn ? "Checking your mobile…" : "Making your account…"} />}
      footer={
        <>
          {shownError ? <ErrorNotice message={shownError} /> : null}
          <PrimaryButton
            label={shownError === PHONE_CHECK_FAILED ? "Try again" : "Continue"}
            disabled={working}
            onPress={() => void sendCode()}
            testID="account-send-code"
          />
        </>
      }
    >
      <FieldShell label="Your name" error={shown("contactName")}>
        <TextField
          value={draft.contactName}
          onChange={(contactName) => patch({ contactName })}
          kind="name"
          placeholder="First and last name"
          accessibilityLabel="Your name"
        />
      </FieldShell>
      <FieldShell label="Mobile number" error={shown("phone")}>
        <TextField
          value={draft.phone}
          onChange={(phone) => patch({ phone })}
          kind="phone"
          placeholder="+63 917 123 4567"
          accessibilityLabel="Mobile number"
        />
      </FieldShell>
      {isSignedIn ? null : (
        <>
          <FieldShell label="Email" error={shown("email")}>
            <TextField
              value={draft.email}
              onChange={(email) => patch({ email })}
              kind="email"
              placeholder="you@example.com"
              accessibilityLabel="Email"
            />
          </FieldShell>
          <FieldShell label="Password" hint={PASSWORD_RULE} error={passwordError ?? shown("password")}>
            <PasswordField
              value={draft.password}
              onChange={(password) => patch({ password })}
              kind="new-password"
              placeholder="Choose a password"
              accessibilityLabel="Password"
              returnKeyType="done"
              onSubmit={() => void sendCode()}
            />
          </FieldShell>
        </>
      )}
      {/* Clerk's bot check mounts here on web. */}
      <View nativeID="clerk-captcha" />
    </LineStep>
  );
}
