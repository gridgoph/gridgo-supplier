import { useState } from "react";
import { Text, View } from "react-native";
import { router } from "expo-router";

import { DangerButton } from "@/components/DangerButton";
import { ExpressCountdown } from "@/components/ExpressCountdown";
import { FlowScreen } from "@/components/FlowScreen";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { NoteField } from "@/components/controls/NoteField";
import { OptionList } from "@/components/controls/OptionList";
import { recordReplacementResult } from "@/hooks/useReplacementResult";
import { liveGeneration } from "@/lib/live";
import * as api from "@/lib/api";
import { apiErrorCode, humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import { EXPRESS_DECLINE_REASONS, isAcceptFirstExpress, unpaidReplacementOutcome } from "@/lib/expressOrder";
import { HELD_REFUND, shopFailureRefund } from "@/lib/shopRecovery";
import { askConfirm } from "@/store/sheets";
import { isShopStaff, useSession } from "@/store/session";

const OTHER = "Other";
const OPTIONS = [...EXPRESS_DECLINE_REASONS, OTHER].map((label) => ({ value: label, label }));

type Props = { job: api.Order; reload: () => Promise<unknown> };

/**
 * "Can't do it" on an Express job (gridgo-supplier#269): one tap for the
 * reason, then a full refund for held payments or the usual Express routing.
 * Nothing goes on the shop's record, and the screen says so — a shop that
 * fears a penalty lets the clock run out instead, which is slower for the
 * client. The clock stays on screen: running out of time is also an answer.
 */
export function ExpressDeclineFlow({ job, reload }: Props) {
  // The Express switch is the Owner's; Staff are told who can turn it off.
  const staff = useSession((s) => isShopStaff(s.user));
  const [reason, setReason] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const refund = shopFailureRefund(job);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [outcome, setOutcome] = useState<"declined" | "refund" | "timed_out" | null>(null);

  const text = reason === OTHER ? other.trim() : reason;
  // Accept-first Express (gridgo-supplier#304): a minute to answer, nothing
  // paid yet, and a decline carries no warning — it only lowers the accept rate.
  const acceptFirst = isAcceptFirstExpress(job);

  const unpaidOutcome = unpaidReplacementOutcome(job);
  const declineLabel = refund ? "Decline job" : unpaidOutcome ? "Refuse offer" : "Send to another shop";

  async function decline() {
    if (!text) {
      setShowErrors(true);
      return;
    }
    const ok = Boolean(unpaidOutcome) || acceptFirst || await askConfirm({
      question: refund ? `Decline ${job.title}?` : "Send this job to another shop?",
      consequence: refund ?? "It goes to the next nearest shop now. The client pays the same.",
      confirmLabel: refund ? "Decline job" : "Send it",
      cancelLabel: "Keep it",
      destructive: true,
    });
    if (!ok) return;
    const generation = liveGeneration();
    setBusy(true);
    setError(null);
    try {
      await api.declineExpress(job.id, text);
      if (unpaidOutcome) recordReplacementResult(job.id, { title: "Offer refused", body: unpaidOutcome }, generation);
      setOutcome(refund ? "refund" : "declined");
    } catch (e) {
      if (apiErrorCode(e) === "shop_acceptance_expired") setOutcome("timed_out");
      else {
        setError(humanizeApiError(e, offlineMessage(refund ? "decline this job" : "send this job to another shop")));
        void reload();
      }
    } finally {
      setBusy(false);
    }
  }

  if (outcome) {
    const title = outcome === "timed_out" ? "Time's up" : unpaidOutcome ? "Offer refused" : "Sent to another shop";
    const record = acceptFirst ? "No warning. It only lowers your accept rate." : "Nothing goes on your record.";
    return (
      <FlowScreen
        loading={false}
        error={null}
        onRetry={() => void reload()}
        title={outcome === "refund" ? "Declined" : title}
        subject={job.title}
        lede={outcome === "refund"
          ? `${HELD_REFUND} ${record}`
          : unpaidOutcome ?? (outcome === "declined" ? record : "GRIDGO sent it to the next shop.")}
        footer={<PrimaryButton label="Back to To do" onPress={() => router.navigate("/(tabs)/home")} />}
      >
        <View />
      </FlowScreen>
    );
  }

  return (
    <FlowScreen
      loading={false}
      error={null}
      onRetry={() => void reload()}
      title="Why can't you take it?"
      lede={
        refund ?? unpaidOutcome ?? (acceptFirst
          ? "We'll send it to the next shop. The client hasn't paid yet."
          : "We'll send it to the next nearest shop. The client pays the same.")
      }
      subject={job.title}
      actionError={error}
      footer={
        <>
          <DangerButton label={busy ? "Sending…" : declineLabel} disabled={busy} onPress={() => void decline()} />
          <SecondaryButton label="Keep it" disabled={busy} onPress={() => router.back()} />
          <Text className="text-center text-caption text-text-muted" testID="express-decline-no-penalty">
            {acceptFirst
              ? "Saying no is OK. No warning; it only lowers your accept rate."
              : staff
              ? "Saying no is OK. It doesn't count against your shop. Busy all day? Ask the owner to turn Express off."
              : "Saying no is OK. It doesn't count against you. Busy all day? Turn Express off on your products."}
          </Text>
        </>
      }
    >
      <ExpressCountdown order={job} onExpire={() => setOutcome("timed_out")} />
      <View className="gap-2">
        <OptionList
          options={OPTIONS}
          value={reason}
          onChange={(value) => {
            setReason(value);
            setShowErrors(false);
          }}
          accessibilityLabel="Why you can't take it"
        />
        {reason === OTHER ? (
          <NoteField
            value={other}
            onChange={setOther}
            placeholder="Say why in a few words"
            accessibilityLabel="Your reason"
            maxLength={200}
          />
        ) : null}
        {showErrors && !text ? (
          <Text className="text-body text-error" accessibilityRole="alert">
            Pick a reason.
          </Text>
        ) : null}
      </View>
    </FlowScreen>
  );
}
