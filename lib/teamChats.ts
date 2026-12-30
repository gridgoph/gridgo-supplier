import { ApiError } from "@/lib/apiErrors";
import { parseShopInbox, type ShopInboxThread } from "@/lib/shopInbox";

export type TeamFilter = "all" | "clients" | "team";
export type Peer = {
  threadId: string;
  firstName: string;
  role: "owner" | "manager" | "staff";
  photoFileId: string | null;
  online: boolean;
  lastActiveAt: string | null;
  unread: number;
};
export type TeamMessage = { id: string; body: string; senderFirstName: string; mine: boolean; createdAt: string };
export type TeamPage = { threadId: string; messages: TeamMessage[]; nextAfter: string | null };
export type TeamRow = {
  type: "team";
  threadId: string;
  kind: "group" | "direct";
  lastMessage: TeamMessage;
  updatedAt: string;
  unread: number;
};
export type InboxRow = TeamRow | ({ type: "client" } & ShopInboxThread);
export type TeamInbox = {
  group: { threadId: "group"; unread: number };
  members: Peer[];
  threads: InboxRow[];
  unreadCount: number;
  clientUnreadCount: number;
  teamUnreadCount: number;
  nextOffset: number | null;
};

export function readTeamInbox(
  raw: Omit<TeamInbox, "threads"> & { threads: ({ type: "client" } | TeamRow)[] },
): TeamInbox {
  // Client rows use the existing wire format, including chat.status and handler objects.
  const threads: InboxRow[] = [];
  for (const row of raw.threads) {
    if (row.type === "client") {
      const [client] = parseShopInbox({ threads: [row] }).threads;
      if (client) threads.push({ ...client, type: "client" });
    } else if (
      row.type === "team" &&
      (row.threadId === "group" || raw.members.some((m) => m.threadId === row.threadId))
    )
      threads.push(row);
  }
  return { ...raw, threads };
}

export function online(member: Peer, now: Date) {
  const age = now.getTime() - Date.parse(member.lastActiveAt ?? "");
  return member.online && age >= 0 && age < 300000;
}

export function teamDenied(e: unknown) {
  return e instanceof ApiError && [401, 403, 404].includes(e.status);
}

export function rowKey(r: InboxRow) {
  return r.type === "client" ? "job:" + r.orderId : "team:" + r.threadId;
}
