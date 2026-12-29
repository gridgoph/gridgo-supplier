import { newOrderId } from "@/lib/newOrders";
import { KNOCK_TYPE, knockTarget } from "@/lib/knock";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { presentAlertBody, presentAlertTitle } from "@/lib/alertStages";
import { openAlertStream, type AlertStreamHandle } from "@/lib/alertStream";
import { accountHold } from "@/lib/accountHold";
import { invalidate, liveGeneration, subscribeLive } from "@/lib/live";
import { actingContextKey, useSession } from "@/store/session";
import { useAlertsStore } from "@/store/alerts";
import { useCall } from "@/store/call";
import { EXPRESS_OFFER_TYPE } from "@/lib/expressAlert";
import { playProductionNudgeSting } from "@/lib/nudgeSound";
import { useExpressAlert } from "@/store/expressAlert";
import { shouldToast, useToasts, useViewing } from "@/store/toasts";

/**
 * Foreground reconciliation for one signed-in supplier. Resource hints trigger
 * fresh reads; they never carry domain state or grant access. Reconnect/resume
 * reconciles all resources, and an unavailable stream falls back to a read
 * every 30 seconds while foregrounded. Backgrounding closes the connection.
 * Only newly dated, unseen notifications may toast; replay still refreshes data.
 *
 * A fresh start (mount, sign-in) does not broadcast before the stream is up:
 * the screens mounting with it read their own data, so the stream reads only
 * its own inbox. Its first connect reconciles every resource once, because a
 * change between those first reads and the subscription sends no notification
 * (an Operations payment confirmation emits only invalidations, which a
 * not-yet-open stream never sees). The inbox replay that connect sends
 * (notifications dated before the connect, for `REPLAY_GRACE_MS`) is folded
 * into that one reconciliation rather than repeating it per notification.
 * Broadcasting at start and per replayed notification made Home send 34
 * requests on a cold load (e2e dev run, 6 Dec).
 *
 * A failed inbox read is retried with backoff (`RETRY_MS`, up to
 * `RETRY_MAX_MS`), reconciling every resource when it does: the screens' own
 * first reads likely failed with it. A restart under the same login (another
 * shop, role or worker acting, an approval) is not a fresh mount: the screens
 * on show hold the previous context's data, so it reconciles every resource.
 * Resume, reconnect, fallback and a new notification reconcile as before.
 *
 * A resume (or a context change) reconciles once, when the reopened stream is
 * subscribed, not also the moment the app comes back: reconciling at both
 * doubled every read on a return from the background (26 requests and 174 KB
 * on Home over a 3G-like link, perf run 9 Dec). If the stream is not up within
 * `RESUME_RECONCILE_MS`, the screens reconcile anyway, so a dead connection
 * never leaves them stale.
 */
const REPLAY_GRACE_MS = 3_000;
export const RESUME_RECONCILE_MS = 2_500;
const RETRY_MS = 5_000;
const RETRY_MAX_MS = 30_000;

/** Keep only membership reconciliation active while the job navigator is blocked. */
export function useAlertStream(enabled = true, accessOnly?: { onInvalidated: () => void }): void {
  const onAccessInvalidated = accessOnly?.onInvalidated;
  const userId = useSession((s) => s.user?.id ?? null);
  const verification = useSession((s) => s.user?.verificationStatus);
  const held = useSession((s) => accountHold(s.user) != null);
  // Who the app is acting for: a role, shop or worker change starts a new live
  // generation, so the stream restarts inside it rather than dropping every hint.
  const acting = useSession(actingContextKey);
  // The login the last stream ran for: a restart under it is a context change, not a mount.
  const lastLogin = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || !userId || held) return;
    const sameLogin = lastLogin.current === userId;
    lastLogin.current = userId;
    const generation = liveGeneration();
    const startedAt = Date.now();
    let stopped = false;
    let foreground = AppState.currentState !== "background" && AppState.currentState !== "inactive";
    let live = false;
    let handle: AlertStreamHandle | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let refreshing = false;
    const pending = new Set<string>();
    const seen = new Set<string>();
    // Notifications dated before this instant, arriving before `replayUntil`,
    // are the connect's replay: the connect's own reconciliation covers them.
    let connectedAt = 0;
    let replayUntil = 0;
    let retryMs = RETRY_MS;
    let retry: ReturnType<typeof setTimeout> | null = null;
    // A resume's reconciliation, waiting for the stream to subscribe.
    let resumeReconcile: ReturnType<typeof setTimeout> | null = null;
    const clearResumeReconcile = () => { if (resumeReconcile) clearTimeout(resumeReconcile); resumeReconcile = null; };
    const current = () => !stopped && generation === liveGeneration();
    async function flush() {
      timer = null;
      if (!current() || !foreground || refreshing) return;
      refreshing = true;
      const resources = new Set(pending); pending.clear();
      try {
        if (resources.has("*") || resources.has("identity") || resources.has("approvals")) {
          await useSession.getState().refresh();
        }
        if (!current() || onAccessInvalidated) return;

        if (resources.has("*") || resources.has("notifications")) {
          try {
            // An unanswered call in the inbox may still be ringing; `store/call.ts` decides.
            useCall.getState().noticeIncoming(await useAlertsStore.getState().refresh());
            retryMs = RETRY_MS;
          } catch {
            // Retry, and reconcile every screen then: their reads likely failed too.
            if (!retry && current()) {
              retry = setTimeout(() => {
                retry = null;
                if (current() && foreground) invalidate("*");
              }, retryMs);
              retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
            }
          }
        }
      } finally {
        refreshing = false;
        if (pending.size && current() && foreground) timer = setTimeout(() => void flush(), 80);
      }
    }
    const unsubscribe = subscribeLive((resource) => {
      pending.add(resource);
      if (!timer && !refreshing) timer = setTimeout(() => void flush(), 80);
    });
    function start(fresh: boolean) {
      if (!current()) return;
      handle?.close();
      // Even offline startup must load data and retry; no inbox preflight can block the transport.
      if (fresh && !onAccessInvalidated) {
        // Screens mounting now read their own data: only the inbox is the stream's.
        pending.add("notifications");
        if (!timer && !refreshing) timer = setTimeout(() => void flush(), 80);
      } else {
        // The connect below reconciles every resource; only a stream that is
        // slow to subscribe reconciles here first.
        clearResumeReconcile();
        resumeReconcile = setTimeout(() => {
          resumeReconcile = null;
          if (current() && foreground && !live) invalidate("*");
        }, RESUME_RECONCILE_MS);
      }
      handle = openAlertStream({
        onStatus: (connected) => {
          if (!current()) return;
          live = connected;
          if (!connected) {
            replayUntil = 0;
            return;
          }
          // Subscribed: one read of everything catches what moved before this.
          clearResumeReconcile();
          connectedAt = Date.now();
          replayUntil = connectedAt + REPLAY_GRACE_MS;
          invalidate("*");
        },
        onResumeUnavailable: () => { if (current()) invalidate("*"); },
        // Removed from the shop's team: drop the shop now, not on the next tap.
        onAccessRevoked: () => { if (current()) useSession.getState().teamAccessRemoved(); },
        onInvalidate: (event) => {
          if (!current()) return;
          if (onAccessInvalidated) {
            if (event.resource === "identity" || event.resource === "approvals") {
              onAccessInvalidated();
              // Supersede any older in-flight identity read before it can
              // show owner controls again. There is no active jobs stack.
              void useSession.getState().refresh();
            }
            return;
          }
          if (event.resource === "calls" && event.id) useCall.getState().callsChanged(event.id);
          invalidate(event.resource);
        },
        onNotification: (notification) => {
          if (!current() || onAccessInvalidated || (notification.userId && notification.userId !== userId)) return;
          const replayed = !(Date.parse(notification.at) >= connectedAt);
          if (!(replayed && Date.now() < replayUntil)) invalidate("*");
          if (seen.has(notification.id)) return;
          seen.add(notification.id);
          if (seen.size > 500) seen.delete(seen.values().next().value as string);
          const fresh = Date.parse(notification.at) >= startedAt;
          // A new Express offer opens its own alert instead of a toast (gridgo-supplier#304).
          const alerting = fresh && notification.type === EXPRESS_OFFER_TYPE
            && useExpressAlert.getState().offerArrived(notification.orderId, useViewing.getState().orderId);
          const toasting = fresh && !alerting && shouldToast(notification, useViewing.getState(), useAlertsStore.getState().dismissed);
          if (toasting) {
            // The owner-only destination rechecks the rollout before reading.
            const requestId = newOrderId(notification);
            useToasts.getState().show({id:notification.id,title:presentAlertTitle(notification),body:presentAlertBody(notification),orderId:notification.orderId,
              ...(requestId ? { href: `/new-order/${encodeURIComponent(requestId)}` } : {}),
              // A knock opens its own screen, not the inbox (api#583).
              ...(notification.type === KNOCK_TYPE ? { href: knockTarget(notification) } : {})});
          }
          playProductionNudgeSting({ type: notification.type, id: notification.id, toasting });
        },
      });
    }
    if (foreground) start(!sameLogin);
    const appState = AppState.addEventListener("change", (next) => {
      foreground = next === "active";
      if (!foreground) { live = false; clearResumeReconcile(); handle?.close(); handle = null; }
      else start(false);
    });
    // Resilience for unsupported streams, network errors and unavailable native push.
    const fallback = setInterval(() => { if (foreground && !live && current()) invalidate("*"); }, 30_000);
    return () => {
      stopped = true; handle?.close(); appState.remove(); unsubscribe(); clearInterval(fallback);
      if (timer) clearTimeout(timer);
      if (retry) clearTimeout(retry);
      clearResumeReconcile();
    };
  }, [enabled, userId, verification, held, acting, onAccessInvalidated]);
}
