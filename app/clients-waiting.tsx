import { useCallback, useMemo, useRef, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FileText, Info, Ruler } from "lucide-react-native";

import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SkeletonBlock, SkeletonList } from "@/components/Skeleton";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { useReadVersion } from "@/hooks/useReadVersion";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import { humanizeApiError, isRouteNotOpen, offlineMessage } from "@/lib/apiErrors";
import {
  CLIENTS_WAITING_EMPTY_BODY,
  CLIENTS_WAITING_EMPTY_TITLE,
  CLIENTS_WAITING_NOTE,
  CLIENTS_WAITING_STAFF_BUTTON,
  formatWaitingDistance,
  formatWaitingNeeded,
  normalizeClientsWaiting,
  openForChoicesForStatus,
  waitingHeadline,
  waitingJobSpecs,
  waitingJobTitle,
  waitingSubline,
  type ClientsWaitingSnapshot,
  type OpenForChoice,
  type WaitingClient,
} from "@/lib/clientsWaiting";
import { invalidate } from "@/lib/live";
import { isShopStaff, useSession } from "@/store/session";
import { useShopStatus } from "@/store/shopStatus";
import { useToasts } from "@/store/toasts";

/**
 * Clients waiting (api#583, piece A2; report 4216B944 screen 6).
 *
 * Opened from a `printer_demand` version 3 push or its in-app alert. Shows the
 * waiting Express print jobs near this closed shop — job facts and rounded
 * distance only, never a client name — and lets the Owner open for 1 hour,
 * 3 hours or the rest of the day in one tap. Staff can read the list, while
 * the main button explains only the owner can open the shop.
 *
 * Refreshes on focus, pull-to-refresh, and the existing notifications stream
 * (`useLiveRefresh`); never polls. If `clientsWaiting` is off or the server
 * answers 404, leaves immediately.
 */
export default function ClientsWaitingScreen() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const staff = useSession((s) => isShopStaff(s.user));
  const shopStatus = useShopStatus((s) => s.status);
  const saving = useShopStatus((s) => s.saving);

  const [snapshot, setSnapshot] = useState<ClientsWaitingSnapshot | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [choice, setChoice] = useState<OpenForChoice>(60);
  const leaving = useRef(false);

  const openChoices = useMemo(() => openForChoicesForStatus(shopStatus), [shopStatus]);
  const selectedChoice: OpenForChoice = openChoices.some((option) => option.value === choice)
    ? choice
    : (openChoices[0]?.value ?? 60);

  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/home");
  }, []);

  const nextRead = useReadVersion();
  const reload = useCallback(
    async (silent = false) => {
      const current = nextRead();
      if (!silent) setLoading(true);
      try {
        const parsed = normalizeClientsWaiting(await api.getClientsWaiting());
        if (!current()) return;
        if (!parsed) {
          setLoadError("Could not read who is waiting right now. Try again.");
          return;
        }
        setSnapshot(parsed);
        setLoaded(true);
        setLoadError(null);
      } catch (error) {
        if (!current()) return;
        if (isRouteNotOpen(error)) {
          leave();
          return;
        }
        setLoadError(humanizeApiError(error, offlineMessage("load clients waiting")));
      } finally {
        if (current() && !silent) setLoading(false);
      }
    },
    [leave, nextRead],
  );

  useFocusEffect(
    useCallback(() => {
      void reload(false);
      if (!staff && !useShopStatus.getState().status) {
        void useShopStatus.getState().load();
      }
    }, [reload, staff]),
  );

  useLiveRefresh(["notifications", "availability"], () => reload(true));

  const { refreshing, onRefresh } = usePullToRefresh(() => reload(false));

  async function openNow() {
    if (staff || saving) return;
    setSaveError(null);
    if (!useShopStatus.getState().status) {
      await useShopStatus.getState().load();
    }
    if (!useShopStatus.getState().status) {
      setSaveError(useShopStatus.getState().error ?? offlineMessage("open your shop"));
      return;
    }
    const outcome = await useShopStatus.getState().save({ openFor: selectedChoice });
    if (outcome.ok) {
      invalidate("*");
      useToasts.getState().show({
        id: "clients-waiting-opened",
        title: "Your shop is open",
        body: outcome.message,
      });
      if (typeof router.dismissTo === "function" && router.canGoBack()) {
        router.dismissTo("/(tabs)/home");
      } else {
        router.replace("/(tabs)/home");
      }
      return;
    }
    setSaveError(outcome.message || "Could not open your shop. Try again.");
  }

  const firstLoad = loading && !loaded;
  const clients = snapshot?.clients ?? [];
  const hasClients = loaded && clients.length > 0;
  const closed = snapshot?.closed === true;

  return (
    <View className="gg-screen" style={{ paddingBottom: insets.bottom + 16 }} testID="clients-waiting-screen">
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 px-4 pt-4 pb-6"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textMuted} />
        }
      >
        {firstLoad ? (
          <View className="gap-4" testID="clients-waiting-loading">
            <SkeletonBlock className="h-24 w-full rounded-card" />
            <SkeletonList label="Loading clients waiting" count={3} variant="row" />
          </View>
        ) : loadError && !loaded ? (
          <View testID="clients-waiting-error">
            <EmptyState
              title="Could not load clients waiting"
              body={loadError}
              actionLabel="Try again"
              onAction={() => void reload(false)}
              secondaryLabel="Not today"
              onSecondary={leave}
            />
          </View>
        ) : loaded && !clients.length ? (
          <View testID="clients-waiting-empty">
            <EmptyState
              title={CLIENTS_WAITING_EMPTY_TITLE}
              body={CLIENTS_WAITING_EMPTY_BODY}
              actionLabel="Back to Jobs"
              onAction={leave}
            />
          </View>
        ) : snapshot ? (
          <>
            {loadError ? <ErrorNotice message={loadError} onRetry={() => void reload(false)} /> : null}

            <View
              className="flex-row items-center gap-3.5 rounded-card border border-action-yellow bg-action-yellow-soft px-4 py-4"
              testID="clients-waiting-summary"
            >
              <Text
                className="text-display font-bold text-text-primary"
                style={{ fontVariant: ["tabular-nums"] }}
                testID="clients-waiting-count"
              >
                {String(snapshot.count)}
              </Text>
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-body-lg font-bold text-text-primary">{waitingHeadline(snapshot.count)}</Text>
                <Text className="text-body text-text-secondary">{waitingSubline(closed)}</Text>
              </View>
            </View>

            <View className="gap-2.5" testID="clients-waiting-list">
              {clients.map((client, index) => (
                <WaitingJobRow
                  key={`${client.productType}-${client.paper}-${client.quantity}-${client.distanceMeters}-${index}`}
                  client={client}
                />
              ))}
            </View>

            <Text className="text-caption text-text-muted" testID="clients-waiting-note">
              {CLIENTS_WAITING_NOTE}
            </Text>

            {closed && !staff ? (
              <View className="gap-2.5 pt-1" testID="clients-waiting-open-for">
                <Text className="text-body font-bold text-text-primary">Open for</Text>
                <View
                  className="flex-row flex-wrap gap-2"
                  accessibilityRole="radiogroup"
                  accessibilityLabel="Open for"
                >
                  {openChoices.map((option) => {
                    const selected = selectedChoice === option.value;
                    return (
                      <Pressable
                        key={String(option.value)}
                        onPress={() => {
                          setChoice(option.value);
                          setSaveError(null);
                        }}
                        disabled={saving}
                        accessibilityRole="radio"
                        accessibilityLabel={`Open for ${option.label}`}
                        accessibilityState={{ selected, disabled: saving }}
                        className={[
                          "gg-touch items-center justify-center rounded-pill px-4",
                          selected
                            ? "bg-action-yellow"
                            : "border border-outline bg-surface",
                          saving ? "gg-disabled" : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        testID={`clients-waiting-chip-${option.value}`}
                      >
                        <Text
                          className={
                            selected
                              ? "text-body font-bold text-action-yellow-on"
                              : "text-body text-text-primary"
                          }
                        >
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      {hasClients ? (
        <View className="gap-2 border-t border-outline-subtle bg-canvas px-4 pt-3">
          {saveError ? (
            <View testID="clients-waiting-save-error">
              <ErrorNotice message={saveError} announce />
            </View>
          ) : null}
          {closed ? (
            <>
              {staff ? (
                <View
                  className="flex-row items-center justify-center gap-2 py-2"
                  testID="clients-waiting-staff-note"
                >
                  <Info size={16} color={colors.textMuted} strokeWidth={2} aria-hidden />
                  <Text className="text-body text-text-muted">{CLIENTS_WAITING_STAFF_BUTTON}</Text>
                </View>
              ) : (
                <PrimaryButton
                  label={saving ? "Opening…" : "Open now and take jobs"}
                  hint={saving ? undefined : "Bukas na"}
                  disabled={saving}
                  onPress={() => void openNow()}
                  testID="clients-waiting-open"
                />
              )}
              <Pressable
                onPress={leave}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel="Not today"
                accessibilityState={{ disabled: saving }}
                className={
                  saving
                    ? "gg-touch gg-disabled items-center justify-center"
                    : "gg-touch items-center justify-center"
                }
                style={({ pressed }) => (pressed ? { opacity: 0.6 } : undefined)}
                testID="clients-waiting-not-today"
              >
                <Text className="text-button text-text-secondary">Not today</Text>
              </Pressable>
            </>
          ) : (
            <PrimaryButton label="Back to Jobs" onPress={leave} testID="clients-waiting-back" />
          )}
        </View>
      ) : null}
    </View>
  );
}

function WaitingJobRow({ client }: { client: WaitingClient }) {
  const colors = useThemeColors();
  const isPlans = client.productType === "plans";
  return (
    <View
      className="flex-row items-center gap-3 rounded-card border border-outline bg-surface px-4 py-3.5"
      testID="clients-waiting-row"
    >
      <View className="h-11 w-11 items-center justify-center rounded-field bg-surface-variant" aria-hidden>
        {isPlans ? (
          <Ruler size={20} color={colors.textPrimary} strokeWidth={2} />
        ) : (
          <FileText size={20} color={colors.textPrimary} strokeWidth={2} />
        )}
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text className="text-body-lg font-bold text-text-primary" numberOfLines={1}>
          {waitingJobTitle(client)}
        </Text>
        <Text className="text-body text-text-secondary" numberOfLines={1}>
          {waitingJobSpecs(client)}
        </Text>
      </View>
      <View className="items-end gap-0.5">
        <Text
          className="text-body font-bold text-text-primary"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {formatWaitingDistance(client.distanceMeters)}
        </Text>
        <Text className="text-caption font-medium text-brand">
          {formatWaitingNeeded(client.needed)}
        </Text>
      </View>
    </View>
  );
}
