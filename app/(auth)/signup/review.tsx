import { useAuth, useClerk, useSignUp } from "@clerk/expo";
import { router } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { Pressable } from "@/components/Pressable";

import { BusyOverlay } from "@/components/BusyOverlay";
import { ErrorNotice } from "@/components/ErrorNotice";
import { JobTicketCode } from "@/components/JobTicketCode";
import { HowYouEarn } from "@/components/money/HowYouEarn";
import { OnboardingStep } from "@/components/OnboardingStep";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SupplierTermsNotice } from "@/components/SupplierTermsNotice";
import { ApplyConsentFields } from "@/components/legal/ApplyConsentFields";
import { PUBLISHED_CATALOG } from "@/data/serviceCatalog";
import { handleSignupError } from "@/hooks/useApplyEntry";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import {
  awaitClerkSessionToken,
  clerkErrorMessage,
  clerkTokenProvider,
  isAlreadySignedInError,
  splitPersonName,
} from "@/lib/clerk";
import { continuationAfterSignUp } from "@/lib/clerkSignUp";
import { firstIncompleteStep, stepAt, type OnboardingStep as Step } from "@/lib/onboardingSteps";
import { coordinateText, isPlaced } from "@/lib/shopLocation";
import type { ShopMoneySchedule } from "@/lib/shopMoney";
import { debugAuth } from "@/lib/debugAuth";
import {
  APPLY_CONSENT_REFUSED,
  applyDocuments,
  EMPTY_APPLY_CONSENT,
  enrollmentConsentBody,
  type ApplyConsent,
} from "@/lib/legal";
import { legalContext } from "@/lib/legalContext";
import { enrollmentIdempotencyKey, toEnrollRequest } from "@/lib/signup";
import { useLegalLibrary } from "@/store/legalLibrary";
import { useSession } from "@/store/session";
import { rememberJobsHandledBy } from "@/store/teamSetup";
import { offerVerifyAfterSignup } from "@/store/verifyOffer";
import { useSignupDraft } from "@/store/signupDraft";

/**
 * Last step: one read through, then the account.
 *
 * Everything here is a way back to where it was typed — recognition rather than
 * recall. Nothing on this screen promises work: the last panel says what
 * actually happens, which is that Operations reviews the shop before a job
 * ever arrives.
 *
 * Send creates a Clerk session if this phone is not already signed in, then
 * enrolls the shop. Papers are collected after the account exists.
 *
 * The last thing on the screen is the agreement: the Terms, the Privacy Notice
 * and the Supplier Agreement as GRIDGO has them in effect, and an unticked box.
 * Send checks the box before anything else — before a Clerk identity is made —
 * and the enrollment names exactly the versions drawn here
 * (`legalConsent`, gridgo-api `docs/LEGAL_API.md`).
 */
export default function ReviewStep() {
  const draft = useSignupDraft((s) => s.draft);
  const patch = useSignupDraft((s) => s.patch);
  const clearDraft = useSignupDraft((s) => s.clear);
  const { enrollSupplier, error, clearError } = useSession();
  const { signUp } = useSignUp();
  const { isSignedIn, getToken } = useAuth();
  const { setActive } = useClerk();
  const step = stepAt("review");
  const incomplete = firstIncompleteStep(draft, { clerkSession: Boolean(isSignedIn) });
  // "How you earn" in GRIDGO's own words, read once the Clerk session exists.
  // Quiet: a GRIDGO without daily payouts, or one that will not answer an
  // account it has not enrolled yet, leaves the panel out.
  const [earnSchedule, setEarnSchedule] = useState<ShopMoneySchedule | null>(null);
  useEffect(() => {
    if (!isSignedIn) return;
    let live = true;
    void api.getShopMoneySchedule().then((next) => {
      if (live) setEarnSchedule(next);
    });
    return () => {
      live = false;
    };
  }, [isSignedIn]);
  const [verifying, setVerifying] = useState(false);
  const [code, setCode] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState<ApplyConsent>(EMPTY_APPLY_CONSENT);
  const [consentProblem, setConsentProblem] = useState(false);
  const libraryStatus = useLegalLibrary((s) => s.status);
  const documents = applyDocuments(useLegalLibrary((s) => s.documents));
  // Without the legal library GRIDGO has nothing to record an agreement
  // against, and enrolls on the old body.
  const legacyApply = libraryStatus === "unsupported";

  useEffect(() => {
    void useLegalLibrary.getState().load({ force: true });
  }, []);

  // Only the Send / verify action owns this overlay. Session `loading` is
  // Clerk projecting `/auth/me` for any signed-in identity — including a
  // shop that has not enrolled yet. Sign-up `fetchStatus` is Clerk loading
  // its SignUp resource. Either one staying "in flight" used to paint
  // "Opening your shop account" with no way to finish or fail.
  const sending = busy;
  const shownError = localError ?? error;

  async function continueSignUp(options?: { allowEmailCode?: boolean }): Promise<"ready" | "email_code" | "blocked"> {
    if (!signUp) return "blocked";
    const next = continuationAfterSignUp({
      status: signUp.status,
      unverifiedFields: signUp.unverifiedFields,
      missingFields: signUp.missingFields,
      existingSession: signUp.existingSession,
    });

    if (next.kind === "existing_session") {
      try {
        await setActive({ session: next.sessionId });
      } catch {
        // Already the active session — the token wait below is the test.
      }
      return "ready";
    }
    if (next.kind === "complete") {
      const finalized = await signUp.finalize();
      if (finalized.error && !isAlreadySignedInError(finalized.error)) {
        throw finalized.error;
      }
      return "ready";
    }
    if (next.kind === "email_code") {
      if (options?.allowEmailCode === false) {
        throw new Error("Your email is verified, but the account still needs attention.");
      }
      const sent = await signUp.verifications.sendEmailCode();
      if (sent.error) throw sent.error;
      setVerifying(true);
      return "email_code";
    }
    // A shop applies with its email; a texted code is a teammate's path, not this one.
    setLocalError(next.kind === "blocked" ? next.message : "Your account could not be created yet. Check your details and try again.");
    return "blocked";
  }

  async function ensureClerkSession(): Promise<"ready" | "email_code" | "blocked"> {
    if (isSignedIn) return "ready";
    if (!signUp) {
      setLocalError("GRIDGO could not start your sign-up. Try again in a moment.");
      return "blocked";
    }
    const result = await signUp.password({
      emailAddress: draft.email.trim().toLowerCase(),
      password: draft.password,
      ...splitPersonName(draft.contactName),
    });
    if (result.error) {
      if (isAlreadySignedInError(result.error)) return "ready";
      throw result.error;
    }
    return continueSignUp();
  }

  async function enroll(): Promise<boolean> {
    const profile = toEnrollRequest(draft);
    if (!profile) {
      router.push("/(auth)/signup/location");
      return false;
    }
    let request: api.SupplierEnrollment = profile;
    if (!legacyApply) {
      if (!documents || !consent.agreed) {
        setConsentProblem(true);
        return false;
      }
      request = {
        ...profile,
        legalConsentVersion: api.LEGAL_CONSENT_VERSION,
        legalConsent: enrollmentConsentBody(
          documents.map((doc) => doc.id),
          consent,
          await legalContext(),
        ),
      };
    }
    const key = enrollmentIdempotencyKey(draft.enrollKey);
    if (key !== draft.enrollKey) patch({ enrollKey: key });

    api.setTokenProvider(clerkTokenProvider(getToken));
    const token = await awaitClerkSessionToken(getToken);
    debugAuth("enroll-token", { hasToken: Boolean(token), clerkSignedIn: Boolean(isSignedIn) });
    if (!token) {
      setLocalError("GRIDGO could not confirm your sign-in. Wait a moment and try again.");
      return false;
    }

    const created = await enrollSupplier(request, key);
    debugAuth("enroll-result", { created });
    if (!created) {
      if (useSession.getState().error === APPLY_CONSENT_REFUSED) {
        // Nothing was enrolled. Read the terms again, and ask again for a tick
        // given to what is now on screen — under a fresh key, because the
        // retry is a different body.
        setConsent((current) => ({ ...current, agreed: false }));
        patch({ enrollKey: "" });
        void useLegalLibrary.getState().load({ force: true });
      }
      return false;
    }
    // Saved beside the account, never inside the enrollment body: an older
    // GRIDGO refuses an enroll with a field it does not know. A shop with
    // staff lands on the Team screen to add them while it carries on.
    rememberJobsHandledBy(draft.jobsHandledBy ?? "just_me");
    offerVerifyAfterSignup();
    clearDraft();
    router.replace("/(tabs)/home");
    return true;
  }

  async function open() {
    clearError();
    setLocalError(null);
    useSignupDraft.setState({ passwordError: null });
    if (incomplete) {
      router.push(incomplete.route);
      return;
    }
    if (!toEnrollRequest(draft)) {
      router.push("/(auth)/signup/location");
      return;
    }
    // The agreement is checked before an identity is made: a Clerk account for
    // a shop that has not agreed to anything is one nobody can use.
    if (!legacyApply && (!documents || !consent.agreed)) {
      setConsentProblem(true);
      return;
    }

    setBusy(true);
    try {
      const clerk = await ensureClerkSession();
      if (clerk !== "ready") return;
      await enroll();
    } catch (caught) {
      if (isAlreadySignedInError(caught)) {
        try {
          await enroll();
          return;
        } catch (retry) {
          setLocalError(
            clerkErrorMessage(retry, "GRIDGO could not open your shop account. Try again."),
          );
          return;
        }
      }
      const handled = !isSignedIn && handleSignupError(caught, draft.email);
      if (handled) {
        if (handled === "password") router.dismissTo("/(auth)/signup");
        return;
      }
      setLocalError(
        clerkErrorMessage(caught, "GRIDGO could not open your shop account. Check your details and try again."),
      );
    } finally {
      setBusy(false);
    }
  }

  async function verifyEmail() {
    const typed = code.replace(/\D/g, "");
    if (!signUp || typed.length < 6) return;
    clearError();
    setLocalError(null);
    setBusy(true);
    try {
      const result = await signUp.verifications.verifyEmailCode({ code: typed });
      if (result.error) throw result.error;
      const next = await continueSignUp({ allowEmailCode: false });
      if (next !== "ready") return;
      await enroll();
    } catch (caught) {
      setLocalError(clerkErrorMessage(caught, "That code could not be verified."));
    } finally {
      setBusy(false);
    }
  }

  async function resendCode() {
    if (!signUp) return;
    clearError();
    setLocalError(null);
    setBusy(true);
    try {
      const sent = await signUp.verifications.sendEmailCode();
      if (sent.error) throw sent.error;
    } catch (caught) {
      setLocalError(clerkErrorMessage(caught, "GRIDGO could not send another code. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <OnboardingStep
      id="review"
      title={verifying ? "Check your email" : step.title}
      lede={verifying ? "" : step.lede}
      contentClassName="gap-3 pb-4 pt-4"
      overlay={
        <BusyOverlay
          visible={sending && !verifying}
          label="Opening your shop account. Do not close the app."
        />
      }
      footer={
        verifying ? null : (
          <>
            {shownError ? <ErrorNotice message={shownError} /> : null}
            <PrimaryButton
              label={sending ? "Sending your application…" : "Send my application"}
              disabled={sending}
              onPress={() => void open()}
            />
          </>
        )
      }
    >
      {verifying ? (
        <JobTicketCode
          title=""
          email={draft.email.trim()}
          value={code}
          onChange={setCode}
          onVerify={() => void verifyEmail()}
          onResend={() => void resendCode()}
          busy={sending}
          error={shownError}
        />
      ) : (
        <>
          <ReviewCard
            step={stepAt("shop")}
            lines={[draft.shopName, draft.contactName, draft.email, draft.phone].filter(Boolean)}
            missing={incomplete?.id === "shop"}
          />

          <ReviewCard
            step={stepAt("location")}
            lines={
              isPlaced(draft.pin)
                ? [draft.pin.label || "No address on the pin yet", coordinateText(draft.pin)]
                : []
            }
            missing={!isPlaced(draft.pin)}
          />

          <ReviewCard
            step={stepAt("services")}
            lines={draft.categoryCodes.map((code, index) => `${index + 1}. ${categoryName(code)}`)}
            missing={draft.categoryCodes.length === 0}
          />

          <ReviewCard
            step={stepAt("team")}
            lines={[draft.jobsHandledBy === "me_and_staff" ? "Me and staff" : "Just me"]}
          />

          <View className="gg-panel gap-2">
            <Text className="text-body font-medium text-text-primary">
              What happens after you press this
            </Text>
            <Text className="text-body text-text-secondary">
              GRIDGO opens your account and signs you in. No job is matched to your shop until
              Operations has read all of this and approved it — so your floor stays empty until then,
              and the app will say so rather than looking like a quiet day.
            </Text>
            <Text className="text-body text-text-secondary">
              They usually come back within a working day. You will not need to apply again.
            </Text>
          </View>

          <HowYouEarn schedule={earnSchedule} />

          <SupplierTermsNotice />

          <View className="pt-3">
            <ApplyConsentFields
              consent={consent}
              onChange={(next) => {
                setConsent(next);
                setConsentProblem(false);
              }}
              documents={documents}
              status={libraryStatus}
              onRetry={() => void useLegalLibrary.getState().load({ force: true })}
              showProblem={consentProblem}
              disabled={sending}
            />
          </View>
        </>
      )}
      <View nativeID="clerk-captcha" />
    </OnboardingStep>
  );
}

/** One step, summarised, and a way back to the screen it was typed on. */
function ReviewCard({
  step,
  lines,
  missing,
  emptyLine,
}: {
  step: Step;
  lines: string[];
  missing?: boolean;
  emptyLine?: string;
}) {
  const colors = useThemeColors();

  return (
    <Pressable
      onPress={() => router.push(step.route)}
      accessibilityRole="button"
      accessibilityLabel={`Change ${step.title.toLowerCase()}`}
      className="gg-card flex-row items-start gap-3"
      style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
    >
      <View className="min-w-0 flex-1 gap-1">
        <Text className="text-caption text-text-muted">{step.title}</Text>
        {lines.length ? (
          lines.map((line) => (
            <Text key={line} className="text-body text-text-primary">
              {line}
            </Text>
          ))
        ) : (
          <Text className={missing ? "text-body text-error" : "text-body text-text-muted"}>
            {missing ? "Still needed — tap to fill this in" : (emptyLine ?? "Nothing added")}
          </Text>
        )}
      </View>
      <View className="pt-0.5">
        <ChevronRight size={20} color={colors.textMuted} aria-hidden />
      </View>
    </Pressable>
  );
}

function categoryName(code: string): string {
  return PUBLISHED_CATALOG.find((category) => category.code === code)?.name ?? code;
}
