import "../global.css";
import { useSetupShop } from "@/hooks/useSetupShop";

import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
  type Theme,
} from "expo-router/react-navigation";
import { ClerkProvider } from "@clerk/expo";
import { tokenCache } from "@clerk/expo/token-cache";
import Constants from "expo-constants";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Platform, View } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";
import {
  SafeAreaProvider,
  initialWindowMetrics,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { BrandIntro } from "@/components/BrandIntro";
import { HeaderActions } from "@/components/HeaderActions";
import { PreviewBrand } from "@/components/PreviewWordmark";
import { RequiredUpdate } from "@/components/RequiredUpdate";
import { requiresUpdate } from "@/lib/appIdentity";
import { SessionShell } from "@/components/SessionShell";
import { PushedWorkerBar } from "@/components/team/WorkerBar";
import { ToastHost } from "@/components/ToastHost";
import { TourOverlay } from "@/components/TourOverlay";
import { ClerkSessionBridge } from "@/components/ClerkSessionBridge";

import { colors, type ThemeName } from "@/constants/theme";
import { useAlertStream } from "@/hooks/useAlertStream";
import { useAppUpdateCheck } from "@/hooks/useAppUpdateCheck";
import { usePlayUpdateCheck } from "@/hooks/usePlayUpdateCheck";
import { useSupportChatUnread } from "@/hooks/useSupportChatUnread";
import { useAppFonts } from "@/hooks/useAppFonts";
import { useExpressAlertScreen } from "@/hooks/useExpressAlertScreen";
import { useIncomingCallScreen } from "@/hooks/useIncomingCallScreen";
import { useLegalGate } from "@/hooks/useLegalGate";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { usePushPromptCheck } from "@/hooks/usePushPromptCheck";
import { useHydrateTheme, useThemeColors, useThemeName } from "@/hooks/useTheme";
import { authDoorOpen, rootStackKey } from "@/lib/launch";
import { sheetScreenOptions, stackScreenOptions } from "@/lib/navigationOptions";
import { resolveClerkPublishableKey } from "@/lib/clerk";
import { bounceToIsolatedDevWebHost, GRIDGO_DEV_WEB_HOST } from "@/lib/devWebHost";
import { launchedFromNotification } from "@/lib/expoNotifications";
import { shopAccountKey } from "@/lib/shopContext";
import { useAppUpdate } from "@/store/appUpdate";
import { legalGateFor, useLegalConsent } from "@/store/legalConsent";
import { usePushPrompt } from "@/store/pushPrompt";
import { canRunShop, designPreview, paperAccess, previewFloor, productPreviewOwner, shopCodeAccess, isMatchable, isShopOwner, isSignedIn, isVerifiedShop, useSession, verifyLater } from "@/store/session";
import "@/store/shopWorker";
import { useWorkerAutoLock } from "@/hooks/useWorkerAutoLock";

SplashScreen.preventAutoHideAsync();

const publishableKey = resolveClerkPublishableKey(
  Constants.expoConfig?.extra?.clerkPublishableKey,
  __DEV__,
);

function renderHeaderActions() {
  return <HeaderActions />;
}

/** React Navigation reads plain colours, so it gets them from the token file. */
function navigationTheme(scheme: ThemeName): Theme {
  const base = scheme === "dark" ? DarkTheme : DefaultTheme;
  const token = colors[scheme];

  return {
    ...base,
    dark: scheme === "dark",
    colors: {
      ...base.colors,
      background: token.canvas,
      card: token.surface,
      text: token.textPrimary,
      border: token.outline,
      primary: token.accent,
      notification: token.error,
    },
  };
}

export default function RootLayout() {
  useHydrateTheme();
  const scheme = useThemeName();
  const token = useThemeColors();
  const fontsReady = useAppFonts();

  // Keeps the window behind the navigator on canvas, so theme changes and
  // screen transitions never flash the wrong background.
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(token.canvas);
  }, [token.canvas]);

  // Hold the native splash until Satoshi is registered, as the client does. Nothing
  // under it, the opening included, is laid out before then: Android measures a Text
  // once, in whatever face its family resolves to at that moment, and keeps the
  // measurement (dev-supplier-signin-20261218). A release build embeds the fonts, so
  // this is its first frame; Expo Go still fetches them. A launch from a notification
  // has no opening, and the splash rather than an empty canvas covers the wait.
  const laidOut = fontsReady || Platform.OS === "web";
  useEffect(() => {
    if (!laidOut) return;
    void SplashScreen.hideAsync();
  }, [laidOut]);

  // The opening plays once per launch, over everything. This layout mounts
  // once, so the flag is the whole gate — no route, no back-stack entry, and
  // nothing about where the launch lands is decided here.
  // Not over a tapped notification: an Express offer's clock is already
  // running, and the opening would cover it for about four seconds.
  const [introPlaying, setIntroPlaying] = useState(() => !launchedFromNotification());
  const preview = useSession(designPreview);
  const mustUpdate = requiresUpdate(preview);
  usePlayUpdateCheck(!mustUpdate && !introPlaying && fontsReady);

  if (bounceToIsolatedDevWebHost(GRIDGO_DEV_WEB_HOST)) {
    return null;
  }

  return (
    // Without the metrics the platform already knows at launch, the provider
    // renders nothing until native reports its insets — one empty frame between
    // the splash screen going and the first screen arriving.
    // Gesture Handler needs its own root above everything that uses a gesture,
    // and on Android nothing it draws responds to touch without one. The alert
    // list's swipe-to-clear is the first gesture in this app that is ours
    // rather than the navigator's.
    <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
      <ClerkSessionBridge>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <PreviewBrand value={preview !== null}>
            {/*
              One keyboard, one behaviour. Without this provider the two
              platforms disagree about what a keyboard even is — Android
              resizes the window and iOS does not — and every screen has to
              hold a `Platform.OS` split it can only get right on one of them.
              With it, Android stops resizing and both platforms report the
              same frame-by-frame keyboard geometry, which is what
              `components/FormScrollView` and the two shells are built on.

              `preserveEdgeToEdge` matters here: this app is edge-to-edge on
              Android (Android 15 enforces it), the tab bar's geometry is
              measured against that, and the module must not quietly take it
              away.
            */}
          <KeyboardProvider statusBarTranslucent navigationBarTranslucent preserveEdgeToEdge>
            <SafeAreaProvider initialMetrics={initialWindowMetrics}>
              <ThemeProvider value={navigationTheme(scheme)}>
                {/*
                  No screen is laid out until Satoshi is registered (see the splash, above). A
                  welcome mounted while Expo Go was still fetching the fonts was measured in the
                  fallback face and drawn in the wider Satoshi: "GRIDG", "Sign", "Join a shop's",
                  the same after Back. A browser reflows when a font arrives, so web never waits.
                */}
                {mustUpdate ? (
                  laidOut ? <RequiredUpdate /> : null
                ) : (
                  <>
                    {laidOut ? <RootStack introDone={!introPlaying} /> : null}
                    {/*
                      The first-run tour, over the whole stack so its dim covers
                      the headers and the tab bar too. Under the toasts, which may
                      still arrive mid-tour. It waits behind both prompts itself.
                    */}
                    <TourOverlay ready={!introPlaying && fontsReady} />
                    {/*
                      Above the navigator so an alert can arrive on any screen,
                      and at the top of it so it can never sit on the action a
                      screen wants pressed — see `components/ToastHost`.
                    */}
                    <ToastHost />
                  </>
                )}
                <StatusBar style={mustUpdate || scheme === "light" ? "dark" : "light"} />
                {introPlaying && laidOut ? <BrandIntro onDone={() => setIntroPlaying(false)} /> : null}
              </ThemeProvider>
            </SafeAreaProvider>
          </KeyboardProvider>
          </PreviewBrand>
        </GestureHandlerRootView>
      </ClerkSessionBridge>
    </ClerkProvider>
  );
}

/**
 * Session-driven root stack.
 *
 * `Stack.Protected` is the SDK 54 idiomatic guard: when a group's guard flips
 * to false (logout, rejected role, 401), those screens are removed from history
 * — not merely covered — so Android back cannot re-enter them.
 *
 * A shop can sign itself up and be signed in before Operations approves it.
 * The tab shell still mounts so Home can tell the truth about the wait.
 * Accreditation is a screen they open from Home or Settings, not a second
 * app the guard traps them in. Job, payout and catalogue stay matchable —
 * those routes have nothing a waiting shop can do. Settings stays reachable
 * from both so a waiting shop is not locked out of its own theme and sign-out.
 *
 * Terms waiting to be agreed (`GET /me/legal/pending` says `blocking`) close
 * every ordinary screen, pending or approved, behind `legal/review`. Reading
 * the documents, asking about the shop's own data, deleting the account and
 * signing out stay open: none of them may wait behind a checkbox.
 */
function RootStack({ introDone }: { introDone: boolean }) {
  const { top } = useSafeAreaInsets();
  const user = useSession((s) => s.user);
  const identity = useSession((s) => s.identity);
  const sessionWait = useSession((s) => s.sessionWait);
  const scheme = useThemeName();
  // A shared shop phone between turns is signed in at Clerk but open to no
  // one: only "Who's working?" is mounted (`store/shopWorker.ts`).
  const deviceLocked = identity.kind === "device_locked";
  const signedIn = isSignedIn(user) && !deviceLocked;
  const matchable = signedIn && isMatchable(user);
  // GRIDGO has checked the shop's papers, or the shop is taking jobs before
  // it has (gridgo-api docs/SUPPLIER_VERIFICATION_API.md).
  const verified = signedIn && isVerifiedShop(user);
  const verifyingLater = signedIn && verifyLater(user);
  const accessBlocked = identity.kind === "mismatch" || identity.kind === "error";
  // Unassigned Clerk stays on apply so Send can enroll. Loading stays on the
  // door too — dropping it unmounted welcome and left a black canvas.
  const signedOut = authDoorOpen(identity, user);
  // Whether GRIDGO has terms waiting for this shop, on every sign-in and every
  // return to the app. Launch and the guards below read the answer.
  useLegalGate();
  const legal = useLegalConsent((s) => legalGateFor(s, shopAccountKey(user)));
  const legalBlocked = signedIn && legal === "blocked";
  // The ordinary signed-in app: open unless terms are waiting.
  const floorOpen = signedIn && !legalBlocked;
  // A shop's Staff member works orders and nothing else (gridgo-api
  // docs/SHOP_TEAM_API.md). Every Owner-only screen sits behind `owner`, so a
  // typed address reaches nothing GRIDGO would refuse them anyway.
  const owner = signedIn && isShopOwner(user);
  const hasFloorPreview = useSession(previewFloor) !== null;
  const hasPaper = useSession(paperAccess) !== null;
  const hasShopSetup = useSetupShop() !== null;
  const canPreviewProducts = useSession(productPreviewOwner) !== null;
  const hasShopCode = useSession(shopCodeAccess) !== null;
  // Owners and Managers run the team, the hours and the products; a Manager
  // never reaches Money (gridgo-api docs/SHOP_TEAM_API.md, report F315793B).
  const runsShop = signedIn && canRunShop(user);
  // Joined a team; the Owner has not answered yet.
  const teamPending = identity.kind === "team_pending";

  // Live alerts for as long as there is a session to receive them.
  // Not on a shared shop phone: GRIDGO refuses personal alert routes there.
  useAlertStream(signedIn && !user?.worker);
  // A shared shop phone hands itself back to the picker after a while away.
  useWorkerAutoLock();
  // Operations chat is the Owner's; GRIDGO refuses it to Staff.
  useSupportChatUnread(owner);
  // The third delivery leg: the same alerts, on the phone, with GRIDGO closed.
  // Mounted here so registration, token rotation and a tapped alert are wired
  // once. It never raises the permission dialog — only a tap on
  // `PushEnableCard` or on the explainer below does that.
  usePushNotifications();
  // A rider's call opens the call screen over whatever is on screen.
  useIncomingCallScreen(matchable && !legalBlocked && owner);
  // A new Express offer opens its alert over whatever is on screen (gridgo-supplier#304).
  useExpressAlertScreen(matchable && !legalBlocked);
  // Both sheets wait for the opening and for the session to settle, because
  // the stack below is re-keyed when a restored session arrives and would take
  // a sheet pushed earlier with it. And one sheet at a time: the notifications
  // explainer waits for an update sheet, and an update found while the
  // explainer is up waits for it to close.
  // A signed-in shop also waits for its terms: the explainer opens over Home,
  // and the agreement screen may be about to take Home's place.
  const settled =
    introDone && identity.kind !== "loading" && !sessionWait && (!signedIn || legal !== "unknown");
  const updateWaiting = useAppUpdate((s) => s.sheetOpen || s.completed !== null || s.offer !== null);
  const pushPromptOpen = usePushPrompt((s) => s.sheetOpen);
  // A newer APK, or the first launch of one.
  useAppUpdateCheck(settled && !pushPromptOpen);
  // What phone notifications are for, before Android asks — see
  // `lib/pushPrompt.ts` for when.
  usePushPromptCheck(settled && !updateWaiting && !legalBlocked);

  return (
    <SessionShell>
    <View style={{ flex: 1 }}>
    <Stack key={rootStackKey(user)} screenOptions={stackScreenOptions(scheme, top)}>
      {/* Launch redirect stays public so cold start always has an anchor. */}
      <Stack.Screen name="index" options={{ headerShown: false }} />
      {/* Clerk's default browser-SSO return must stay reachable before activation. */}
      <Stack.Screen name="sso-callback" options={{ headerShown: false }} />
      <Stack.Screen name="onboarding" options={{ headerShown: false }} />
      {/*
        The update sheet is public: a shop that never signs in still has to
        hear there is a new version. See `hooks/useAppUpdateCheck`.
      */}
      <Stack.Screen name="app-update" options={sheetScreenOptions(scheme)} />
      {/*
        The list picker sheet. Public, because the onboarding line asks for
        opening and closing times before the shop exists (report 2EBCAAF0);
        it only ever draws the question a screen has just asked.
      */}
      <Stack.Screen name="pick" options={sheetScreenOptions(scheme)} />
      {/*
        One legal document, by its version. Public: apply links to it before
        there is an account, and the agreement screen opens it while the rest
        of the app is closed.
      */}
      <Stack.Screen
        name="legal/[versionId]"
        options={{ title: "Legal", headerBackButtonDisplayMode: "minimal" }}
      />

      {/*
        Joining a shop's team. Public, because the person joining may have no
        GRIDGO account yet, a different app's account, or have just been
        removed from another shop — the screen reads which and says so.
      */}
      <Stack.Screen name="join-team" options={{ title: "Join a team", headerShown: false }} />
      <Stack.Screen name="join-profile" options={{ title: "Your profile", headerShown: false }} />
      <Stack.Screen
        name="scan-team"
        options={{ title: "Scan", headerShown: false, presentation: "fullScreenModal" }}
      />

      {/* The shared shop phone between turns. No back: the picker is the floor. */}
      <Stack.Protected guard={deviceLocked}>
        <Stack.Screen
          name="who-is-working"
          options={{ headerShown: false, title: "Who's working?", gestureEnabled: false }}
        />
      </Stack.Protected>

      <Stack.Protected guard={teamPending}>
        <Stack.Screen name="team-waiting" options={{ headerShown: false, title: "Waiting" }} />
      </Stack.Protected>

      <Stack.Protected guard={signedOut}>
        <Stack.Screen name="(auth)/welcome" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)/login" options={{ title: "Sign in" }} />
        <Stack.Screen name="(auth)/accept-invitation" options={{ title: "Invitation" }} />
        <Stack.Screen name="(auth)/recover-password" options={{ title: "Recover password" }} />
        <Stack.Screen name="(auth)/signup" options={{ headerShown: false, title: "Sign up" }} />
        <Stack.Screen name="(auth)/join-account" options={{ title: "Your login" }} />
        {/* A teammate who joined with their mobile signs back in with a texted code. */}
        <Stack.Screen name="(auth)/phone-sign-in" options={{ title: "Sign in with mobile" }} />
        {/* Facebook shared no email: add an email or mobile and its code. */}
        <Stack.Screen name="(auth)/facebook-details" options={{ title: "Continue with Facebook" }} />
      </Stack.Protected>

      <Stack.Protected guard={accessBlocked}>
        <Stack.Screen name="access" options={{ headerShown: false, title: "Supplier access" }} />
      </Stack.Protected>

      {/*
        Terms waiting to be agreed. While they are, this is the only signed-in
        screen besides the documents, the shop's data and sign-out, and it has
        no back: the guards below have closed what it would go back to.
      */}
      <Stack.Protected guard={legalBlocked}>
        <Stack.Screen
          name="legal/review"
          options={{ headerShown: false, title: "Terms", gestureEnabled: false }}
        />
      </Stack.Protected>

      {/*
        Open to every signed-in shop, including one with terms still to agree
        to: reading the documents, asking about its own data and deleting the
        account must never wait behind a checkbox.
      */}
      <Stack.Protected guard={owner}>
        <Stack.Screen
          name="legal/index"
          options={{ title: "Legal & Privacy", headerBackButtonDisplayMode: "minimal" }}
        />
        <Stack.Screen
          name="privacy/index"
          options={{ title: "Your data", headerBackButtonDisplayMode: "minimal" }}
        />
        <Stack.Screen
          name="privacy/request"
          options={{ title: "Your data", headerBackButtonDisplayMode: "minimal" }}
        />
        {/*
          Reached from Your data and from Danger zone on Your shop details. It
          asks for the password (or an emailed code) before anything is sent.
        */}
        <Stack.Screen
          name="delete-account"
          options={{
            title: "Delete account",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
      </Stack.Protected>

      <Stack.Protected guard={floorOpen && !verified}>
        <Stack.Screen
          name="accreditation"
          options={{
            title: "Accreditation",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
      </Stack.Protected>

      <Stack.Protected guard={floorOpen}>
        {/*
          The floor mounts for every signed-in shop. A pending account still
          needs a Home that says Operations is reviewing it — gating tabs on
          matchable left that shop on a route the navigator had not mounted.
        */}
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: "GRIDGO" }} />
        {/*
          My shop opens from the Team tab's shop icon. Pushing it on the root
          stack gives it the app's standard single-row header, native Android
          hardware back and iOS swipe-back back to Team (issue #365).
        */}
        <Stack.Screen
          name="account"
          options={{
            title: "My shop",
            headerBackButtonDisplayMode: "minimal",
            headerRight: renderHeaderActions,
          }}
        />
        <Stack.Screen
          name="settings"
          options={{
            title: "Settings",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        {/*
          Alerts open from the bell in every masthead rather than from a tab.
          Signed-in rather than matchable on purpose: the shop waiting on
          accreditation is the one with the most reason to read its inbox,
          because the message it is waiting for arrives in it.
        */}
        <Stack.Screen
          name="alerts"
          options={{
            title: "Alerts",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        {/*
          Every release's notes. Signed-in, like the Account row it opens from;
          the update sheet itself stays public.
        */}
        <Stack.Screen
          name="whats-new"
          options={{
            title: "What's new",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        {/*
          Sheets the app asks for and waits on. Both are routes so the platform
          owns the presentation — see `sheetScreenOptions`. They sit with the
          signed-in guard rather than the matchable one because a waiting shop
          confirms moving its pin the same way an accredited one does.
        */}
        <Stack.Screen name="confirm" options={sheetScreenOptions(scheme)} />
        <Stack.Screen name="pick-date" options={sheetScreenOptions(scheme)} />
        {/*
          The notifications explainer opens by itself over Home — see
          `hooks/usePushPromptCheck`. Signed-in, because what it promises is a
          shop's own jobs.
        */}
        <Stack.Screen name="push-prompt" options={sheetScreenOptions(scheme)} />
        {/*
          The shop status sheet (gridgo-supplier#267). Signed-in rather than
          Owner-only: Staff read it too, with every control held still.
        */}
        <Stack.Screen name="shop-status" options={sheetScreenOptions(scheme)} />
        {/*
          The team is a tab (report 628471C9); one person's card is pushed,
          because removing them asks a confirmation sheet of its own.
        */}
        <Stack.Screen
          name="team-person"
          options={{ title: "Team member", headerBackButtonDisplayMode: "minimal" }}
        />
      </Stack.Protected>

      {/*
        Adding people, their PINs, and the shop's hours and products: an Owner
        or a Manager. Money and the Owner's settings stay below, Owner only.
      */}
      <Stack.Protected guard={floorOpen && runsShop}>
        {/*
          The onboarding line after the shop opens (report 2EBCAAF0): step 7,
          the payout QR and the finish, then "You're live". The Owner finishes;
          GRIDGO refuses the finish to anyone else.
        */}
        <Stack.Screen
          name="setup"
          options={{ title: "How you get paid", headerBackButtonDisplayMode: "minimal" }}
        />
        <Stack.Screen name="setup-ready" options={{ headerShown: false, title: "You're live", gestureEnabled: false }} />
        <Stack.Screen name="setup-next" options={sheetScreenOptions(scheme)} />
        <Stack.Screen
          name="team-invite"
          options={{ title: "Add to your team", headerBackButtonDisplayMode: "minimal" }}
        />
        <Stack.Screen
          name="team-pin"
          options={{ title: "Add staff with a PIN", headerBackButtonDisplayMode: "minimal" }}
        />
        {/*
          Hours sit behind the floor guard like the pin: a waiting shop sets
          when it opens before its first job is timed on it.
        */}
        <Stack.Screen
          name="shop-hours"
          options={{
            title: "Shop hours",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        {/*
          A closure used to be presented as a modal, which is why it drew its
          own "Cancel" in the header — a modal is dismissed, not navigated back
          from. The captain wants the chevron every other screen in this app
          has, and nothing here needed the modal: both entry points push it, it
          has no dismiss guard, and its date picker is its own sheet route
          either way. So it is an ordinary pushed screen and takes the stack's
          own back control, rather than a modal wearing a chevron it should not
          have.
        */}
        <Stack.Screen
          name="shop-closure"
          options={{
            title: "Closure dates",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        {/*
          The shop's products board, pushed from My shop or Home so back returns
          wherever the shop opened it from with the standard stack header.
        */}
        <Stack.Screen
          name="catalogues"
          options={{
            title: "Products",
            headerBackButtonDisplayMode: "minimal",
            headerRight: renderHeaderActions,
          }}
        />
        {/*
          Everything that opens on top of the products board — adding a listing,
          and the editor with its samples and preview. It sits under the
          signed-in guard rather than the matchable one because approval
          requires a finished listing, so trapping a waiting shop out of the
          screens where it builds one would hold it behind the thing it is
          waiting for. The stack draws its own headers.
        */}
        <Stack.Screen name="shop" options={{ headerShown: false, title: "Listings" }} />
        {/* One product's quick actions from My shop: show or hide, edit, remove. */}
        <Stack.Screen name="product-actions" options={sheetScreenOptions(scheme)} />
      </Stack.Protected>

      <Stack.Protected guard={matchable && !legalBlocked}>
        {/*
          The new Express job alert (gridgo-supplier#304): full screen, no
          header, because it carries its own — the person, the shop and the
          clock. It is a screen rather than a sheet: Accept and Decline are
          commitments. The back key leaves it; the job stays on To do.
        */}
        <Stack.Screen
          name="express-offer"
          options={{ title: "New Express order", headerShown: false, presentation: "fullScreenModal", animation: "fade" }}
        />
        {/* "+ Add extra" over the new-job alert: a bottom panel, so the clock stays in view. */}
        <Stack.Screen name="express-extra" options={sheetScreenOptions(scheme)} />
        {/*
          Knock (api#583): a client asked this closed shop to take one Express
          job. Owner and staff alike may answer and see the price (CEO Q1 B).
          A grouped notice opens the list of waiting knocks.
        */}
        <Stack.Screen
          name="knock/[id]"
          options={{ title: "Knock", headerBackButtonDisplayMode: "minimal", headerRight: renderHeaderActions }}
        />
        <Stack.Screen name="knocks" options={{ title: "Knocks", headerBackButtonDisplayMode: "minimal" }} />
        {/*
          Pushed screens sit above the tab shell and must share the same guard —
          a tabs-only guard would leave job/payout/design-system reachable after
          sign-out. On iOS the native stack labels the back control with the
          previous screen's title; with no title the route group falls through
          as "(tabs)". These screens are reachable from more than one tab, so no
          single origin label is honest — use a bare chevron. The native back
          control keeps its accessible name for VoiceOver.
        */}
        {/* The job stack draws its own headers for the workspace and its flows. */}
        <Stack.Screen name="job/[id]" options={{ headerShown: false }} />
        {/*
          Clients waiting near a closed shop (api#583, piece A2). Open to both
          Owner and Staff; only the Owner can open the shop.
        */}
        <Stack.Screen
          name="clients-waiting"
          options={{
            title: "Clients waiting",
            headerBackButtonDisplayMode: "minimal",
            headerRight: renderHeaderActions,
          }}
        />
      </Stack.Protected>

      {/*
        "Send agreed price" over the Express chat (report 14BC3220): a bottom
        panel, so the five minutes stay in view. Owner only — Staff and
        Managers never see the shop's money, so a price is not theirs to set.
      */}
      <Stack.Protected guard={matchable && !legalBlocked && owner}>
        <Stack.Screen name="new-order/[id]" options={{ title: "New orders", headerBackButtonDisplayMode: "minimal" }} />
        <Stack.Screen name="print-requests" options={{ title: "Print requests", headerBackButtonDisplayMode: "minimal" }} />
        <Stack.Screen name="print-request/[id]" options={{ title: "Print request", headerBackButtonDisplayMode: "minimal" }} />
        <Stack.Screen name="express-price" options={sheetScreenOptions(scheme)} />
      </Stack.Protected>

      <Stack.Protected guard={floorOpen && hasFloorPreview}>
        <Stack.Screen name="team-chat" options={{ title: "Team chat", headerBackButtonDisplayMode: "minimal" }} />
      </Stack.Protected>

      <Stack.Protected guard={floorOpen && hasPaper}>
        <Stack.Screen name="paper-prices/index" options={{ headerShown: false }} />
        <Stack.Protected guard={runsShop}>
          <Stack.Screen name="paper-prices/[service]" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack.Protected>

      {/*
        The Owner's floor: the shop's money, prices, hours, profile, support
        chat and team. Staff never reach these, by tap or by address.
      */}
      <Stack.Protected guard={floorOpen && owner && hasShopSetup}>
        <Stack.Screen name="shop-setup" options={sheetScreenOptions(scheme)} />
        <Stack.Screen name="shop-photos" options={{ title: "Shop photos", headerBackButtonDisplayMode: "minimal" }} />
      </Stack.Protected>

      {/* Preview owners may declare their first service before matching opens. */}
      <Stack.Protected guard={floorOpen && owner && (matchable || canPreviewProducts)}>
        <Stack.Screen name="services" options={{ headerShown: false }} />
      </Stack.Protected>

      <Stack.Protected guard={floorOpen && owner && canPreviewProducts}>
        <Stack.Screen name="preview-products" options={{ title: "Products", headerShown: false }} />
      </Stack.Protected>

      <Stack.Protected guard={floorOpen && owner && verified && hasShopCode}>
        <Stack.Screen name="shop-qr" options={{ headerShown: false }} />
        <Stack.Screen name="shop-sign" options={{ headerShown: false }} />
      </Stack.Protected>

      <Stack.Protected guard={floorOpen && owner}>
        <Stack.Screen
          name="chat/index"
          options={{
            title: "Chat",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        <Stack.Screen
          name="chat/[thread]"
          options={{
            title: "Chat",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        {/*
          A problem report is posted into the shop's Operations chat, so it sits
          beside chat: a shop waiting on accreditation can be stuck too.
        */}
        <Stack.Screen
          name="report"
          options={{
            title: "Report a problem",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        {/*
          Becoming a Google Play tester, from the Home card or the
          `play_optin` push (`lib/playOptIn.ts`). The Owner's, like Home.
        */}
        <Stack.Screen
          name="play-optin"
          options={{
            title: "Become a tester",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        {/*
          The shop's pin is reachable from both signed-in states on purpose: a
          shop waiting on accreditation is exactly the shop most likely to have
          put its pin on the wrong corner, and making it wait for approval to
          fix that would price its first jobs wrong.
        */}
        <Stack.Screen
          name="shop-location"
          options={{
            title: "Where you print",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        {/*
          The shop's own name and number sit behind the same guard, and for a
          sharper version of the same reason: Operations rings that number to
          progress the application, so a waiting shop is the one that most needs
          to fix a typo in it.
        */}
        <Stack.Screen
          name="shop-details"
          options={{
            title: "Your shop details",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        {/*
          Where the shop gets paid sits behind the same guard: a shop still
          waiting on accreditation has a counter plate already, and setting it
          up now means the first payout is not held on a missing picture.
        */}
        <Stack.Screen
          name="payout-account"
          options={{
            title: "Where you get paid",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        {/*
          The sign-in address, behind the same guard as the details it is
          reached from. A shop that mistyped its email while applying cannot
          sign in anywhere else to fix it, so the screen has to be open to a
          shop Operations has not approved yet.
        */}
        <Stack.Screen
          name="change-email"
          options={{
            title: "Change email",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        {/*
          The sign-in password, behind the same guard as the details it is
          reached from. A shop that needs to lock another session out cannot
          wait on accreditation to do it.
        */}
        <Stack.Screen
          name="change-password"
          options={{
            title: "Password",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
      </Stack.Protected>

      {/*
        Home printers (gridgo-api#412): Starter / Verified and the private pin.
        The owner's: GRIDGO refuses /me/home-printer to Staff.
      */}
      <Stack.Protected guard={floorOpen && owner}>
        <Stack.Screen
          name="home-printer"
          options={{ title: "Get verified", headerBackButtonDisplayMode: "minimal" }}
        />
        <Stack.Screen
          name="home-pin"
          options={{ title: "Your home pin", headerBackButtonDisplayMode: "minimal" }}
        />
      </Stack.Protected>

      <Stack.Protected guard={floorOpen && owner && verifyingLater}>
        {/*
          Getting verified while already taking jobs (gridgo-api
          docs/SUPPLIER_VERIFICATION_API.md). The Owner's: the papers are the
          owner's, and GRIDGO refuses the read to Staff.
        */}
        <Stack.Screen
          name="verify"
          options={{
            title: "Get verified",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
      </Stack.Protected>

      <Stack.Protected guard={matchable && !legalBlocked && owner}>
        {/*
          A call with the rider takes the whole screen, over whatever was open,
          and owns its way out: the red button. Swiping it away would leave a
          microphone open behind the shop's back.
        */}
        <Stack.Screen
          name="call"
          options={{
            title: "Call",
            headerShown: false,
            presentation: "fullScreenModal",
            animation: "fade",
            gestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="payout"
          options={{
            title: "Earnings",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        {/* Pay GRIDGO: the QR Ph, amount and reference for what the shop owes. */}
        <Stack.Screen name="pay-gridgo" options={sheetScreenOptions(scheme)} />
        {/* Weekly settlement (report 8CBA54AF): the receipt, the past weeks, and a job alert's "Open for a while?". */}
        <Stack.Screen
          name="pay-receipt"
          options={{ title: "Add the receipt", headerBackButtonDisplayMode: "minimal" }}
        />
        <Stack.Screen
          name="money-history"
          options={{ title: "Past weeks and payouts", headerBackButtonDisplayMode: "minimal" }}
        />
        <Stack.Screen name="open-for-a-while" options={sheetScreenOptions(scheme)} />
        <Stack.Screen
          name="late-production"
          options={{
            title: "Your shop's record",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        <Stack.Screen
          name="performance"
          options={{
            title: "Performance",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        <Stack.Screen
          name="capacity"
          options={{
            title: "Capacity",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        <Stack.Screen
          name="reviews"
          options={{
            title: "Reviews",
            headerBackButtonDisplayMode: "minimal",
          }}
        />
        <Stack.Protected guard={__DEV__}>
          <Stack.Screen
            name="design-system"
            options={{
              title: "Design system",
              headerBackButtonDisplayMode: "minimal",
            }}
          />
        </Stack.Protected>
      </Stack.Protected>
    </Stack>
    {/* Over a pushed screen (a job, the team), who the shop phone is acting as. */}
    <PushedWorkerBar />
    </View>
    </SessionShell>
  );
}
