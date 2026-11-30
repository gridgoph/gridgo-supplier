import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "../..");
const source = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("public apply and Clerk sign-in routes", () => {
  it("keeps Clerk sign-in, recovery, and Google without a Clerk account creator", () => {
    const login = source("app/(auth)/login.tsx");

    expect(login).toContain("Welcome Back.");
    expect(login).toContain("Let’s sign in");
    expect(login).toContain("Recover Password");
    expect(login).toContain("GoogleSignInButton");
    expect(login).toContain("New shop? Sign up");
    expect(login).toContain('router.push("/(auth)/signup/start")');
    expect(login).not.toContain("Use local supplier demo");
    expect(login).not.toContain("GRIDGO on ");
    expect(login).not.toContain("DevDemoLogin");
    expect(login).not.toContain("DevConnectionLine");
    expect(login).not.toContain("Client accounts");
    expect(login).not.toMatch(/signUp\./);
    // A leftover Clerk session is not a login failure. Sign it out and retry
    // the typed password — never show Clerk's "already signed in" copy.
    expect(login).toContain("withSettledClerkSession");
    expect(login).toContain("isAlreadySignedInError");
    expect(login).toContain("releaseClerkSession");
    expect(login).toContain("leftoverActionForTypedEmail");
    expect(login).not.toContain('door === "unknown" && next.reason === "client_trust"');
  });

  it("does not ask to turn on alerts at the door", () => {
    const login = source("app/(auth)/login.tsx");
    expect(login).not.toContain("PushEnableCard");
  });

  /**
   * Report 628471C9 (S0): Sign up, Already have an account and Join a shop's
   * team, each with its Bisaya line. An invitation link still opens its own
   * route (`accept-invitation`); the door no longer names it.
   */
  it("offers public apply first, then sign-in and joining a team", () => {
    const welcome = source("app/(auth)/welcome.tsx");
    expect(welcome).toContain('label="Sign up"');
    expect(welcome).toContain('hint="Mag-sign up"');
    expect(welcome).toContain('router.push("/(auth)/signup/start")');
    expect(welcome).toContain("Already have an account");
    expect(welcome).toContain('hint="Naa na koy account"');
    expect(welcome).toContain("Join a shop's team");
    expect(welcome).toContain("Moapil sa team sa tindahan");
    expect(welcome).toContain("welcome.webp");
    expect(welcome).toContain("Take the job. Run production. Get paid.");
    expect(welcome).not.toContain("Have an invitation? Open it");
    expect(existsSync(join(ROOT, "app/(auth)/accept-invitation.tsx"))).toBe(true);
    expect(welcome).not.toContain("Operations reviews");
    expect(welcome).not.toContain("Client accounts");
    expect(welcome).not.toContain('label="Accept an invitation"');
  });

  it("restores the onboarding stepper instead of redirecting it", () => {
    const layout = source("app/(auth)/signup/_layout.tsx");
    const identity = source("app/(auth)/signup/index.tsx");
    expect(layout).toContain("Stack");
    expect(layout).not.toContain("accept-invitation");
    expect(identity).toContain("OnboardingStep");
    expect(identity).not.toContain("Redirect");

    for (const route of ["location", "services", "review"]) {
      const screen = source(`app/(auth)/signup/${route}.tsx`);
      expect(screen).toContain("OnboardingStep");
      expect(screen).not.toContain("Redirect");
    }
    expect(source("app/(auth)/signup/_layout.tsx")).not.toContain("documents");
    expect(source("lib/api.ts")).toContain("/auth/clerk/enroll/supplier");
    expect(source("lib/api.ts")).not.toContain('"/auth/signup"');
    expect(source("store/session.ts")).toContain("enrollSupplier");
    expect(source("store/session.ts")).not.toContain("signupSupplier");
    expect(source("app/(auth)/signup/review.tsx")).toContain("enrollSupplier");
    expect(source("app/(auth)/signup/review.tsx")).not.toContain("signupSupplier");
    expect(source("app/(auth)/signup/review.tsx")).toContain("signUp.password");
    expect(source("app/(auth)/signup/review.tsx")).toContain("sendEmailCode");
    expect(source("app/(auth)/signup/review.tsx")).not.toContain("prepareFirstFactor");
    expect(source("app/(auth)/signup/review.tsx")).not.toContain("Your papers");
    expect(source("app/(auth)/signup/review.tsx")).toContain("JobTicketCode");
    expect(source("app/(auth)/signup/review.tsx")).toContain('router.replace("/(tabs)/home")');
    expect(source("app/(auth)/signup/review.tsx")).not.toContain('label="Verification code"');
    expect(source("app/(auth)/signup/index.tsx")).toContain("Finish opening your shop");
    expect(source("app/(auth)/signup/index.tsx")).toContain("clerkSession");
    expect(source("app/(auth)/signup/review.tsx")).toContain("clerkSession");
    // Apply stays tappable while Clerk loads its SignUp resource. Gating the
    // send control on `fetchStatus === "fetching"` froze it on a live session.
    expect(source("app/(auth)/signup/review.tsx")).toContain("const sending = busy");
    expect(source("app/(auth)/signup/review.tsx")).not.toContain('fetchStatus === "fetching"');
  });

  it("uses the same job-ticket code on login, signup, and recovery", () => {
    expect(source("app/(auth)/login.tsx")).toContain("JobTicketCode");
    expect(source("app/(auth)/login.tsx")).toContain("continuationAfterSignIn");
    expect(source("app/(auth)/login.tsx")).toContain("supplierDoorForClerkSession");
    expect(source("app/(auth)/login.tsx")).toContain("emailUnavailableMessage");
    expect(source("app/(auth)/login.tsx")).toContain("gridgoUnreachableMessage");
    expect(source("app/(auth)/login.tsx")).toContain("prepareApplyDraft");
    expect(source("app/(auth)/login.tsx")).toContain('beginSessionWait("in")');
    expect(source("app/(auth)/login.tsx")).toContain("function adoptAndEnter");
    expect(source("lib/clerkSignIn.ts")).toContain("needs_second_factor");
    expect(source("lib/clerkSignIn.ts")).toContain("needs_client_trust");
    expect(source("app/(auth)/recover-password.tsx")).toContain("JobTicketCode");
    expect(source("components/JobTicketCode.tsx")).toContain("Send another code");
    // The boxes live in DigitBoxes; sign-in codes switch on one-time-code autofill there.
    expect(source("components/JobTicketCode.tsx")).toMatch(/<DigitBoxes\b[^>]*\boneTimeCode\b/);
    expect(source("components/DigitBoxes.tsx")).toContain('textContentType={oneTimeCode ? "oneTimeCode"');
    expect(source("components/DigitBoxes.tsx")).toContain('"sms-otp"');
    expect(source("components/DigitBoxes.tsx")).toContain('inputMode="numeric"');
    expect(source("components/JobTicketCode.tsx")).not.toContain("Verification code");
  });

  it("uses the Expo Router stack header for login and signup, not a drawn back control", () => {
    const root = source("app/_layout.tsx");
    expect(root).toContain('name="(auth)/login"');
    expect(root).toContain('title: "Sign in"');
    expect(root).not.toMatch(/name="\(auth\)\/login"[^>]*headerShown: false/);

    const signup = source("app/(auth)/signup/_layout.tsx");
    expect(signup).toContain("HeaderBackButton");
    expect(signup).toContain('displayMode="minimal"');
    expect(signup).not.toContain("headerShown: false");

    const step = source("components/OnboardingStep.tsx");
    expect(step).not.toContain("ChevronLeft");
    expect(step).not.toContain("onBack");
  });

  it("accepts only a server ticket and never requests supplier metadata", () => {
    const invitation = source("app/(auth)/accept-invitation.tsx");

    expect(invitation).toContain('strategy: "ticket"');
    expect(invitation).toContain("ticket,");
    expect(invitation).toContain("No email yet? Ask Operations");
    expect(invitation).not.toContain("gridgoRole");
    expect(invitation).not.toContain("unsafeMetadata");
    expect(invitation).not.toContain("signupSupplier");
  });

  it("launches a signed-in shop on Home, including a pending one", () => {
    const index = source("app/index.tsx");
    const layout = source("app/_layout.tsx");
    const launch = source("lib/launch.ts");
    const home = source("app/(tabs)/home.tsx");

    expect(index).toContain("launchHref");
    expect(index).not.toContain("/accreditation");
    expect(index).not.toMatch(/if \(!href\) return null/);
    expect(launch).toContain('"/(tabs)/home"');
    expect(launch).not.toContain("/accreditation");
    expect(launch).not.toMatch(/if \(identity\.kind === "loading"\) return null/);
    expect(layout).toContain("authDoorOpen");
    expect(layout).toMatch(/guard=\{floorOpen\}>[\s\S]*?name="\(tabs\)"/);
    expect(home).toContain("Operations is reviewing your shop");
    expect(home).toContain("The floor stays empty until they approve.");
    expect(home).not.toContain("nothing needs you");
  });

  it("uses Clerk's SecureStore cache at the root and fails closed on access", () => {
    const layout = source("app/_layout.tsx");
    const bridge = source("components/ClerkSessionBridge.tsx");
    const access = source("app/access.tsx");

    expect(layout).toContain('from "@clerk/expo/token-cache"');
    expect(layout).toContain("tokenCache={tokenCache}");
    expect(bridge).toContain("clerkAccessFor(user?.publicMetadata)");
    expect(bridge).toContain("api.me(");
    // A live Clerk session with no `useUser()` yet is not signed-out.
    expect(bridge).toContain("if (!isSignedIn)");
    expect(bridge).not.toContain("if (!isSignedIn || !user)");
    // Clerk restoration must not blank the door. Setting loading before
    // isLoaded unmounts welcome and paints the dark canvas with nothing on it.
    const restoring = bridge.slice(
      bridge.indexOf("if (!isLoaded)"),
      bridge.indexOf("if (!isSignedIn"),
    );
    expect(restoring).not.toContain('setClerkIdentity({ kind: "loading" })');
    expect(access).toContain("This account belongs to a different GRIDGO app");
    expect(access).not.toContain("This shop is still closed");
  });
});
