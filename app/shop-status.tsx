import { Moon, Pause, TriangleAlert, Zap } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Pressable } from "@/components/Pressable";
import { router } from "expo-router";

import { ErrorNotice } from "@/components/ErrorNotice";
import { SegmentedControl } from "@/components/controls/SegmentedControl";
import { SwitchRow } from "@/components/controls/SwitchRow";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SectionHeader } from "@/components/SectionHeader";
import { SheetSurface } from "@/components/SheetSurface";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import {
  EXPRESS_NO_PRODUCT_NOTICE,
  EXPRESS_ON_NO_PRODUCT_SENTENCE,
  EXPRESS_ON_SWITCH_ONLY_SENTENCE,
  expressStepLine,
  takeExpressLabel,
  type ExpressReach,
} from "@/lib/expressReach";
import { expressSettingsHref } from "@/lib/express";
import {
  demandAlertsNote,
  expressStalled,
  isPaused,
  NIGHT_CHOICES,
  PAUSE_CHOICES,
  pauseLine,
  readDemandAlertLimits,
  statusSummaryRow,
  type DemandAlertLimits,
  type NightJobs,
  type ShopStatusPatch,
} from "@/lib/shopStatus";
import { pingsOff, type PingsOff } from "@/lib/push";
import { openNotificationSettings, usePush } from "@/store/push";
import { canRunShop, isShopStaff, useSession } from "@/store/session";
import { useExpressReach } from "@/store/expressReach";
import { STALE_STATUS_MESSAGE, useShopStatus } from "@/store/shopStatus";

/**
 * The status sheet (gridgo-supplier#267): what clients can send this shop right
 * now, changed in one place with one thumb.
 *
 * Opened from the status pill on To do and the chips under the shop's name on
 * My shop. It replaces the old Express pill that sent a shop to Products to
 * find a switch. Every control saves the moment it is touched — there is no
 * Save button to forget — and says what changed in a sentence under the
 * heading, so a shop knows it took without looking anywhere else.
 *
 * Staff see the same sheet with every control held still: they can tell a
 * client whether the shop is taking Express tonight, but the Owner decides.
 */
export default function ShopStatusSheet() {
  const colors = useThemeColors();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const staff = useSession((s) => isShopStaff(s.user));
  const status = useShopStatus((s) => s.status);
  const phase = useShopStatus((s) => s.phase);
  const loadError = useShopStatus((s) => s.error);
  const saving = useShopStatus((s) => s.saving);
  const load = useShopStatus((s) => s.load);
  const save = useShopStatus((s) => s.save);
  const [feedback, setFeedback] = useState<{ tone: "success" | "warning" | "error"; message: string } | null>(null);
  const [failedSave, setFailedSave] = useState<{ message: string; patch: ShopStatusPatch } | null>(null);
  const [pendingPatch, setPendingPatch] = useState<ShopStatusPatch | null>(null);
  const [alertLimits, setAlertLimits] = useState<DemandAlertLimits | null>(null);
  const runsShop = useSession((s) => canRunShop(s.user));
  const expressReach = useExpressReach((s) => s.reach);
  const pushSupported = usePush((s) => s.supported);
  const permission = usePush((s) => s.permission);
  const channel = usePush((s) => s.channel);
  const pingsOffReason = pingsOff({ supported: pushSupported, permission, channel });

  useEffect(() => {
    void load();
    if (runsShop) void useExpressReach.getState().load();
    let live = true;
    void api.getSettings().then(
      (settings) => {
        if (live) setAlertLimits(readDemandAlertLimits(settings));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [load, runsShop]);

  async function change(patch: ShopStatusPatch) {
    setFeedback(null);
    setFailedSave(null);
    setPendingPatch(patch);
    const outcome = await save(patch);
    setPendingPatch(null);
    if (!outcome.message) return;
    if (!outcome.ok) {
      if (outcome.message === STALE_STATUS_MESSAGE) {
        setFeedback({ tone: "error", message: outcome.message });
      } else {
        setFailedSave({ message: outcome.message, patch });
      }
      return;
    }
    // "Clients can send you Express documents" only once the products confirm it:
    // a save can land before the product read does (PR re-check 01).
    if (patch.expressEnabled === true) {
      const reach = useExpressReach.getState().reach.kind;
      if (reach === "no_product") {
        setFeedback({ tone: "warning", message: EXPRESS_ON_NO_PRODUCT_SENTENCE });
        return;
      }
      if (reach !== "taking") {
        setFeedback({ tone: "success", message: EXPRESS_ON_SWITCH_ONLY_SENTENCE });
        return;
      }
    }
    setFeedback({ tone: "success", message: outcome.message });
  }

  const locked = staff || saving || !status;
  const now = new Date();
  const paused = status ? isPaused(status, now) : false;
  const summary = status ? statusSummaryRow(status, now) : null;
  const hasNotifications = Boolean(
    status && (status.hasPrinterDemandPings || status.clientsWaitingNight !== null || status.nightKnocks !== null),
  );
  const chromeHeight =
    270 + (failedSave ? 120 : feedback ? 44 : 0) + (staff ? 28 : 0);
  const scrollMaxHeight = Math.max(
    200,
    Math.min(Math.round(height * 0.68), height - insets.top - insets.bottom - chromeHeight),
  );

  return (
    <SheetSurface
      title="Shop status"
      body={staff ? "Only the shop owner can change these." : undefined}
      footer={<SecondaryButton label="Done" onPress={() => router.back()} />}
    >
      {summary ? (
        <View
          className="mb-3 flex-row items-center justify-between gap-3 rounded-card border border-outline bg-surface-variant px-4 py-3"
          accessible
          accessibilityLabel={summary.detail ? `${summary.label} · ${summary.detail}` : summary.label}
          testID="shop-status-summary"
        >
          <View className="flex-row items-center gap-2.5">
            <View
              className={summary.open ? "h-2.5 w-2.5 rounded-pill bg-success" : "h-2.5 w-2.5 rounded-pill bg-text-muted"}
              aria-hidden
            />
            <Text className="text-body-lg font-medium text-text-primary">{summary.label}</Text>
          </View>
          {summary.detail ? (
            <Text className="shrink text-right text-body text-text-muted">{summary.detail}</Text>
          ) : null}
        </View>
      ) : null}

      {failedSave ? (
        <View className="mb-3" testID="shop-status-save-error">
          <ErrorNotice message={failedSave.message} onRetry={() => void change(failedSave.patch)} announce />
        </View>
      ) : feedback ? (
        <Text
          className={`mb-3 text-body ${FEEDBACK_TONE[feedback.tone]}`}
          accessibilityLiveRegion="polite"
          testID="shop-status-feedback"
        >
          {feedback.message}
        </Text>
      ) : null}

      {!status ? (
        <Text className="text-body text-text-secondary" accessibilityLiveRegion="polite">
          {phase === "not_open_yet"
            ? "GRIDGO is not taking shop status changes yet. Your hours still apply."
            : phase === "failed"
              ? (loadError ?? "Your shop status could not load.")
              : "Loading your shop status…"}
        </Text>
      ) : (
        <ScrollView
          style={{ maxHeight: scrollMaxHeight }}
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled
        >
          <View className="gap-1">
            <SettingRow icon={<Zap size={20} color={colors.textPrimary} aria-hidden />}>
              <SwitchRow
                label="Express jobs"
                hint="Documents printed in minutes"
                value={pendingPatch?.expressEnabled ?? status.expressEnabled}
                disabled={locked}
                onChange={(next) => void change({ expressEnabled: next })}
              />
              {expressStalled(status, expressReach) && expressReach.kind === "no_product" ? (
                <ExpressNoProductNotice listing={expressReach.listing} />
              ) : null}
            </SettingRow>

            <View className="gg-divider" />

            <SettingRow icon={<Moon size={20} color={colors.textPrimary} aria-hidden />}>
              <View className="gap-2 py-2">
                <Text className="text-body-lg text-text-primary">Night jobs</Text>
                <Text className="text-caption text-text-muted">
                  Express documents after closing time. Pickup only when riders are off duty.
                </Text>
                <SegmentedControl<NightJobs>
                  options={NIGHT_CHOICES}
                  value={pendingPatch?.nightJobs ?? status.nightJobs}
                  onChange={(next) => {
                    if (next !== status.nightJobs) void change({ nightJobs: next });
                  }}
                  accessibilityLabel="Night jobs until"
                  disabled={locked}
                />
              </View>
            </SettingRow>

            {hasNotifications ? (
              <>
                <View className="gg-divider" />

                <View className="gap-2 py-2" testID="shop-status-notifications">
                  <SectionHeader title="NOTIFICATIONS" />

                  {status.hasPrinterDemandPings ? (
                    <View className="rounded-card border border-outline bg-surface-variant px-3 py-1">
                      {staff ? (
                        <ReadOnlyNotificationRow
                          label="Tell me when clients are waiting"
                          hint="On by default. We ping you when clients near you want to print, even when you're closed."
                          value={status.printerDemandPings}
                          testID="notification-readonly-clients-waiting"
                        />
                      ) : (
                        <SwitchRow
                          label="Tell me when clients are waiting"
                          hint="On by default. We ping you when clients near you want to print, even when you're closed."
                          value={pendingPatch?.printerDemandPings ?? status.printerDemandPings}
                          disabled={locked}
                          onChange={(next) => void change({ printerDemandPings: next })}
                        />
                      )}
                    </View>
                  ) : null}

                  {status.clientsWaitingNight !== null ? (
                    <View className="rounded-card border border-outline bg-surface-variant px-3 py-1">
                      {staff ? (
                        <ReadOnlyNotificationRow
                          label="Night pings"
                          hint="Clients waiting after 9 PM."
                          value={status.clientsWaitingNight}
                          testID="notification-readonly-night-pings"
                        />
                      ) : (
                        <SwitchRow
                          label="Night pings"
                          hint="Clients waiting after 9 PM."
                          value={pendingPatch?.clientsWaitingNight ?? status.clientsWaitingNight}
                          disabled={locked}
                          onChange={(next) => void change({ clientsWaitingNight: next })}
                        />
                      )}
                    </View>
                  ) : null}

                  {status.nightKnocks !== null ? (
                    <View className="rounded-card border border-outline bg-surface-variant px-3 py-1">
                      {staff ? (
                        <ReadOnlyNotificationRow
                          label="Night knocks"
                          hint="Clients can knock after 9 PM."
                          value={status.nightKnocks}
                          testID="notification-readonly-night-knocks"
                        />
                      ) : (
                        <SwitchRow
                          label="Night knocks"
                          hint="Clients can knock after 9 PM."
                          value={pendingPatch?.nightKnocks ?? status.nightKnocks}
                          disabled={locked}
                          onChange={(next) => void change({ nightKnocks: next })}
                        />
                      )}
                    </View>
                  ) : null}

                  {status.hasPrinterDemandPings ? (
                    <View
                      className="rounded-card border border-outline-subtle bg-surface-variant px-3 py-2.5"
                      testID="demand-alerts-note"
                    >
                      <Text className="text-caption text-text-muted">{demandAlertsNote(alertLimits)}</Text>
                    </View>
                  ) : null}

                  {(status.printerDemandPings || status.nightKnocks === true) && pingsOffReason ? (
                    <PingsOffNote reason={pingsOffReason} />
                  ) : null}
                </View>
              </>
            ) : null}

            <View className="gg-divider" />

            <SettingRow icon={<Pause size={20} color={colors.textPrimary} aria-hidden />}>
              <View className="gap-2 py-2">
                <Text className="text-body-lg text-text-primary">Pause shop</Text>
                <Text className="text-caption text-text-muted" testID="pause-line">
                  {paused && status.pausedUntil
                    ? `${pauseLine(status.pausedUntil, now)}. Jobs you already have still finish.`
                    : "No new jobs for a while. Jobs you already have still finish."}
                </Text>
                {paused ? (
                  <PauseButton
                    label="Resume now"
                    disabled={locked}
                    onPress={() => void change({ pause: null })}
                  />
                ) : (
                  <View className="flex-row gap-2">
                    {PAUSE_CHOICES.map((choice) => (
                      <PauseButton
                        key={choice.value}
                        label={choice.label}
                        accessibilityLabel={`Pause for ${choice.label.toLowerCase()}`}
                        disabled={locked}
                        onPress={() => void change({ pause: choice.value })}
                      />
                    ))}
                  </View>
                )}
              </View>
            </SettingRow>
          </View>
        </ScrollView>
      )}
    </SheetSurface>
  );
}

/**
 * Express is on but no product takes it, so no Express job can arrive (UX
 * review S-02, top fix 1). The shop and product switches stay as they are;
 * this says so, and its one action opens the product's own Express switch.
 */
function ExpressNoProductNotice({ listing }: { listing: Extract<ExpressReach, { kind: "no_product" }>["listing"] }) {
  const colors = useThemeColors();
  return (
    <View className="mb-3 gap-3" testID="express-no-product">
      <View className="gg-panel flex-row items-start gap-3 border border-warning">
        <TriangleAlert size={18} color={colors.warning} aria-hidden style={{ marginTop: 2 }} />
        <View className="min-w-0 flex-1 gap-1">
          <Text className="text-body font-bold text-text-primary">{EXPRESS_NO_PRODUCT_NOTICE.title}</Text>
          <Text className="text-body text-text-secondary">
            {listing ? EXPRESS_NO_PRODUCT_NOTICE.body : `${EXPRESS_NO_PRODUCT_NOTICE.body} ${EXPRESS_NO_PRODUCT_NOTICE.noListing}`}
          </Text>
          {listing && expressStepLine(listing) ? (
            <Text className="text-body text-text-secondary">{expressStepLine(listing)}</Text>
          ) : null}
        </View>
      </View>
      {listing ? (
        <PrimaryButton label={takeExpressLabel(listing)} onPress={() => router.replace(expressSettingsHref(listing.id))} />
      ) : null}
    </View>
  );
}

/**
 * "Ping me" is on, but this phone has notifications off, so no ping can arrive
 * (UX review S-12). Turning them on goes through the explainer, which with the
 * Home card is the only place allowed to raise the system dialog; a blocked
 * phone goes to its own settings, the only place that can undo a refusal; and
 * a phone that allowed notifications but switched GRIDGO's channel off goes to
 * that channel's own settings.
 */
function PingsOffNote({ reason }: { reason: PingsOff }) {
  return (
    <View className="-mt-1 mb-2 flex-row flex-wrap items-center gap-x-2" testID="pings-off-note">
      <Text className="text-caption text-warning">
        {reason === "channel_off" ? "GRIDGO notifications are off on this phone" : "Notifications are off on this phone"}
      </Text>
      <Pressable
        onPress={() => {
          if (reason === "channel_off") {
            void usePush.getState().openChannelSettings();
            return;
          }
          if (reason === "blocked") {
            void openNotificationSettings();
            return;
          }
          router.replace("/push-prompt");
        }}
        accessibilityRole="button"
        accessibilityLabel="Turn on notifications on this phone"
        className="gg-touch justify-center"
        style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
      >
        <Text className="text-caption font-bold text-text-primary underline">Turn on</Text>
      </Pressable>
    </View>
  );
}

const FEEDBACK_TONE = { success: "text-success", warning: "text-warning", error: "text-error" } as const;

/** Plain read-only row for Staff: full contrast, no switch chrome, never looks tappable. */
function ReadOnlyNotificationRow({
  label,
  hint,
  value,
  testID,
}: {
  label: string;
  hint: string;
  value: boolean;
  testID: string;
}) {
  const stateWord = value ? "On" : "Off";
  return (
    <View
      className="flex-row items-center justify-between gap-3 py-2"
      accessible
      accessibilityLabel={`${label}: ${stateWord}`}
      testID={testID}
    >
      <View className="min-w-0 flex-1 gap-1">
        <Text className="text-body-lg text-text-primary">{label}</Text>
        <Text className="text-caption text-text-muted">{hint}</Text>
      </View>
      <Text className="text-body font-medium text-text-secondary">{stateWord}</Text>
    </View>
  );
}

function SettingRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <View className="flex-row gap-3">
      <View className="pt-3">{icon}</View>
      <View className="min-w-0 flex-1">{children}</View>
    </View>
  );
}

/** A pill-shaped action: charcoal outline, never yellow — the sheet has no primary. */
function PauseButton({
  label,
  accessibilityLabel,
  disabled,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      className={
        disabled
          ? "gg-touch gg-disabled items-center justify-center rounded-pill border border-outline bg-surface px-4"
          : "gg-touch items-center justify-center rounded-pill border border-accent bg-surface px-4"
      }
      style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
    >
      <Text className="text-button text-text-primary">{label}</Text>
    </Pressable>
  );
}
