import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FileText } from "lucide-react-native";

import { ErrorNotice } from "@/components/ErrorNotice";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SkeletonBlock } from "@/components/Skeleton";
import { useKnock } from "@/hooks/useKnock";
import { useNow } from "@/hooks/useNow";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import { knockAnswerError } from "@/lib/apiErrors";
import { expressAlertHref } from "@/lib/expressAlert";
import { invalidate } from "@/lib/live";
import { knockNote, knockOutcome, knockRows, knockState, minutesLeft, type KnockState } from "@/lib/knock";

/**
 * "Can you take this job?" — a knock from a client while the shop is closed
 * (api#583, the CEO's screen 4). The job's facts and the shop's own list
 * price, never who the client is: their name and file show once the shop
 * says yes. Yes opens the normal Express minute for this shop only
 * (`app/express-offer.tsx`); Not today tells the client, charges nothing and
 * is never a missed job, so it asks nothing first.
 *
 * The minutes left run on the phone clock from `expiresAt`. GRIDGO is read
 * again only when a push or the notifications stream says something changed:
 * a teammate answered, the client found another shop, or time ran out.
 */
export default function KnockScreen() {
  const params = useLocalSearchParams<{ id?: string; said?: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const { knock, setKnock, loading, missing, error, reload } = useKnock(id || undefined);
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refused, setRefused] = useState<KnockState | null>(null);
  const [saidNotToday, setSaidNotToday] = useState(params.said === "not_today");
  const now = useNow(knock?.status === "waiting" ? 15_000 : null);

  const state: KnockState = refused ?? (missing ? "closed" : knockState(knock, now));
  const outcome = knock || missing ? knockOutcome(state, knock, saidNotToday) : null;
  const waiting = state === "waiting" && Boolean(knock);

  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/home");
  };

  async function accept() {
    if (!knock || busy) return;
    setBusy("accept");
    setActionError(null);
    try {
      const { orderId } = await api.acceptKnock(knock.id);
      // Only what Yes changed: the knock's notices and the new order.
      invalidate("notifications");
      invalidate("orders");
      // The usual Express minute, for this shop only.
      router.replace(expressAlertHref(orderId) as Href);
    } catch (e) {
      const answer = knockAnswerError(e, "accept");
      if (answer.state) setRefused(answer.state);
      setActionError(answer.message);
      void reload();
    } finally {
      setBusy(null);
    }
  }

  async function decline() {
    if (!knock || busy) return;
    setBusy("decline");
    setActionError(null);
    try {
      setKnock(await api.declineKnock(knock.id));
      setSaidNotToday(true);
      invalidate("notifications");
    } catch (e) {
      const answer = knockAnswerError(e, "decline");
      if (answer.state) setRefused(answer.state);
      setActionError(answer.message);
      void reload();
    } finally {
      setBusy(null);
    }
  }

  const orderId = state === "accepted" ? knock?.orderId : undefined;

  return (
    <View className="flex-1 bg-canvas" style={{ paddingBottom: insets.bottom + 16 }} testID="knock-screen">
      <ScrollView className="flex-1" contentContainerClassName="gap-4 px-4 pt-4 pb-4" showsVerticalScrollIndicator={false}>
        <View className="flex-row items-center gap-3">
          <View className="h-12 w-12 items-center justify-center rounded-card bg-surface-variant" aria-hidden>
            <FileText size={24} color={colors.textPrimary} strokeWidth={2} />
          </View>
          <View className="min-w-0 flex-1">
            <Text className="text-h2 font-bold text-text-primary" accessibilityRole="header">
              Can you take this job?
            </Text>
            <Text className="text-body text-text-secondary">You&apos;re closed. The client asked you directly.</Text>
          </View>
        </View>

        {!knock && loading ? (
          <SkeletonBlock className="h-56 w-full rounded-card" />
        ) : !knock && !missing ? (
          <ErrorNotice message={error ?? "Could not open this knock."} onRetry={() => void reload()} />
        ) : knock ? (
          <View className="rounded-card border border-outline bg-surface px-4" testID="knock-rows">
            {knockRows(knock).map((row, index) => (
              <View
                key={row.key}
                className={
                  index === 0
                    ? "min-h-12 flex-row items-center gap-3 py-3"
                    : "min-h-12 flex-row items-center gap-3 border-t border-outline-subtle py-3"
                }
                testID={`knock-row-${row.key}`}
              >
                <Text className="text-body text-text-secondary">{row.label}</Text>
                <Text className="min-w-0 flex-1 text-right text-body-lg font-bold text-text-primary">{row.value}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {waiting && knock ? (
          <Text className="text-body text-text-muted" accessibilityLiveRegion="polite" testID="knock-note">
            {knockNote(minutesLeft(knock, now))}
          </Text>
        ) : null}

        {outcome ? (
          <View className="gg-card gap-1" accessibilityLiveRegion="polite" testID="knock-outcome">
            <Text className="text-h3 text-text-primary">{outcome.title}</Text>
            <Text className="text-body text-text-secondary">{outcome.line}</Text>
          </View>
        ) : null}

        {actionError ? (
          <Text className="text-body text-error" accessibilityRole="alert" testID="knock-error">
            {actionError}
          </Text>
        ) : null}
        {/* One message at a time: a failed answer already says what went wrong. */}
        {knock && error && waiting && !actionError ? <ErrorNotice message={error} onRetry={() => void reload()} /> : null}
      </ScrollView>

      <View className="gap-3 px-4 pt-3">
        {waiting ? (
          <>
            <PrimaryButton
              label={busy === "accept" ? "Opening…" : "Yes, I'll take it"}
              hint="Opens the job for you only"
              disabled={busy != null}
              onPress={() => void accept()}
              testID="knock-yes"
            />
            <SecondaryButton
              label={busy === "decline" ? "Sending…" : "Not today"}
              disabled={busy != null}
              onPress={() => void decline()}
              testID="knock-not-today"
            />
          </>
        ) : orderId ? (
          <PrimaryButton label="See the job" onPress={() => router.replace(expressAlertHref(orderId) as Href)} testID="knock-see-order" />
        ) : knock || missing ? (
          <SecondaryButton label="Back to Jobs" onPress={leave} testID="knock-back" />
        ) : null}
      </View>
    </View>
  );
}
