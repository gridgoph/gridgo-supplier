import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { CountdownPill } from "@/components/express/CountdownPill";
import { ExpressArtwork } from "@/components/express/ExpressArtwork";
import { PrimaryButton } from "@/components/PrimaryButton";
import { SecondaryButton } from "@/components/SecondaryButton";
import { useServerNow } from "@/hooks/useNow";
import { askConfirm } from "@/store/sheets";
import { liveGeneration } from "@/lib/live";
import { paidReplacementResult, recordReplacementResult, refundLine } from "@/hooks/useReplacementResult";
import { getOrder, respondToFileReplacement, type Order } from "@/lib/api";
import { formatClockTime } from "@/lib/dates";
import { expressArtworkReads, fileReplacement, printChips, rangeLine } from "@/lib/expressOrder";
import { serverClockKnown, serverNow } from "@/lib/serverClock";
import { useToasts } from "@/store/toasts";

type Props = { job: Order; reload: () => Promise<unknown> };
type Review = NonNullable<NonNullable<ReturnType<typeof fileReplacement>>["pending"]>;
function refusalLine(job: Order) {
  return job.reviewData ? "GRIDGO records a simulated refund before the client can choose another shop."
    : refundLine;
}

/** The amount and the new file stay with the client; the shop learns only that work waits. */
export function holdLine(deadlineAt: string | null) {
  const by = deadlineAt ? formatClockTime(new Date(deadlineAt)) : null;
  return by ? `Do not print yet. The client is paying for a file change until ${by}. GRIDGO tells you what to print next.`
    : "Do not print yet. GRIDGO is checking the client's payment for a file change. It tells you what to print next.";
}

export function FileReplacementPanel({ job, reload }: Props) {
  const replacement = fileReplacement(job);
  if (!replacement) return null;
  if (replacement.pending && !replacement.locked) {
    return <ReviewPanel key={replacement.pending.id} job={job} reload={reload} review={replacement.pending} />;
  }
  const message = replacement.refundRequired ? `Do not print this job. ${refusalLine(job)}`
    : replacement.workHold ? holdLine(replacement.workHold.deadlineAt)
    : replacement.locked ? "Printing has started. The print file is locked."
    : replacement.answer === "accepted" ? "Replacement accepted. Use the new print file." : null;
  return message ? <Text accessibilityLiveRegion="polite" className="text-body font-medium text-text-primary">{message}</Text> : null;
}

function ReviewPanel({ job, reload, review }: Props & { review: Review }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const now = useServerNow(1000);
  const deadline = Date.parse(review.answerBy ?? "");
  const expired = serverClockKnown() && now.getTime() >= deadline;
  const read = expressArtworkReads(job).find((entry) => entry.fileId === review.print?.fileId);
  const settings = review.print ? [...printChips(review.print), rangeLine(review.print)].filter(Boolean).join(" · ") : "";
  const unit = review.unit === "page" || review.unit === "sheet" ? review.unit : "unit";

  async function respond(decision: "accept" | "decline") {
    if (pending.current || sent || (serverClockKnown() && serverNow().getTime() >= deadline)) return;
    pending.current = true;
    setBusy(true);
    setError("");
    const generation = liveGeneration();
    try {
      if (decision === "decline") {
        const confirmed = await askConfirm({
          question: "Refuse this replacement?", consequence: `Your shop will lose this job. ${refusalLine(job)}`,
          confirmLabel: "Refuse replacement", cancelLabel: "Keep reviewing", destructive: true,
        });
        if (!confirmed || generation !== liveGeneration()) return;
        const latest = fileReplacement(await getOrder(job.id));
        if (generation !== liveGeneration() || latest?.pending?.id !== review.id || latest.locked ||
            (serverClockKnown() && serverNow().getTime() >= Date.parse(latest.pending.answerBy ?? ""))) return;
      }
      const result = await respondToFileReplacement(job.id, review.id, decision);
      const outcome = fileReplacement({ orderType: job.orderType, expressOrder: result.expressOrder });
      if (generation !== liveGeneration()) return;
      setSent(true);
      if (outcome?.refundRequired) {
        recordReplacementResult(job.id, paidReplacementResult(outcome.answer === "timed_out"), generation);
        useToasts.getState().show({
          id: review.id,
          title: outcome.answer === "timed_out" ? "Review time is up" : "Replacement refused",
          body: refusalLine(job),
        });
      }
    } catch {
      setError("Could not confirm your answer. Check the current review before trying again.");
    } finally {
      try { if (mounted.current) await reload(); }
      finally { pending.current = false; setBusy(false); }
    }
  }

  return (
    <View className="gg-panel gap-3" accessibilityLiveRegion="polite">
      <Text className="text-h2 text-text-primary">Review replacement file</Text>
      {Number.isFinite(deadline) && review.answerBy ? (
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Text className="text-body font-medium text-text-primary">Answer by {formatClockTime(new Date(deadline))}</Text>
          <CountdownPill deadlineAt={review.answerBy} purpose="left to review" onExpire={() => void reload()} />
        </View>
      ) : null}
      {expired || sent ? (
        <Text className="text-body text-text-secondary">{expired ? "Review time is up." : "Answer received."} Refreshing this job…</Text>
      ) : (
        <>
          {review.oldCount != null && review.newCount != null ? (
            <Text className="text-body-lg font-medium text-text-primary">{review.oldCount} → {review.newCount} {unit}{review.newCount === 1 ? "" : "s"}</Text>
          ) : null}
          {settings ? <Text className="text-body text-text-secondary">{settings}</Text> : null}
          {read ? <ExpressArtwork key={read.fileId} read={read} label="Replacement file" previewOnly /> :
            <Text className="text-body text-text-secondary">The replacement preview is unavailable.</Text>}
          <Text className="text-body text-text-secondary">Accept to print the new file. Refusing or missing the deadline ends this job for your shop. {refusalLine(job)}</Text>
          <PrimaryButton label="Accept replacement" disabled={busy} onPress={() => void respond("accept")} />
          <SecondaryButton label="Refuse replacement" disabled={busy} onPress={() => void respond("decline")} />
        </>
      )}
      {error ? <Text accessibilityRole="alert" className="text-body text-error">{error}</Text> : null}
    </View>
  );
}
