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
import { ApiError, getOrder, respondToFileReplacement, type Order } from "@/lib/api";
import { formatClockTime } from "@/lib/dates";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import { expressArtworkReads, fileReplacement, printChips, rangeLine } from "@/lib/expressOrder";
import { serverClockKnown, serverNow } from "@/lib/serverClock";
import { useToasts } from "@/store/toasts";

type Props = { job: Order; reload: () => Promise<unknown>; inCard?: boolean };
type Review = NonNullable<NonNullable<ReturnType<typeof fileReplacement>>["pending"]>;
function refusalLine(job: Order) {
  return job.reviewData ? "GRIDGO records a simulated refund before the client can choose another shop."
    : refundLine;
}

/** The amount and the new file stay with the client; the shop learns only that work waits. */
export function holdLine(deadlineAt: string | null) {
  const by = deadlineAt ? formatClockTime(new Date(deadlineAt), { seconds: false }) : null;
  return by ? `Do not print yet. The client is paying for a file change until ${by}. GRIDGO tells you what to print next.`
    : "Do not print yet. GRIDGO is checking the client's payment for a file change. It tells you what to print next.";
}

export function FileReplacementPanel({ job, reload, inCard = false }: Props) {
  const replacement = fileReplacement(job);
  if (!replacement) return null;
  if (replacement.pending && !replacement.locked) {
    return <ReviewPanel key={replacement.pending.id} job={job} reload={reload} review={replacement.pending} inCard={inCard} />;
  }
  const message = replacement.refundRequired ? `Do not print this job. ${refusalLine(job)}`
    : replacement.workHold ? holdLine(replacement.workHold.deadlineAt)
    : replacement.locked && (replacement.answer || replacement.resend) ? "Printing has started. The print file is locked."
    : replacement.answer === "accepted" ? "Replacement accepted. Use the new print file." : null;
  return message ? <Text accessibilityLiveRegion="polite" className="text-body font-medium text-text-primary">{message}</Text> : null;
}

function ReviewPanel({ job, reload, review, inCard }: Props & { review: Review }) {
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
  const unit = review.unit === "page" || review.unit === "sheet" ? review.unit : "unit";
  const counted = review.oldCount != null && review.newCount != null;
  // The change line already says the count; the chips say how to print it.
  const chips = review.print ? printChips(review.print).slice(counted && review.print.pages != null ? 1 : 0) : [];
  const settings = review.print ? [...chips, rangeLine(review.print)].filter(Boolean).join(" · ") : "";
  const answerBy = Number.isFinite(deadline) ? formatClockTime(new Date(deadline), { seconds: false }) : null;
  // The countdown only hides the controls. The job has left only when GRIDGO says so: its timeout
  // outcome, or a read it now refuses. An Accept still in flight speaks for itself.
  const expiryChecked = useRef(false);
  useEffect(() => {
    if (!expired || sent || pending.current || expiryChecked.current) return;
    expiryChecked.current = true;
    const generation = liveGeneration();
    const left = () => {
      if (generation === liveGeneration() && !pending.current) useToasts.getState().show({ id: `${review.id}:expired`,
        title: "Review time is up", body: "This job left your list. Do not print it." });
    };
    getOrder(job.id).then((order) => {
      const now = fileReplacement(order);
      if (now?.answer === "timed_out" && now.refundRequired) left();
    }).catch((e: unknown) => {
      if (e instanceof ApiError && (e.status === 403 || e.status === 404)) left();
    });
  }, [expired, sent, job.id, review.id]);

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
    } catch (e) {
      const base = humanizeApiError(e, offlineMessage(decision === "accept" ? "accept the new file" : "refuse the new file"));
      setError(answerBy ? `${base} Answer by ${answerBy}.` : base);
    } finally {
      try { if (mounted.current) await reload(); }
      finally { pending.current = false; setBusy(false); }
    }
  }

  return (
    <View className={inCard ? "gap-3" : "gg-panel gap-3"} accessibilityLiveRegion="polite">
      <Text className={inCard ? "text-h3 text-text-primary" : "text-h2 text-text-primary"}>The client sent a new file</Text>
      {answerBy && review.answerBy ? (
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Text className="text-body font-medium text-text-primary">Answer by {answerBy}</Text>
          <CountdownPill deadlineAt={review.answerBy} purpose="left to review" onExpire={() => void reload()} />
        </View>
      ) : null}
      {expired || sent ? (
        <Text className="text-body text-text-secondary">{expired ? "Review time is up." : "Answer received."} Refreshing this job…</Text>
      ) : (
        <>
          {counted ? (
            <Text className="text-body-lg font-medium text-text-primary">{review.oldCount} → {review.newCount} {unit}{review.newCount === 1 ? "" : "s"}</Text>
          ) : null}
          {settings ? <Text className="text-body text-text-secondary">{settings}</Text> : null}
          {read ? <ExpressArtwork key={read.fileId} read={read} label="New file" /> :
            <Text className="text-body text-text-secondary">The preview is unavailable.</Text>}
          <Text className="text-body text-text-secondary">Accept to print the new file. If you refuse or time runs out, the job leaves your shop.</Text>
          {error ? <Text accessibilityRole="alert" className="text-body font-medium text-error">{error}</Text> : null}
          <PrimaryButton label="Accept replacement" disabled={busy} onPress={() => void respond("accept")} />
          <SecondaryButton label="Refuse replacement" disabled={busy} onPress={() => void respond("decline")} />
        </>
      )}
    </View>
  );
}
