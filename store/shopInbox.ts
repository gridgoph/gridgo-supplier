import { create } from "zustand";

/**
 * The Messages tab's badge: every unread client message across the shop's
 * shared Express inbox, for the person signed in (`lib/shopInbox.ts`). Set by
 * `hooks/useShopInboxBadge.ts` and by the Messages tab whenever it reads.
 * Never persisted: it is a count of someone else's live messages.
 */
export const useShopInboxStore = create<{
  unreadCount: number;
  setUnreadCount: (count: number) => void;
}>((set) => ({
  unreadCount: 0,
  setUnreadCount: (unreadCount) => set({ unreadCount }),
}));
