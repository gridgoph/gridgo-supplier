import { useState } from "react";
import { Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";

import { DangerButton } from "@/components/DangerButton";
import { FlowScreen } from "@/components/FlowScreen";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SchedulingNotice } from "@/components/SchedulingNotice";
import { SecondaryButton } from "@/components/SecondaryButton";
import { FieldShell } from "@/components/controls/FieldShell";
import { NoteField } from "@/components/controls/NoteField";
import { OptionList } from "@/components/controls/OptionList";
import {
  DECLINE_REASONS,
  declineTimelineNote,
  findDeclineReason,
  type DeclineReasonId,
} from "@/lib/decline";
import * as api from "@/lib/api";
import { performanceHref } from "@/lib/performance";
import { isTightBeforeAccepting, TIGHT_DECLINE_NO_PENALTY } from "@/lib/scheduling";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import { useJob } from "@/hooks/useJob";
import { useReplacementResult } from "@/hooks/useReplacementResult";
import { ReplacementResultScreen } from "@/components/express/ReplacementResultScreen";
import { useLastExpressJob } from "@/hooks/useLastExpressJob";
import { shopFailureRefund } from "@/lib/shopRecovery";
import { askConfirm } from "@/store/sheets";
import { ExpressDeclineFlow } from "@/components/express/ExpressDeclineFlow";
import { isExpressDocumentOrder } from "@/lib/expressOrder";

/**
 * Declining cannot be undone by the shop, so it asks for a reason, states the
 * consequence twice, and confirms with the job named. Nothing on this screen is
 * yellow — the reward colour does not belong on a step the shop loses work by
 * taking.
 */
export default function DeclineJobScreen() {
  // `reason` arrives from the accept screen's "Not possible?" link, already chosen.
  const { id, reason: preset } = useLocalSearchParams<{ id: string; reason?: string }>();
  const { job: live, revoked, loading, error, reload } = useJob(id);
  // A declined Express order leaves this shop at once; keep it for the outcome.
  const job = useLastExpressJob(live);
  const replacementResult = useReplacementResult(id, live, revoked);
  const refund = shopFailureRefund(job);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [reason, setReason] = useState<DeclineReasonId | null>(findDeclineReason(preset ?? null)?.id ?? null);
  const [detail, setDetail] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [declined, setDeclined] = useState<{ tight: boolean; refund: string | null } | null>(null);
  const tight = declined?.tight ?? isTightBeforeAccepting(job);
  const clientOutcome = refund ?? "GRIDGO offers the client another vetted shop or a full refund.";

  async function decline() {
    if (!job || !reason) {
      setShowErrors(true);
      return;
    }
    const record = tight
      ? "With a tight deadline and your reason, it does not count against your shop."
      : "This decline goes on your shop's record.";
    const confirmed = await askConfirm({
      question: `Decline ${job.title}?`,
      consequence: refund
        ? `${refund} ${record} You will not be offered this job again.`
        : tight
          ? `It goes back to GRIDGO now and your shop will not be offered it again. ${record}`
          : "It goes back to GRIDGO now and on your shop's record, and your shop will not be offered it again.",
      confirmLabel: "Decline job",
      cancelLabel: "Keep this job",
      destructive: true,
    });
    if (!confirmed) return;

    setBusy(true);
    setActionError(null);
    try {
      // The reason is required; GRIDGO keeps it on the shop's record.
      await api.declineJob(job.id, declineTimelineNote(reason, detail), reason);
      setDeclined({ tight, refund });
    } catch (e) {
      setActionError(humanizeApiError(e, offlineMessage("decline this job")));
    } finally {
      setBusy(false);
    }
  }

  if (replacementResult) return <ReplacementResultScreen {...replacementResult} />;

  // Express has its own reasons and confirmation.
  if (job && isExpressDocumentOrder(job) && !declined) {
    return <ExpressDeclineFlow job={job} reload={reload} />;
  }

  if (declined) {
    return (
      <FlowScreen
        loading={false}
        error={null}
        onRetry={() => void reload()}
        title="Declined"
        subject={job?.title}
        lede={declined.refund ?? "GRIDGO has the job back and is offering the client another vetted shop or a full refund."}
        footer={
          <>
            <PrimaryButton
              label="Back to jobs"
              onPress={() => router.navigate("/(tabs)/jobs")}
            />
            <SecondaryButton label="See your performance" onPress={() => router.push(performanceHref())} />
          </>
        }
      >
        <View className="gg-panel gap-1">
          <Text className="text-body font-medium text-text-primary">
            Your reason went with it
          </Text>
          <Text className="text-body text-text-secondary">
            {tight
              ? "It was a tight deadline, so it does not count against your shop during the pilot. No money is taken for declining."
              : "It is on your shop's record as passed on, with your reason. No money is taken for declining."}
          </Text>
        </View>
      </FlowScreen>
    );
  }

  return (
    <FlowScreen
      loading={loading && !job}
      error={job ? null : error}
      onRetry={() => void reload()}
      title="Decline this job"
      subject={job?.title}
      lede={refund
        ? `${refund} You will not be offered this job again.`
        : "The job goes back to GRIDGO, which offers the client another vetted shop or a full refund. It will not be offered to you again."}
      actionError={actionError}
      footer={
        <>
          <DangerButton
            label={busy ? "Declining…" : "Decline job"}
            disabled={busy}
            onPress={() => void decline()}
          />
          <SecondaryButton
            label="Keep this job"
            disabled={busy}
            onPress={() => router.back()}
          />
        </>
      }
    >
      {job ? <SchedulingNotice order={job} compact /> : null}

      <FieldShell
        label="Why are you declining?"
        hint="Operations reads this on your shop's record."
        error={showErrors && !reason ? "Pick the reason that fits closest." : null}
      >
        <OptionList
          options={DECLINE_REASONS.map((r) => ({ value: r.id, label: r.label }))}
          value={reason}
          onChange={(value) => {
            setReason(value);
            setShowErrors(false);
          }}
          accessibilityLabel="Reason for declining"
        />
      </FieldShell>

      <FieldShell
        label="Anything Operations should know (optional)"
        hint="Your own words — for example, which press is down or when you free up."
      >
        <NoteField
          value={detail}
          onChange={setDetail}
          placeholder="Large-format press is down until Thursday."
          accessibilityLabel="Extra detail for Operations"
        />
      </FieldShell>

      <View className="gg-panel gap-1">
        <Text className="text-body font-medium text-text-primary">
          What happens after you decline
        </Text>
        <Text className="text-body text-text-secondary">
          {clientOutcome}{" "}
          {tight
            ? `${TIGHT_DECLINE_NO_PENALTY} No money is taken for it.`
            : "Your decline goes on your shop's record with your reason, beside your late jobs. No money is taken for it. Three declines within 30 days bring a warning on your Performance page."}
        </Text>
      </View>
    </FlowScreen>
  );
}
