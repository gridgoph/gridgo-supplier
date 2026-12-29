import { newOrderId, oneOrderFlowOn } from "@/lib/newOrders";
import { installChannel } from "@/lib/buildDistribution";
import { openRelease, releaseNoticeOpen } from "@/lib/releasePush";
import { invalidate, liveGeneration, subscribeLive } from "@/lib/live";
import { useRouter, useRootNavigationState, type Href } from "expo-router";
import { useEffect, useLayoutEffect, useRef } from "react";
import { AppState } from "react-native";

import { shopAccountKey } from "@/lib/shopContext";
import { accountHold } from "@/lib/accountHold";
import * as api from "@/lib/api";
import { CHAT_LIST_ROUTE } from "@/lib/chatThreads";
import { getNotificationsNative as notifications } from "@/lib/expoNotifications";
import { EXPRESS_OFFER_TYPE, expressAlertHref } from "@/lib/expressAlert";
import { KNOCK_NOT_TODAY_ACTION, KNOCK_TYPE, knockPath, knockTarget } from "@/lib/knock";
import { apiErrorCode } from "@/lib/apiErrors";
import { playProductionNudgeSting } from "@/lib/nudgeSound";
import { useExpressAlert } from "@/store/expressAlert";
import { PLAY_OPTIN_PUSH_TYPE } from "@/lib/playOptIn";
import { clearRetiredTesterProgram, RETIRED_TESTER_REMINDER_TYPE } from "@/lib/retiredTesterProgram";
import {
  CLIENTS_WAITING_NOT_TODAY_ACTION,
  CLIENTS_WAITING_OPEN_ACTION,
  CLIENTS_WAITING_ROUTE,
  isClientsWaitingNotice,
  rawDemandVersion,
} from "@/lib/clientsWaiting";
import {
  EXPRESS_ACCEPT_ACTION,
  parsePushData,
  PRINTER_DEMAND_PUSH_TYPE,
  PUSH_FOREGROUND_BEHAVIOR,
  pushTapKey,
  pushTargetRoute,
  SUPPORT_MESSAGE_PUSH_TYPE,
} from "@/lib/push";
import { useAlertsStore } from "@/store/alerts";
import { useCall } from "@/store/call";
import { CALL_INCOMING_NOTICE } from "@/lib/orderCall";
import { shouldToast, useToasts, useViewing } from "@/store/toasts";
import { subscribePushTokenRotation, usePush } from "@/store/push";
import { useShopStatus } from "@/store/shopStatus";
import { isMatchable, isShopStaff, isSignedIn, useSession } from "@/store/session";

/**
 * Push, wired to the app: registration, token rotation, and opening the right
 * screen when a shop taps an alert.
 *
 * Mounted once in the root layout. Taps wait for session and navigation, then
 * resolve ownership through the inbox or an authorized order read. Approved
 * suppliers use lib/push's destination; pending suppliers open Alerts. Offline
 * taps remain pending for reconciliation, and account changes discard them.
 * Registration and token storage belong to store/push.
 *
 * A reply from Operations opens its exact conversation, for any signed-in shop
 * (chat sits on the signed-in floor, not behind approval). The push carries no
 * thread ID by contract, so the tap marks the notification read with
 * `PATCH /notifications/:id`, which returns the owner's `threadId`; a deleted
 * notification or one naming no thread lands on the chat history instead of a
 * guessed thread. Each notification opens its screen once, however many times
 * the platform reports the same tap (`pushTapKey`).
 */

/**
 * Every call into `expo-notifications` from this file, wrapped.
 *
 * The module reaches native eagerly and **throws** where the native module is
 * absent — Expo Go on Android has had no remote push since SDK 53, and a build
 * whose autolinking missed the package behaves identically. Unwrapped, that
 * throw happens at module scope or inside the root layout's effect, which takes
 * down the whole app on a screen nobody can get past: observed on the emulator,
 * as `Cannot find native module 'ExpoPushTokenManager'` followed by
 * `Cannot read property 'ErrorBoundary' of undefined`.
 *
 * `store/push.ts` already wraps its own calls for this reason. This is the
 * other half, and it must stay: push failing is a feature not working, and it
 * must never be an app that will not open.
 */
/** A rejected promise from the module is the same non-event as a throw. */
function noop(): void {}

function withoutNativeModule<T>(call: () => T): T | null {
  try {
    return call();
  } catch {
    return null;
  }
}

/**
 * What a push does while the app is open and in front of the person.
 *
 * Nothing visible — see `PUSH_FOREGROUND_BEHAVIOR`. Set at module scope
 * deliberately: this must be in place before the first notification can arrive,
 * and a handler installed inside an effect races the notification that woke the
 * app. It runs only in the foreground, so a closed or backgrounded app is
 * untouched and Android draws the server's own title and body.
 */
withoutNativeModule(() => {
  const Notifications = notifications();
  Notifications?.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = parsePushData(notification?.request?.content?.data);
      // A new Express offer opens its alert, with its own sound (gridgo-supplier#304).
      if (data.type === EXPRESS_OFFER_TYPE) useExpressAlert.getState().offerArrived(data.orderId, useViewing.getState().orderId);
      const toasting = shouldToast(
        { id: data.notificationId ?? undefined, orderId: data.orderId ?? undefined, read: false },
        useViewing.getState(),
        useAlertsStore.getState().dismissed,
      );
      playProductionNudgeSting({ type: data.type, id: data.notificationId, toasting });
      return { ...PUSH_FOREGROUND_BEHAVIOR };
    },
  });
});

/**
 * Make the unread badge agree with the platform.
 *
 * Foreground push also invalidates resources. Push, stream and screen reads
 * share the store's ordered refresh boundary, so an older snapshot cannot
 * replace a newer badge. A failed read catches up on a later refresh.
 */
async function refreshUnread(): Promise<void> {
  try {
    await useAlertsStore.getState().refresh();
  } catch {
    // Offline, or the session just ended. The next focused list catches up.
  }
}

/** Accept from the notification; where the shop lands either way. */
export async function acceptFromPush(orderId: string): Promise<Href> {
  try {
    await api.acceptExpress(orderId, false);
    invalidate("*");
    return "/(tabs)/home" as Href;
  } catch (e) {
    // An Ask price offer (gridgo-api#530) has no Accept: open its timed price form.
    if (apiErrorCode(e) === "express_ask_price_required") return expressAlertHref(orderId) as Href;
    return { pathname: "/job/[id]/accept", params: { id: orderId } } as Href;
  }
}

/** Not today from a knock's notification; where the shop lands either way. */
export async function knockFromPush(knockId: string | null, action: string | null): Promise<string> {
  if (!knockId) return knockTarget({ knockId });
  if (action !== KNOCK_NOT_TODAY_ACTION) return knockPath(knockId);
  try {
    await api.declineKnock(knockId);
    invalidate("notifications");
    return knockPath(knockId, "not_today");
  } catch {
    // Answered, expired or gone already, or offline: the screen reads it and says which.
    return knockPath(knockId);
  }
}

/** Open for 1 hour from a Clients waiting notification; where the shop lands either way. */
export async function openShopForAnHourFromPush(): Promise<Href> {
  await useShopStatus.getState().load();
  // Never shorten a shop that is already open (for example, already open for 3 hours or rest of day).
  if (useShopStatus.getState().status?.isOpenNow) {
    invalidate("*");
    return "/(tabs)/home" as Href;
  }
  const outcome = await useShopStatus.getState().save({ openFor: 60 });
  if (outcome.ok) {
    invalidate("*");
    useToasts.getState().show({
      id: "clients-waiting-opened",
      title: "Your shop is open",
      body: outcome.message,
    });
    return "/(tabs)/home" as Href;
  }
  return CLIENTS_WAITING_ROUTE as Href;
}

export function usePushNotifications(): void {
  const router = useRouter();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const ready = useRef(navigationReady);
  useLayoutEffect(() => { ready.current = navigationReady; }, [navigationReady]);
  const user = useSession((s) => s.user);
  const account = shopAccountKey(user);
  const signedIn = isSignedIn(user);
  const held = accountHold(user) != null;
  const loading = useSession((s) => s.loading);
  const sessionWait = useSession((s) => s.sessionWait);
  /** A tap waits for identity, then resolves its owned notification. */
  const pending = useRef<{
    identifier: string;
    data: unknown;
    owner: string | null;
    action?: string | null;
    title?: string | null;
    body?: string | null;
  } | null>(null);
  /** Taps already routed (`pushTapKey`), so a tap opens its screen once. */
  const routed = useRef(new Set<string>());

  async function spendPending(): Promise<void> {
    const target = pending.current;
    const session = useSession.getState().user;
    if (!target || !isSignedIn(session) || !ready.current || useSession.getState().loading || useSession.getState().sessionWait) return;
    if (target.owner && target.owner !== shopAccountKey(session)) { pending.current = null; return; }
    const generation = liveGeneration();
    const data = parsePushData(target.data);
    const support = data.type === SUPPORT_MESSAGE_PUSH_TYPE;
    let threadId: string | null = null;
    let ownedNotice: api.Notification | undefined;
    let knockId: string | null = null;
    try {
      // A device may carry an old owner's push. Never trust its orderId as access.
      if (data.notificationId && support) {
        // Only the owner's own notification names the thread. Opening it is
        // also reading it, so it is marked read in the same call.
        const owned = await api.readNotification(data.notificationId);
        data.orderId = owned.orderId ?? null;
        data.type = owned.type ?? data.type;
        threadId = owned.threadId ?? null;
        void refreshUnread();
      } else if (data.notificationId) {
        const items = await api.listNotifications();
        ownedNotice = items.find((item) => item.id === data.notificationId);
        // Older notifications may be outside the inbox page. The authorized inbox is a safe fallback.
        data.orderId = ownedNotice?.orderId ?? null;
        // A knock push names no knock; the owner's own inbox row does.
        knockId = ownedNotice?.knockId ?? null;
        if (!ownedNotice) data.type = null;
      } else if (data.orderId) {
        await api.getOrder(data.orderId);
      }
      const requestId = newOrderId(ownedNotice);
      const openRequest = requestId && !isShopStaff(useSession.getState().user)
        && isMatchable(useSession.getState().user) && oneOrderFlowOn(await api.getSettings());
      if (generation !== liveGeneration() || pending.current !== target || !ready.current) return;
      pending.current = null;
      invalidate("*");
      if (openRequest && requestId) {
        router.push({ pathname: "/new-order/[id]", params: { id: requestId } });
        return;
      }
      // Operations chat and Play opt-in are available while a shop waits for approval.
      const notGated = data.type === SUPPORT_MESSAGE_PUSH_TYPE || data.type === PLAY_OPTIN_PUSH_TYPE;
      const staff = isShopStaff(useSession.getState().user);
      const clientsWaiting =
        data.type === PRINTER_DEMAND_PUSH_TYPE &&
        isClientsWaitingNotice({
          type: ownedNotice?.type ?? data.type,
          demandVersion: ownedNotice?.demandVersion ?? rawDemandVersion(target.data),
          title: ownedNotice?.title ?? target.title,
          body: ownedNotice?.body ?? target.body,
        });
      // Not today on a Clients waiting notification: dismiss without opening the shop.
      if (target.action === CLIENTS_WAITING_NOT_TODAY_ACTION) {
        if (data.notificationId) void api.markNotificationRead(data.notificationId).then(() => refreshUnread(), noop);
        const module = notifications();
        withoutNativeModule(() => module?.clearLastNotificationResponseAsync().catch(noop));
        return;
      }
      // Open for 1 hour on a Clients waiting notification: Owner opens at once, Staff sees Clients waiting.
      if (target.action === CLIENTS_WAITING_OPEN_ACTION && isMatchable(useSession.getState().user)) {
        if (staff) router.push(CLIENTS_WAITING_ROUTE as Href);
        else router.push(await openShopForAnHourFromPush());
        const module = notifications();
        withoutNativeModule(() => module?.clearLastNotificationResponseAsync().catch(noop));
        return;
      }
      // Accept on an Express offer's notification: tap one, from the lock
      // screen. GRIDGO decides; a refusal (notes to read, time up) opens the
      // accept screen, which says why.
      if (target.action === EXPRESS_ACCEPT_ACTION && data.orderId && isMatchable(useSession.getState().user)) {
        router.push(await acceptFromPush(data.orderId));
        const module = notifications();
        withoutNativeModule(() => module?.clearLastNotificationResponseAsync().catch(noop));
        return;
      }
      // A knock: Not today answers it from the notification, then its screen
      // says what happened; See the job (or the notice) opens it.
      if (data.type === KNOCK_TYPE && isMatchable(useSession.getState().user)) {
        router.push((await knockFromPush(knockId, target.action ?? null)) as Href);
        const module = notifications();
        withoutNativeModule(() => module?.clearLastNotificationResponseAsync().catch(noop));
        return;
      }
      const destination = (data.type === PLAY_OPTIN_PUSH_TYPE || (data.type === PRINTER_DEMAND_PUSH_TYPE && !clientsWaiting)) && staff
        ? "/alerts"
        : notGated
        ? pushTargetRoute(data, threadId, clientsWaiting)
        : isMatchable(useSession.getState().user) ? pushTargetRoute(data, null, clientsWaiting) : "/alerts";
      router.push(destination as Href);
      const module = notifications();
      withoutNativeModule(() => module?.clearLastNotificationResponseAsync().catch(noop));
    } catch (error) {
      // Offline taps stay pending until reconnect. Explicit revocation goes to
      // the inbox, or for a support reply to the chat history, never a guess.
      if (generation === liveGeneration() && pending.current === target && error instanceof api.ApiError && (error.status === 403 || error.status === 404)) {
        pending.current = null;
        router.push(support ? CHAT_LIST_ROUTE : "/alerts");
        // Spent: a cold start must not replay a tap that already landed.
        const module = notifications();
        withoutNativeModule(() => module?.clearLastNotificationResponseAsync().catch(noop));
      }
    }
  }
  const spend = useRef(spendPending);
  useLayoutEffect(() => { spend.current = spendPending; });

  useEffect(() => {
    void clearRetiredTesterProgram();
  }, []);

  useEffect(() => {
    // Register on **every launch**, signed in or not, and again whenever the
    // account changes. The contract calls this idempotent and cheap and asks
    // apps to do exactly that — a token Firebase has quietly reissued is the
    // common way push stops arriving with nothing visibly wrong.
    //
    // Not gated on a session: a phone with permission granted and nobody
    // signed in registers unclaimed, which is what lets GRIDGO tell a shop that
    // installed the app and stopped there to update it. Signing in re-runs this
    // with a bearer and claims the same token — see `store/push.ts`.
    //
    // Not gated on `matchable` either: a shop waiting on accreditation is
    // exactly the shop whose approval it most wants to hear about while the app
    // is closed.
    if (held) return;
    void usePush.getState().registerIfGranted();
  }, [signedIn, account, held]);

  useEffect(() => {
    // And on every return to the foreground. The permission is re-read first:
    // a shop sent to the phone's settings by the card or the explainer comes
    // back here, and a phone that was blocked a moment ago may be granted now.
    // Registering again is idempotent, and it is also what carries a token
    // Firebase rotated while GRIDGO was in the background.
    const subscription = withoutNativeModule(() =>
      AppState.addEventListener("change", (next) => {
        if (next !== "active") return;
        const push = usePush.getState();
        void push.syncPermission().then(() => usePush.getState().registerIfGranted(), noop);
      }),
    );
    return () => subscription?.remove();
  }, []);

  useEffect(() => {
    const route = (
      identifier: string,
      data: unknown,
      title?: string | null,
      action?: string | null,
      body?: string | null,
    ) => {
      // The same notification can arrive as a background tap and again as the
      // launch response, under two native identifiers; it opens once.
      const parsed = parsePushData(data);
      const key = pushTapKey(identifier, parsed);
      if (routed.current.has(key)) return;
      routed.current.add(key);
      // An upgrade may still hold the last tap on a delivered reminder.
      if (parsed.type === RETIRED_TESTER_REMINDER_TYPE) {
        withoutNativeModule(() => Notifications?.clearLastNotificationResponseAsync().catch(noop));
        return;
      }
      const release = releaseNoticeOpen(data, title, installChannel());
      if (release) {
        pending.current = null;
        // An update is public and can rescue a signed-out install too. A store
        // notice opens that store, never the side-load download.
        void openRelease(release);
        void Notifications?.clearLastNotificationResponseAsync?.().catch(() => undefined);
        return;
      }
      const owner = shopAccountKey(useSession.getState().user);
      pending.current = { identifier, data, owner, action: action ?? null, title: title ?? null, body: body ?? null };
      // Defer capture; spending separately requires navigator and session readiness.
      setTimeout(() => { void spend.current(); }, 0);
    };

    const Notifications = notifications();

    // A tap while the app is running or backgrounded.
    const tap = withoutNativeModule(() =>
      Notifications?.addNotificationResponseReceivedListener((response) => {
        route(
          response.notification.request.identifier,
          response.notification.request.content.data,
          response.notification.request.content.title,
          response.actionIdentifier,
          response.notification.request.content.body,
        );
      }),
    );

    // A tap that launched the app. The listener above does not replay it.
    withoutNativeModule(() =>
      Notifications?.getLastNotificationResponseAsync().then((response) => {
        if (!response) return;
        route(
          response.notification.request.identifier,
          response.notification.request.content.data,
          response.notification.request.content.title,
          response.actionIdentifier,
          response.notification.request.content.body,
        );
      }, noop),
    );

    // A push landing in the foreground shows nothing (see the handler above);
    // reconcile resources and the unread badge through their shared boundaries.
    const received = withoutNativeModule(() =>
      Notifications?.addNotificationReceivedListener((notification) => {
        // A rider calling while the app is open rings here rather than in the tray.
        const data = parsePushData(notification?.request?.content?.data);
        if (data.type === CALL_INCOMING_NOTICE && data.orderId) void useCall.getState().checkIncoming(data.orderId);
        invalidate("*");
        void refreshUnread();
      }),
    );

    // Firebase can reissue a token while the app is running. A stale one stops
    // delivering silently, which is the failure nobody reports.
    const unsubscribeRotation = withoutNativeModule(() =>
      subscribePushTokenRotation((token) => {
        void usePush.getState().adoptToken(token);
      }),
    );

    return () => {
      tap?.remove();
      received?.remove();
      unsubscribeRotation?.();
    };
  }, [router]);

  useEffect(() => subscribeLive(() => { if (pending.current) void spend.current(); }), []);

  useEffect(() => {
    const pendingOwner = pending.current?.owner;
    if (pendingOwner && pendingOwner !== account) pending.current = null;
    if (!signedIn || !pending.current) return;
    const timer = setTimeout(() => { void spend.current(); }, 0);
    return () => clearTimeout(timer);
  }, [signedIn, account, navigationReady, loading, sessionWait, router]);
}
