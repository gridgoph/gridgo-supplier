import { create } from "zustand";

/**
 * The Messages tab's badge: every unread client message across the shop's
 * shared Express inbox, for the person signed in (`lib/shopInbox.ts`). Set by
 * `hooks/useShopInboxBadge.ts` and by the Messages tab whenever it reads.
 * Never persisted: it is a count of someone else's live messages.
 *
 * `changedAt` moves when this phone sends a message into a chat. A reply
 * still sending when the shop goes back would otherwise leave the inbox read
 * before GRIDGO had it — the client's message and "No reply yet" stayed on
 * the row (production QA, 6 Dec 2026) — so the Messages tab reads again.
 */
export const useShopInboxStore = create<{
  unreadCount: number;
  setUnreadCount: (count: number) => void;
  changedAt: number;
  markChanged: () => void;
}>((set) => ({
  unreadCount: 0,
  setUnreadCount: (unreadCount) => set({ unreadCount }),
  changedAt: 0,
  markChanged: () => set({ changedAt: Date.now() }),
}));
