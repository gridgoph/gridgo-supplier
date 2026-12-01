/*
  Small words for one Express chat (gridgo-supplier#306, report 2F969819
  screen S6). The thread's rules — names on replies, system lines, typing —
  are GRIDGO's (`lib/clientChat.ts` parses them); this is how they read.
*/

import type { ChatTyping } from "@/lib/clientChat";

/**
 * How often a writer renews "… is typing". GRIDGO holds the indicator for
 * eight seconds, so five keeps it up without a request per keystroke.
 */
export const TYPING_RENEW_MS = 5_000;

/** "2:41 PM", in Davao time. */
export function chatTimeLabel(at: string): string {
  return new Date(at).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" });
}

/**
 * "SoySoy is typing…", or "SoySoy and Joan are typing…". A teammate comes
 * before the client, because two of the team answering at once is what the
 * line exists to stop. Null when nobody else is writing.
 */
export function typingLine(typing: ChatTyping[]): { name: string; client: boolean; text: string } | null {
  if (!typing.length) return null;
  const ordered = [...typing].sort((a, b) => Number(a.role === "client") - Number(b.role === "client"));
  const names = [...new Set(ordered.map((row) => row.firstName))];
  const lead = ordered[0];
  const text = names.length === 1 ? `${names[0]} is typing…` : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} are typing…`;
  return { name: lead.firstName, client: lead.role === "client", text };
}
