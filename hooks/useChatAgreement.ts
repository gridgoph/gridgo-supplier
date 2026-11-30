import { useCallback, useEffect, useState } from "react";

import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useReadVersion } from "@/hooks/useReadVersion";
import * as api from "@/lib/api";
import type { ClientChatMessage } from "@/lib/clientChat";
import { agreementCandidates } from "@/lib/expressExtras";

/**
 * The client's own messages on a new Express job, newest first: what the shop
 * points at when it adds an extra agreed in chat (`lib/expressExtras.ts`), and
 * the line the new-job card quotes. Re-read when GRIDGO says the job moved,
 * which it does when the client writes.
 */
export function useChatAgreement(orderId: string | undefined, enabled: boolean) {
  const [messages, setMessages] = useState<ClientChatMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const nextRead = useReadVersion();

  const reload = useCallback(async () => {
    if (!orderId || !enabled) return;
    const current = nextRead();
    try {
      const all: ClientChatMessage[] = [];
      let after: string | null = null;
      for (let page = 0; page < 3; page++) {
        const result = await api.getClientChat(orderId, after);
        if (!current()) return;
        all.push(...result.messages);
        if (!result.nextAfter) break;
        after = result.nextAfter;
      }
      setMessages(agreementCandidates(all));
      setLoaded(true);
    } catch {
      if (current()) setLoaded(true);
    }
  }, [enabled, nextRead, orderId]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useLiveRefresh(["jobs", "notifications"], reload);

  return { candidates: messages, loaded, reload };
}
