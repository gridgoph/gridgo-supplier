import { useEffect } from "react";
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
 * A fresh start (mount, sign-in, a change of who is acting) is quiet: the
 * screens mounting with it read their own data, so the stream reads only its
 * own inbox, and a first connect inside `FRESH_GRACE_MS` reconciles nothing
 * more unless that read failed. Nor does the inbox replay that connect sends
 * (notifications dated before the start, for `REPLAY_GRACE_MS`): it is old
 * news to screens that have just read. Broadcasting either made every focused
 * screen repeat each read 80 ms later — Home sent 34 requests on a cold load,
 * half of them twice (e2e dev run, 6 Dec). Resume, reconnect, fallback and a
 * new notification still reconcile every resource.
 */
const FRESH_GRACE_MS = 5_000;
const REPLAY_GRACE_MS = 3_000;

export function useAlertStream(enabled = true): void {
  const userId = useSession((s) => s.user?.id ?? null);
  const verification = useSession((s) => s.user?.verificationStatus);
  const held = useSession((s) => accountHold(s.user) != null);
  // Who the app is acting for: a role, shop or worker change starts a new live
  // generation, so the stream restarts inside it rather than dropping every hint.
  const acting = useSession(actingContextKey);
  useEffect(() => {
    if (!enabled || !userId || held) return;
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
    // A fresh start's first connect, while screens hold their own fresh reads.
    let quietUntil = 0;
    let ownReadFailed = false;
    // The replay a quiet first connect sends: notifications the screens' reads already saw.
    let replayQuietUntil = 0;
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
        if (!current()) return;

        if (resources.has("*") || resources.has("notifications")) {
          try {
            // An unanswered call in the inbox may still be ringing; `store/call.ts` decides.
            useCall.getState().noticeIncoming(await useAlertsStore.getState().refresh());
          } catch {
            /* Next live event/resume or fallback catches up. */
            ownReadFailed = true;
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
      if (fresh) {
        // Screens mounting now read their own data: only the inbox is the stream's.
        quietUntil = Date.now() + FRESH_GRACE_MS;
        ownReadFailed = false;
        pending.add("notifications");
        if (!timer && !refreshing) timer = setTimeout(() => void flush(), 80);
      } else {
        quietUntil = replayQuietUntil = 0;
        invalidate("*");
      }
      handle = openAlertStream({
        onStatus: (connected) => {
          if (!current()) return;
          live = connected;
          if (!connected) {
            quietUntil = replayQuietUntil = 0;
            return;
          }
          const quiet = Date.now() < quietUntil && !ownReadFailed;
          quietUntil = 0;
          replayQuietUntil = quiet ? Date.now() + REPLAY_GRACE_MS : 0;
          if (!quiet) invalidate("*");
        },
        onResumeUnavailable: () => { if (current()) invalidate("*"); },
        // Removed from the shop's team: drop the shop now, not on the next tap.
        onAccessRevoked: () => { if (current()) useSession.getState().teamAccessRemoved(); },
        onInvalidate: (event) => {
          if (!current()) return;
          if (event.resource === "calls" && event.id) useCall.getState().callsChanged(event.id);
          invalidate(event.resource);
        },
        onNotification: (notification) => {
          if (!current() || (notification.userId && notification.userId !== userId)) return;
          const replayed = !(Date.parse(notification.at) >= startedAt);
          if (!(replayed && Date.now() < replayQuietUntil)) invalidate("*");
          if (seen.has(notification.id)) return;
          seen.add(notification.id);
          if (seen.size > 500) seen.delete(seen.values().next().value as string);
          const fresh = Date.parse(notification.at) >= startedAt;
          // A new Express offer opens its own alert instead of a toast (gridgo-supplier#304).
          const alerting = fresh && notification.type === EXPRESS_OFFER_TYPE
            && useExpressAlert.getState().offerArrived(notification.orderId, useViewing.getState().orderId);
          const toasting = fresh && !alerting && shouldToast(notification, useViewing.getState(), useAlertsStore.getState().dismissed);
          if (toasting) {
            useToasts.getState().show({id:notification.id,title:presentAlertTitle(notification),body:presentAlertBody(notification),orderId:notification.orderId});
          }
          playProductionNudgeSting({ type: notification.type, id: notification.id, toasting });
        },
      });
    }
    if (foreground) start(true);
    const appState = AppState.addEventListener("change", (next) => {
      foreground = next === "active";
      if (!foreground) { live = false; handle?.close(); handle = null; }
      else start(false);
    });
    // Resilience for unsupported streams, network errors and unavailable native push.
    const fallback = setInterval(() => { if (foreground && !live && current()) invalidate("*"); }, 30_000);
    return () => {
      stopped = true; handle?.close(); appState.remove(); unsubscribe(); clearInterval(fallback);
      if (timer) clearTimeout(timer);
    };
  }, [enabled, userId, verification, held, acting]);
}
