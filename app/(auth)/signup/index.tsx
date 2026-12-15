import { PrivacyPolicyLink } from "@/components/AccountPrivacy";
import { useAuth, useUser } from "@clerk/expo";
import { router } from "expo-router";
import { useEffect, useState } from "react";

import { OnboardingStep } from "@/components/OnboardingStep";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { FieldShell } from "@/components/controls/FieldShell";
import { PasswordField } from "@/components/controls/PasswordField";
import { TextField } from "@/components/controls/TextField";
import { WHY_WE_ASK } from "@/lib/legal";
import { hasProblems, shopStepProblems, stepAt } from "@/lib/onboardingSteps";
import { PASSWORD_RULE } from "@/lib/signup";
import { useSignupDraft } from "@/store/signupDraft";

/**
 * Step one: who the shop is and how GRIDGO reaches it.
 *
 * The identity first, because it is what a shop owner already knows by heart —
 * nothing here needs looking up, so the flow starts moving before it asks for
 * anything that does.
 *
 * A live Clerk session has already chosen the email. Password is how a new
 * identity is created; it is not asked again here.
 */
export default function ShopIdentityStep() {
  const draft = useSignupDraft((s) => s.draft);
  const passwordError = useSignupDraft((s) => s.passwordError);
  const patch = useSignupDraft((s) => s.patch);
  const { isSignedIn } = useAuth();
  const { user: clerkUser } = useUser();
  const [showProblems, setShowProblems] = useState(false);

  const clerkEmail = clerkUser?.primaryEmailAddress?.emailAddress?.trim() ?? "";
  useEffect(() => {
    if (!isSignedIn || !clerkEmail || draft.email === clerkEmail) return;
    patch({ email: clerkEmail });
  }, [clerkEmail, draft.email, isSignedIn, patch]);

  const step = stepAt("shop");
  const problems = shopStepProblems(draft, { clerkSession: Boolean(isSignedIn) });
  const problem = (field: string) => (showProblems ? (problems[field] ?? null) : null);

  function next() {
    if (hasProblems(problems)) {
      setShowProblems(true);
      return;
    }
    router.push("/(auth)/signup/location");
  }

  return (
    <OnboardingStep
      id="shop"
      title={step.title}
      lede={
        isSignedIn
          ? "Finish opening your shop. This sign-in is already live — GRIDGO just needs the shop details."
          : step.lede
      }
      contentClassName="gap-6 pb-4 pt-4"
      footer={
        <>
          <PrimaryButton label="Continue" onPress={next} />
          {isSignedIn ? null : (
            <SecondaryButton
              label="I already have an account"
              onPress={() => router.replace("/(auth)/login")}
            />
          )}
        </>
      }
    >
      <FieldShell label="Shop name" error={problem("shopName")}>
        <TextField
          value={draft.shopName}
          onChange={(shopName) => patch({ shopName })}
          kind="name"
          placeholder="PrintRight Davao"
          accessibilityLabel="Shop name"
        />
      </FieldShell>

      <FieldShell
        label="Your name"
        hint="Who GRIDGO calls when a job needs a decision."
        error={problem("contactName")}
      >
        <TextField
          value={draft.contactName}
          onChange={(contactName) => patch({ contactName })}
          kind="name"
          placeholder="Ben Santos"
          accessibilityLabel="Your name"
        />
      </FieldShell>

      <FieldShell label="Email" error={problem("email")}>
        <TextField
          value={draft.email}
          onChange={(email) => patch({ email })}
          kind="email"
          placeholder="you@yourshop.ph"
          accessibilityLabel="Email"
          editable={!isSignedIn}
        />
      </FieldShell>

      <FieldShell
        label="Mobile number"
        hint="The rider collecting from you gets this number."
        why={WHY_WE_ASK.phone}
        error={problem("phone")}
      >
        <TextField
          value={draft.phone}
          onChange={(phone) => patch({ phone })}
          kind="phone"
          placeholder="0917 123 4567"
          accessibilityLabel="Mobile number"
        />
      </FieldShell>

      {isSignedIn ? null : (
        <FieldShell
          label="Password"
          hint={PASSWORD_RULE}
          error={passwordError ?? problem("password")}
        >
          <PasswordField
            value={draft.password}
            onChange={(password) => patch({ password })}
            kind="new-password"
            placeholder="Choose a password"
            accessibilityLabel="Password"
            returnKeyType="done"
            onSubmit={next}
          />
        </FieldShell>
      )}
      <PrivacyPolicyLink />
    </OnboardingStep>
  );
}
