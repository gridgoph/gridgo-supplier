import { useEffect, useRef, useState } from "react";

import { discardPickedCopy } from "@/lib/pickFile";
import { sendDocument } from "@/lib/verification";
import type { DocumentKind, PickedDocument } from "@/store/signupDraft";

type PaperUpload =
  | { kind: "sending"; progress: number; picked: PickedDocument }
  | { kind: "failed"; message: string; picked: PickedDocument; needsReplacement?: boolean }
  | { kind: "sent"; at: string };

export function usePaperUploads<Paper extends DocumentKind>(onSent: () => void) {
  const [local, setLocal] = useState<Partial<Record<Paper, PaperUpload>>>({});
  const picks = useRef(new Map<Paper, PickedDocument>());
  const attempts = useRef(new Map<Paper, AbortController>());
  const mounted = useRef(true);

  useEffect(() => {
    const active = attempts.current;
    const held = picks.current;
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const attempt of active.values()) attempt.abort();
      active.clear();
      for (const picked of held.values()) void discardPickedCopy(picked);
      held.clear();
    };
  }, []);

  async function send(paper: Paper, picked: PickedDocument) {
    if (!mounted.current) {
      void discardPickedCopy(picked);
      return;
    }
    const previous = picks.current.get(paper);
    if (attempts.current.has(paper)) {
      if (picked !== previous) void discardPickedCopy(picked);
      return;
    }
    if (previous && picked !== previous) void discardPickedCopy(previous);
    picks.current.set(paper, picked);
    const attempt = new AbortController();
    attempts.current.set(paper, attempt);

    const sending = (progress: number) => setLocal((s) => ({ ...s, [paper]: { kind: "sending", picked, progress } }));
    sending(0);
    const result = await sendDocument(paper, picked, (progress) => {
      if (!attempt.signal.aborted && mounted.current) sending(progress);
    }, { signal: attempt.signal });
    if (attempts.current.get(paper) !== attempt) return;
    attempts.current.delete(paper);
    if (result.status === "saved") {
      picks.current.delete(paper);
      void discardPickedCopy(picked);
      setLocal((s) => ({ ...s, [paper]: { kind: "sent", at: new Date().toISOString() } }));
      onSent();
    } else {
      setLocal((s) => ({
        ...s,
        [paper]: {
          kind: "failed",
          picked,
          message: result.status === "failed" ? result.message : "GRIDGO is not taking papers in the app yet. Try again later.",
          needsReplacement: result.status === "failed" && result.needsReplacement,
        },
      }));
    }
  }

  function cancel(paper: Paper) {
    attempts.current.get(paper)?.abort();
  }

  return { local, send, cancel };
}
