import { Linking, Platform } from "react-native";
import { create } from "zustand";

import { withDeadline } from "@/lib/withDeadline";
import {
  getNotificationsNative as notifications,
  getPushTokenManagerNative,
  pushSupported,
} from "@/lib/expoNotifications";
import * as api from "@/lib/api";
import { KNOCK_CATEGORY, KNOCK_NOT_TODAY_ACTION, KNOCK_SEE_ACTION } from "@/lib/knock";
import { getFirebaseMessaging } from "@/lib/firebaseMessaging";
import { humanizeApiError } from "@/lib/apiErrors";
import { personalPushPaused } from "@/lib/sharedDevice";
import {
  CLIENTS_WAITING_CATEGORY,
  CLIENTS_WAITING_NOT_TODAY_ACTION,
  CLIENTS_WAITING_OPEN_ACTION,
} from "@/lib/clientsWaiting";
import {
  channelAudibility,
  devicePlatform,
  PRODUCTION_NUDGE_SOUND,
  PUSH_CHANNEL,
  PUSH_CHANNEL_ID,
  PUSH_PRODUCTION_NUDGE_CHANNEL_ID,
  PUSH_EXPRESS_CHANNEL_ID,
  EXPRESS_VIBRATION,
  EXPRESS_OFFER_CATEGORY,
  EXPRESS_ACCEPT_ACTION,
  EXPRESS_SEE_ACTION,
  pushTokenProvider,
  readPushPermission,
  type ChannelAudibility,
  type DevicePlatform,
  type PushPermission,
  type PushTokenProvider,
} from "@/lib/push";

/**
 * The one place `expo-notifications` is spoken to.
 *
 * Every rule this store applies lives in `lib/push.ts` and is unit-tested
 * without a native runtime; what is here is the plumbing that cannot be — the
 * channel, the permission dialog, the push token, and keeping the server's idea
 * of this phone in step with the phone's.
 *
 * Ported from `gridgo-client` unchanged apart from the error mapper, which is
 * this app's (`lib/apiErrors`). Nothing in this file names a supplier concept:
 * the app-specific parts of push are the routes in `pushTargetRoute` and where
 * the enable card is drawn.
 *
 * Three things that look like bugs and are not:
 *
 * - Registration happens only once permission is **granted**. A token from a
 *   phone that will not display a notification is a registration the server
 *   would send to and nothing would come of, and it would make sign-out's
 *   unregister asymmetric.
 * - Registration does **not** wait for a session. A shop that installs GRIDGO
 *   and never signs in is still a phone that has to hear "there is a new
 *   version, update your app", so a granted phone registers at launch with no
 *   bearer and the registration is *unclaimed*; signing in claims it. See
 *   `api.registerDeviceUnclaimed` — that route is provisional, so a deployment
 *   without it is a third outcome and not a failure anyone is shown.
 * - Every native call is wrapped. `getDevicePushTokenAsync` **throws** in Expo
 *   Go on Android — Expo removed remote push from Expo Go in SDK 53 — and this
 *   store is constructed at launch there too. A throw must cost push, never the
 *   app.
 */

/**
 * Where push can work at all.
 *
 * Web is deliberately out: the contract accepts a `web` platform, but browser
 * push needs a service worker and a VAPID key that this MVP does not ship, and
 * an enable card that leads nowhere is worse than no card. `lib/push.ts` keeps
 * the `web` value so a later build can turn this on without touching the
 * contract.
 */
export { pushSupported } from "@/lib/expoNotifications";

type PushState = {
  supported: boolean;
  permission: PushPermission;
  /**
   * Whether the installed Android channel makes a sound. Read back after every
   * create, because a shop's own channel settings outlive any re-create.
   */
  channel: ChannelAudibility;
  /** The push token this installation currently holds (FCM, or APNs on an iPhone without Firebase). */
  token: string | null;
  /**
   * Whether the last registration named the signed-in shop.
   *
   * False after an unclaimed launch registration, and again after sign-out. It
   * is what makes signing in re-register rather than trust a token that is on
   * the server under nobody's name.
   */
  claimed: boolean;
  /** A permission ask or a registration call is in flight. */
  busy: boolean;
  error: string | null;
  /** Read the OS's answer without asking for anything. */
  syncPermission: () => Promise<PushPermission>;
  /** Channels, then the system dialog, then register. Only ever called from a tap. */
  enable: () => Promise<boolean>;
  /** Launch, sign-in and token rotation all land here. No dialog is raised. */
  registerIfGranted: () => Promise<void>;
  /** Firebase reissued the token while the app was running. */
  adoptToken: (token: string) => Promise<void>;
  /** The channel's own settings screen: sound, importance, on/off. */
  openChannelSettings: () => Promise<void>;
  /**
   * Sign-out has already unregistered the token with the sign-out call. Forget
   * the claim, then put this phone back on the unclaimed list so GRIDGO can
   * still announce a new version to it.
   */
  release: () => Promise<void>;
};

/**
 * A deployment that has not opened unauthenticated registration yet.
 *
 * `401`/`403` is the answer today — `POST /devices` requires a bearer — and
 * `404`/`405` would be the answer if the route moves. None of them is something
 * a shop did, or can do anything about, so none reaches a screen: the phone
 * simply registers for real the moment somebody signs in.
 */
function isUnclaimedRouteAbsent(error: unknown): boolean {
  return (
    error instanceof api.ApiError &&
    (error.status === 401 || error.status === 403 || error.status === 404 || error.status === 405)
  );
}

/**
 * Create the channel the server's messages name.
 *
 * Android 8+ downgrades or drops a message whose `channel_id` it does not know,
 * and Android 13's permission dialog does not appear until at least one channel
 * exists — so this runs before the first permission read, not before the first
 * notification.
 */
/**
 * Accept and See job on an Express offer (`EXPRESS_OFFER_CATEGORY`). Both
 * platforms; a phone that refuses categories still gets the plain notification.
 */
async function ensureExpressCategory(Notifications: NonNullable<ReturnType<typeof notifications>>): Promise<void> {
  try {
    await withDeadline(
      Notifications.setNotificationCategoryAsync(EXPRESS_OFFER_CATEGORY, [
        { identifier: EXPRESS_ACCEPT_ACTION, buttonTitle: "Accept", options: { opensAppToForeground: true } },
        { identifier: EXPRESS_SEE_ACTION, buttonTitle: "See job", options: { opensAppToForeground: true } },
      ]),
      api.API_REQUEST_MS,
    );
  } catch {
    // Buttons are a shortcut; the notification itself still opens the job.
  }
}

/**
 * See the job and Not today on a knock (`KNOCK_CATEGORY`, api#583), both
 * platforms. Both open the app: Not today needs the shop's session to answer,
 * and the screen then says what happened. A grouped knock notice names no
 * category, so it has no buttons.
 */
async function ensureKnockCategory(Notifications: NonNullable<ReturnType<typeof notifications>>): Promise<void> {
  try {
    await withDeadline(
      Notifications.setNotificationCategoryAsync(KNOCK_CATEGORY, [
        { identifier: KNOCK_SEE_ACTION, buttonTitle: "See the job", options: { opensAppToForeground: true } },
        { identifier: KNOCK_NOT_TODAY_ACTION, buttonTitle: "Not today", options: { opensAppToForeground: true } },
      ]),
      api.API_REQUEST_MS,
    );
  } catch {
    // Buttons are a shortcut; the notification itself still opens the knock.
  }
}

/**
 * Open for 1 hour and Not today on a Clients waiting notification
 * (`CLIENTS_WAITING_CATEGORY`, api#583). Registered on both Android and iOS.
 */
async function ensureClientsWaitingCategory(Notifications: NonNullable<ReturnType<typeof notifications>>): Promise<void> {
  try {
    await withDeadline(
      Notifications.setNotificationCategoryAsync(CLIENTS_WAITING_CATEGORY, [
        { identifier: CLIENTS_WAITING_OPEN_ACTION, buttonTitle: "Open for 1 hour", options: { opensAppToForeground: true } },
        // Opens to foreground so the session can reliably mark the alert read even from a killed app, matching Knock's Not today.
        { identifier: CLIENTS_WAITING_NOT_TODAY_ACTION, buttonTitle: "Not today", options: { opensAppToForeground: true } },
      ]),
      api.API_REQUEST_MS,
    );
  } catch {
    // Buttons are a shortcut; tapping the notification still opens Clients waiting.
  }
}

async function ensureChannel(): Promise<ChannelAudibility> {
  const Notifications = notifications();
  if (!Notifications) return "unknown";
  await ensureExpressCategory(Notifications);
  await ensureClientsWaitingCategory(Notifications);
  await ensureKnockCategory(Notifications);
  if (Platform.OS !== "android") return "unknown";
  await withDeadline(Notifications.setNotificationChannelAsync(PUSH_CHANNEL_ID, {
    name: PUSH_CHANNEL.name,
    description: PUSH_CHANNEL.description,
    // These are expiring job offers, money waiting on a photograph and a
    // rider's messages: worth a sound, a buzz and a heads-up banner, which is
    // also what the server's `priority: high` asks for. `sound` is left out on
    // purpose — an absent key is the phone's default sound, `null` is silence.
    importance: Notifications.AndroidImportance.HIGH,
    enableVibrate: true,
  }), api.API_REQUEST_MS);
  await withDeadline(Notifications.setNotificationChannelAsync(PUSH_PRODUCTION_NUDGE_CHANNEL_ID, {
    name: "Production reminders",
    description: "When a job on your press has not moved and the promised date is at risk.",
    importance: Notifications.AndroidImportance.HIGH,
    sound: PRODUCTION_NUDGE_SOUND,
    enableVibrate: true,
    vibrationPattern: [0, 250, 250, 250],
  }), api.API_REQUEST_MS);
  await withDeadline(Notifications.setNotificationChannelAsync(PUSH_EXPRESS_CHANNEL_ID, {
    name: "New Express jobs",
    description: "A new Express job to accept or decline, with its countdown.",
    importance: Notifications.AndroidImportance.MAX,
    enableVibrate: true,
    vibrationPattern: [...EXPRESS_VIBRATION],
    // The lock screen shows the offer itself: Accept is meant to be pressed there.
    ...(Notifications.AndroidNotificationVisibility
      ? { lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC }
      : {}),
  }), api.API_REQUEST_MS);
  // Android keeps the shop's own choices on an existing channel, so what was
  // asked for above is not necessarily what is installed. Read it back.
  try {
    const installed = await withDeadline(
      Notifications.getNotificationChannelAsync(PUSH_CHANNEL_ID),
      api.API_REQUEST_MS,
    );
    return channelAudibility(installed, {
      none: Notifications.AndroidImportance.NONE,
      default: Notifications.AndroidImportance.DEFAULT,
    });
  } catch {
    return "unknown";
  }
}

/**
 * This installation's token and who issued it, or null if it cannot be had.
 *
 * An iPhone build with Firebase asks Firebase for an FCM token, so the API's
 * FCM sender reaches it exactly as it reaches Android (`lib/firebaseMessaging.ios.ts`).
 * Everything else — Android, and an iPhone build without Firebase — keeps the
 * expo-notifications token: FCM on Android, the native APNs token on iOS.
 */
async function fetchToken(
  platform: DevicePlatform,
): Promise<{ token: string; provider: PushTokenProvider } | null> {
  const firebase = getFirebaseMessaging();
  try {
    const token = await withDeadline(
      firebase ? firebase.getToken(readNativeToken) : readNativeToken(),
      api.API_REQUEST_MS,
    );
    return token ? { token, provider: firebase ? "fcm" : pushTokenProvider(platform) } : null;
  } catch (e) {
    // A rejection or a stall both leave expo-notifications' cached promise
    // behind; the next attempt goes around it (`getPushTokenManagerNative`).
    tokenReadFailed = true;
    throw e;
  }
}

/**
 * Set once a token read has failed in this app session. From then on the
 * token comes from the native module directly, because expo-notifications'
 * wrapper would hand every retry the same cached failure.
 */
let tokenReadFailed = false;

async function readNativeToken(): Promise<string | null> {
  const Notifications = notifications();
  if (!Notifications) return null;
  const direct = tokenReadFailed ? getPushTokenManagerNative() : null;
  try {
    const data = direct
      ? await direct.getDevicePushTokenAsync()
      : (await Notifications.getDevicePushTokenAsync()).data;
    return typeof data === "string" && data ? data : null;
  } catch (e) {
    tokenReadFailed = true;
    throw e;
  }
}

/**
 * Hear about a token the issuer replaced while the app was running.
 *
 * Firebase's own refresh on an iPhone build with Firebase. Otherwise
 * expo-notifications' listener — and only there, because on such an iPhone
 * that listener reports the APNs token, which is not what the API was given.
 */
export function subscribePushTokenRotation(onToken: (token: string) => void): () => void {
  const adopt = (token: unknown) => {
    if (typeof token === "string" && token) onToken(token);
  };
  const firebase = getFirebaseMessaging();
  if (firebase) return firebase.onTokenRefresh(adopt);
  const Notifications = notifications();
  if (!Notifications) return () => undefined;
  const subscription = Notifications.addPushTokenListener((token) => adopt(token.data));
  return () => subscription.remove();
}

let registrationQueue: Promise<void> = Promise.resolve();

/** Claims and authenticated release must reach the server in this order. */
export function serializeDeviceMutation(action: () => Promise<void>): Promise<void> {
  registrationQueue = registrationQueue.catch(() => {}).then(action);
  return registrationQueue;
}

export const usePush = create<PushState>((set, get) => ({
  supported: pushSupported(),
  permission: "unknown",
  channel: "unknown",
  token: null,
  claimed: false,
  busy: false,
  error: null,

  syncPermission: async () => {
    if (!get().supported) return "unknown";
    try {
      const channel = await ensureChannel();
      const Notifications = notifications();
      if (!Notifications) {
        set({ permission: "unknown" });
        return "unknown";
      }
      const permission = readPushPermission(await withDeadline(Notifications.getPermissionsAsync(), api.API_REQUEST_MS));
      set({ permission, channel });
      return permission;
    } catch {
      // Expo Go on Android, or a build with no Firebase config. Push is simply
      // unavailable; the Alerts tab is unaffected and no card is drawn.
      set({ permission: "unknown" });
      return "unknown";
    }
  },

  enable: async () => {
    if (!get().supported || get().busy) return false;
    set({ busy: true, error: null });
    try {
      set({ channel: await ensureChannel() });
      const Notifications = notifications();
      if (!Notifications) {
        set({ busy: false, permission: "unknown" });
        return false;
      }
      // The dialog. Android 13+ shows it once or twice and a refusal is then
      // permanent, which is why nothing calls this except an explicit tap on
      // the card or the explainer, after each has said what will arrive.
      const permission = readPushPermission(await Notifications.requestPermissionsAsync());
      set({ permission });
      if (permission !== "granted") {
        set({ busy: false });
        return false;
      }
    } catch (e) {
      // On iPhone the retry card is for a failed registration after permission is granted.
      set({ busy: false, error: Platform.OS === "ios" ? null : errorText(e) });
      return false;
    }
    set({ busy: false });
    await get().registerIfGranted();
    return get().permission === "granted";
  },

  registerIfGranted: () => {
    const run = async () => {
    const state = get();
    if (!state.supported) return;
    // A shared shop phone carries nobody's personal alerts (store/shopWorker.ts).
    if (personalPushPaused()) return;

    const platform = devicePlatform();
    if (!platform) return;

    const permission =
      state.permission === "unknown" ? await get().syncPermission() : state.permission;
    if (permission !== "granted") return;

    // A bearer means the shop is signed in and this registration names it.
    // Without one the phone is registered unclaimed, so an announcement can
    // still reach a handset nobody has signed in on.
    let signedIn = false;
    // Keep the iPhone's retry card visible until this attempt has an answer.
    set((current) => ({ busy: true, error: platform === "ios" ? current.error : null }));
    try {
      signedIn = Boolean(await withDeadline(api.getAuthToken(), api.API_REQUEST_MS));
      const issued = await fetchToken(platform);
      if (!issued) {
        set({ busy: false, error: "This phone did not return a notification token." });
        return;
      }
      const { token, provider } = issued;
      // Idempotent by contract, so no comparison against the stored token is
      // worth the risk of skipping a call the server never actually received.
      if (signedIn) set({ token }); // Retain even if sign-out supersedes the claim response.
      if (signedIn) await api.registerDevice(token, platform, provider);
      else await api.registerDeviceUnclaimed(token, platform, provider);
      set({ token, claimed: signedIn, busy: false, error: null });
    } catch (e) {
      if (!signedIn && isUnclaimedRouteAbsent(e)) {
        // The provisional route is not deployed here. Nothing is wrong and
        // nobody is told: the phone registers for real at the next sign-in.
        set({ busy: false, error: null });
        return;
      }
      // A failed registration costs push until the next launch; it must never
      // interrupt the sign-in or the screen that triggered it.
      set({ busy: false, error: errorText(e) });
    }
    };
    registrationQueue = registrationQueue.catch(() => {}).then(run);
    return registrationQueue;
  },

  adoptToken: async (token) => {
    if (token === get().token) return;
    set({ token });
    await get().registerIfGranted();
  },

  openChannelSettings: async () => {
    await openNotificationSettings(PUSH_CHANNEL_ID);
  },

  release: async () => {
    set({ token: null, claimed: false, busy: false, error: null });
    // The bearer is already gone, so this re-registers the phone unclaimed —
    // it stops receiving the previous shop's job offers and stays reachable
    // for an announcement. Silent either way; nobody signing out is waiting
    // on it.
    await get().registerIfGranted();
  },
}));

/**
 * Never a raw error code.
 *
 * `device_token_too_long` tells a shop nothing, and this text can reach the
 * card. Codes go through the same mapping every other screen uses.
 */
function errorText(e: unknown): string {
  return humanizeApiError(
    e,
    "Could not turn on alerts for this phone. Your alerts still arrive in the app.",
  );
}

/**
 * Hand a blocked phone to the only screen that can unblock it.
 *
 * Android: this app's own notification settings, one switch away, rather than
 * the whole app-info page. Anywhere that intent is refused — an older Android,
 * a vendor build, iOS — the app's settings page is the fallback. Returning to
 * GRIDGO re-reads the permission and registers (`hooks/usePushNotifications`).
 */
export async function openNotificationSettings(channelId?: string): Promise<void> {
  if (Platform.OS === "android") {
    if (channelId) {
      // A silenced channel is one switch deeper than the app's page: open the
      // channel itself, where Sound and importance live.
      try {
        await Linking.sendIntent("android.settings.CHANNEL_NOTIFICATION_SETTINGS", [
          { key: "android.provider.extra.APP_PACKAGE", value: androidPackage() },
          { key: "android.provider.extra.CHANNEL_ID", value: channelId },
        ]);
        return;
      } catch {
        // Some launchers refuse the channel page; the app's page still works.
      }
    }
    try {
      await Linking.sendIntent("android.settings.APP_NOTIFICATION_SETTINGS", [
        { key: "android.provider.extra.APP_PACKAGE", value: androidPackage() },
      ]);
      return;
    } catch {
      // Fall through to the app's settings page.
    }
  }
  try {
    await Linking.openSettings();
  } catch {
    // Nothing else to offer; the card stays and says what is off.
  }
}

function androidPackage(): string {
  try {
    // Required lazily: this store is also loaded where `expo-constants` has no
    // native half to read (unit tests of the push runtime).
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Constants = require("expo-constants").default as typeof import("expo-constants").default;
    return Constants.expoConfig?.android?.package ?? "ph.gridgo.supplier";
  } catch {
    return "ph.gridgo.supplier";
  }
}

/**
 * Take every notification already delivered off the tray and zero the badge.
 *
 * Used before a phone is handed to PIN staff (`store/shopWorker.ts`): the
 * alerts already on the lock screen were the signed-in person's own, and
 * removing the registration stops only the ones still to come. Best effort —
 * a phone with no native module has nothing in its tray from GRIDGO.
 */
export async function dismissDeliveredNotifications(): Promise<void> {
  const Notifications = notifications();
  if (!Notifications) return;
  try {
    await Notifications.dismissAllNotificationsAsync();
  } catch {
    // Nothing more this phone can do.
  }
  try {
    await Notifications.setBadgeCountAsync(0);
  } catch {
    // Badges are not on every launcher.
  }
}
