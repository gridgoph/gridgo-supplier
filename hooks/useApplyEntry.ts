import { useAuth, useClerk, useSignUp } from "@clerk/expo";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";

import * as api from "@/lib/api";
import {
  awaitClerkSessionToken,
  clerkErrorMessage,
  clerkPasswordError,
  clerkTokenProvider,
  isAlreadySignedInError,
  isExistingEmailError,
} from "@/lib/clerk";
import { clerkOffersPhoneNumbers, PHONE_CHECK_FAILED } from "@/lib/clerkPhone";
import { continuationAfterSignUp } from "@/lib/clerkSignUp";
import { applyRoute } from "@/lib/onboardingSteps";
import { resumeRoute } from "@/lib/shopOnboarding";
import { useGuidedSignup } from "@/store/guidedSignup";
import { useSignInNotice } from "@/store/signInNotice";
import { useSignupDraft } from "@/store/signupDraft";

/**
 * Where apply goes once there is a sign-in.
 *
 * Guided sign-up keeps its draft on GRIDGO, so it needs a Clerk session before
 * anything is saved. `enter()` reads the draft: a GRIDGO that offers the
 * guided flow opens the missions (saving step 0 first when the phone holds
 * it); one that does not carries on with the older four steps, already signed
 * in, exactly as before.
 */
export function useApplyEntry() {
  const { getToken } = useAuth();
  const clerk = useClerk();
  const [entering, setEntering] = useState(false);
  const [entryError, setEntryError] = useState<string | null>(null);

  const enter = useCallback(async (phoneEnabled?: boolean): Promise<boolean> => {
    setEntering(true);
    setEntryError(null);
    try {
      api.setTokenProvider(clerkTokenProvider(getToken));
      const token = await awaitClerkSessionToken(getToken);
      if (!token) {
        setEntryError("GRIDGO could not confirm your sign-in. Wait a moment and try again.");
        return false;
      }
      const store = useGuidedSignup.getState();
      const mode = await store.load();
      if (mode === "legacy") {
        router.replace(applyRoute(useSignupDraft.getState().draft, { clerkSession: true }));
        return true;
      }
      if (mode !== "guided") {
        setEntryError(useGuidedSignup.getState().error ?? "GRIDGO could not open your sign-up. Try again.");
        return false;
      }
      const signup = useGuidedSignup.getState().signup;
      // Not started on GRIDGO yet, and this Clerk cannot confirm a mobile:
      // the guided flow would stop at its first step, so use the older one.
      // A home printer stays here either way: the older steps would open a print shop.
      const local0 = useSignupDraft.getState().draft.eligibility;
      const home = local0?.shopKind === "home_printer" || signup?.steps.eligibility?.shopKind === "home_printer";
      if (!signup?.steps.shop && !signup?.supplierId) {
        const enabled = phoneEnabled ?? await clerkOffersPhoneNumbers(clerk.publishableKey);
        if (enabled === null) {
          setEntryError(PHONE_CHECK_FAILED);
          return false;
        }
        if (!enabled && !home) {
          useGuidedSignup.setState({ mode: "legacy" });
          router.replace(applyRoute(useSignupDraft.getState().draft, { clerkSession: true }));
          return true;
        }
      }
      // The straight line (report 2EBCAAF0): pick up at the first step
      // GRIDGO has not saved. The phone keeps the name and mobile until the
      // shop step saves them; without them the account step asks again.
      const local = useSignupDraft.getState().draft;
      if (signup?.supplierId) {
        router.replace("/setup");
        return true;
      }
      router.replace(
        resumeRoute(signup, {
          home,
          haveContact: Boolean(local.contactName.trim() && local.phone.trim()),
        }),
      );
      return true;
    } finally {
      setEntering(false);
    }
  }, [clerk.publishableKey, getToken]);

  return { enter, entering, entryError };
}

/** Both application paths create the same Clerk identity, at different steps. */
export function handleSignupError(error: unknown, email: string): "login" | "password" | null {
  if (isExistingEmailError(error)) {
    useSignupDraft.getState().patch({ password: "" });
    useSignInNotice.setState({ existingEmail: email.trim() });
    router.replace("/(auth)/login");
    return "login";
  }
  const passwordError = clerkPasswordError(error);
  if (!passwordError) return null;
  useSignupDraft.setState({ passwordError });
  return "password";
}

/**
 * Creating the sign-in itself: email and password, then the emailed code when
 * Clerk asks for one. Lifted from the review step so guided sign-up makes the
 * account first and the older flow keeps working from its last step.
 */
export function useClerkSignUpFlow() {
  const { signUp } = useSignUp();
  const { isSignedIn } = useAuth();
  const { setActive } = useClerk();
  const [awaitingCode, setAwaitingCode] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function continueSignUp(allowEmailCode = true): Promise<"ready" | "email_code" | "blocked"> {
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
        // Already the active session.
      }
      return "ready";
    }
    if (next.kind === "complete") {
      const finalized = await signUp.finalize();
      if (finalized.error && !isAlreadySignedInError(finalized.error)) throw finalized.error;
      return "ready";
    }
    if (next.kind === "email_code") {
      if (!allowEmailCode) throw new Error("Your email is verified, but the account still needs attention.");
      const sent = await signUp.verifications.sendEmailCode();
      if (sent.error) throw sent.error;
      setAwaitingCode(true);
      return "email_code";
    }
    setError(next.kind === "blocked" ? next.message : "Your account could not be created yet. Check your details and try again.");
    return "blocked";
  }

  async function create(input: { email: string; password: string }): Promise<"ready" | "email_code" | "blocked"> {
    setError(null);
    useSignupDraft.setState({ passwordError: null });
    if (isSignedIn) return "ready";
    if (!signUp) {
      setError("GRIDGO could not start your sign-up. Try again in a moment.");
      return "blocked";
    }
    try {
      const result = await signUp.password({
        emailAddress: input.email.trim().toLowerCase(),
        password: input.password,
      });
      if (result.error) {
        if (isAlreadySignedInError(result.error)) return "ready";
        throw result.error;
      }
      return await continueSignUp();
    } catch (caught) {
      if (isAlreadySignedInError(caught)) return "ready";
      if (handleSignupError(caught, input.email)) return "blocked";
      setError(clerkErrorMessage(caught, "GRIDGO could not create your sign-in. Check your details and try again."));
      return "blocked";
    }
  }

  async function verify(code: string): Promise<"ready" | "blocked"> {
    setError(null);
    if (!signUp) return "blocked";
    try {
      const result = await signUp.verifications.verifyEmailCode({ code: code.replace(/\D/g, "") });
      if (result.error) throw result.error;
      const next = await continueSignUp(false);
      return next === "ready" ? "ready" : "blocked";
    } catch (caught) {
      setError(clerkErrorMessage(caught, "That code could not be verified."));
      return "blocked";
    }
  }

  async function resend() {
    setError(null);
    if (!signUp) return;
    try {
      const sent = await signUp.verifications.sendEmailCode();
      if (sent.error) throw sent.error;
    } catch (caught) {
      setError(clerkErrorMessage(caught, "GRIDGO could not send another code. Try again."));
    }
  }

  return { create, verify, resend, awaitingCode, error, setError };
}

/**
 * Every guided step reads GRIDGO's draft itself when it opens without one —
 * a cold start or a resumed app lands on a step before the missions map has
 * read anything, and the step's wording (consents, page prices) comes from
 * that read.
 */
export function useGuidedStepDraft() {
  const { getToken } = useAuth();
  const terms = useGuidedSignup((s) => s.terms);
  useEffect(() => {
    if (terms) return;
    let live = true;
    void (async () => {
      api.setTokenProvider(clerkTokenProvider(getToken));
      await awaitClerkSessionToken(getToken);
      if (live) await useGuidedSignup.getState().load();
    })();
    return () => {
      live = false;
    };
  }, [getToken, terms]);
  return terms;
}
