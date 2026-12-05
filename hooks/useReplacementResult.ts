import { useEffect, useState } from "react";
import { create } from "zustand";

import { listNotifications, type Order } from "@/lib/api";
import { unpaidReplacementOutcome } from "@/lib/expressOrder";
import { liveGeneration, subscribeLiveGeneration } from "@/lib/live";
import { serverNow } from "@/lib/serverClock";

type Result = { title: string; body: string };
export const refundLine = "GRIDGO settles the refund before the client can choose another shop.";
export function paidReplacementResult(timedOut: boolean): Result {
  return { title: timedOut ? "Review time is up" : "Replacement refused", body: `Do not print this job. ${refundLine}` };
}

const useResults = create<{ byOrder: Record<string, Result> }>(() => ({ byOrder: {} }));
subscribeLiveGeneration(() => useResults.setState({ byOrder: {} }));

/** Only retain the outcome. The next order read can revoke every file and action. */
export function recordReplacementResult(id: string, result: Result, generation: number) {
  if (generation === liveGeneration()) {
    useResults.setState(({ byOrder }) => ({ byOrder: { ...byOrder, [id]: result } }));
  }
}

export function useReplacementResult(id: string | undefined, job: Order | null, revoked: boolean) {
  const generation = liveGeneration();
  const result = useResults((s) => id ? s.byOrder[id] : undefined);
  const [offer, setOffer] = useState<{ id: string; generation: number; body: string; deadline: string } | null>(null);
  // The outcome names the job, even after the read that would carry its title is refused.
  const [named, setNamed] = useState<{ id: string; title: string } | null>(null);
  if (id && job?.title && (named?.id !== id || named.title !== job.title)) setNamed({ id, title: job.title });
  const naming = id ? { id, subject: named?.id === id ? named.title : undefined } : {};
  const body = job && unpaidReplacementOutcome(job);
  const deadline = job?.shopAcceptance?.deadlineAt;
  if (body && id && deadline && (offer?.id !== id || offer.generation !== generation || offer.deadline !== deadline)) {
    setOffer({ id, body, generation, deadline });
  }
  if (offer && job && !body) setOffer(null);
  // A paid review may expire on another device or while this screen is closed.
  useEffect(() => {
    if (!id || !revoked || result) return;
    let active = true;
    void listNotifications().then((notices) => {
      const notice = notices.find((n) => n.orderId === id &&
        (n.type === "express_file_replacement_declined" || n.type === "express_file_replacement_timed_out"));
      if (active && notice) recordReplacementResult(id, paidReplacementResult(notice.type?.endsWith("_timed_out") === true), generation);
    }).catch(() => {});
    return () => { active = false; };
  }, [id, generation, revoked, result]);
  if (result) return { ...result, ...naming };
  // Without a Date header, serverNow() is the phone's own clock: still the best guess at expiry.
  if (revoked && offer?.id === id && offer && offer.generation === generation &&
      serverNow().getTime() >= Date.parse(offer.deadline)) {
    return { title: "Offer closed", body: offer.body, ...naming };
  }
  return null;
}
