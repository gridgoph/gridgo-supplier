import { isRunningInExpoGo } from "expo";
import { Platform } from "react-native";

type NotificationsModule = typeof import("expo-notifications");

/** Remote push needs an installed native build; the in-app inbox works everywhere. */
export function pushSupported(os: string = Platform.OS): boolean {
  return (os === "android" || os === "ios") && !isRunningInExpoGo();
}

/**
 * Check before evaluating the module. SDK 57 installs a push-token listener
 * during import and reports Expo Go's unsupported remote push at that point;
 * catching the require is too late to prevent its startup diagnostics.
 * isRunningInExpoGo distinguishes Expo Go from installed development clients.
 */
export function getNotificationsNative(): NotificationsModule | null {
  if (!pushSupported()) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-notifications") as NotificationsModule;
  } catch {
    // An installed build may still be missing the native module.
    return null;
  }
}

/** The native half of `getDevicePushTokenAsync`: resolves to the bare token. */
export type PushTokenManagerNative = { getDevicePushTokenAsync: () => Promise<unknown> };

/**
 * The push-token native module itself, without expo-notifications' JS wrapper.
 *
 * The wrapper (expo-notifications 57.0.20, `getDevicePushTokenAsync.js`) keeps
 * the native call's promise in a module variable so concurrent callers share
 * it, and clears it only after a success. A rejected or never-settling first
 * request — Firebase not ready yet on a slow cold start is the usual one —
 * therefore stays cached, and every later call in the same app session gets
 * the same failure: "Try again" on a phone that has permission could never
 * register until the app was killed. `store/push.ts` reads through here after
 * a failure so each retry is a fresh native request.
 */
export function getPushTokenManagerNative(): PushTokenManagerNative | null {
  if (!pushSupported()) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { requireNativeModule } = require("expo-modules-core") as typeof import("expo-modules-core");
    const native = requireNativeModule<Partial<PushTokenManagerNative>>("ExpoPushTokenManager");
    return typeof native?.getDevicePushTokenAsync === "function"
      ? { getDevicePushTokenAsync: () => native.getDevicePushTokenAsync!() }
      : null;
  } catch {
    return null;
  }
}

/**
 * Whether this launch came from tapping a GRIDGO notification — an Express
 * offer with a short time to accept, usually. Read synchronously at first
 * render so the brand opening (`components/BrandIntro.tsx`, about 3.7 s) can
 * step aside for it: the tapped screen is what the shop opened the app for.
 * False wherever push is not available or the native read is refused.
 */
export function launchedFromNotification(): boolean {
  const Notifications = getNotificationsNative();
  if (!Notifications || typeof Notifications.getLastNotificationResponse !== "function") return false;
  try {
    return Notifications.getLastNotificationResponse() != null;
  } catch {
    return false;
  }
}
