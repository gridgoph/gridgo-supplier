import { router, type Href } from "expo-router";
import { Plus } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { PersonCircle } from "@/components/PersonCircle";
import { Pressable } from "@/components/Pressable";
import { SecondaryButton } from "@/components/SecondaryButton";
import { SkeletonList } from "@/components/Skeleton";
import { TeamFace } from "@/components/team/TeamFace";
import { useFloorRefresh } from "@/hooks/useFloorRefresh";
import { useServerNow } from "@/hooks/useNow";
import { useThemeColors } from "@/hooks/useTheme";
import { teamChats } from "@/lib/api";
import {
  handledLine,
  lastMessageLine,
  rowTime,
  threadHref,
  threadReference,
  chatStatusLabel,
} from "@/lib/shopInbox";
import {
  online,
  rowKey,
  teamDenied,
  type Peer,
  type TeamFilter,
  type TeamInbox,
  type InboxRow,
} from "@/lib/teamChats";
import { useShopInboxStore } from "@/store/shopInbox";

const roles = { owner: "Owner", manager: "Manager", staff: "Staff" };
const tabs = { all: "All", clients: "Clients", team: "Team" } as const;
type Props = { filter: TeamFilter; select: (filter: TeamFilter) => void };
export function TeamMessages({
  actor,
  filter,
  select,
  refreshRef,
}: Props & { actor: string; refreshRef: React.RefObject<(() => Promise<void>) | null> }) {
  const [data, setData] = useState<TeamInbox>();
  const [failed, fail] = useState(false);
  const [choosing, choose] = useState(false);
  const [loadingMore, more] = useState(false);
  const now = useServerNow(5000);
  const pages = useRef(1);
  const clear = useCallback(() => {
    pages.current = 1;
    setData(undefined);
    fail(false);
    choose(false);
    more(false);
  }, []);
  const read = useCallback(
    async (current: () => boolean) => {
      const epoch = useShopInboxStore.getState().teamEpoch;
      const valid = () => current() && useShopInboxStore.getState().teamEpoch === epoch;
      try {
        // Rebuild the visible pages in server priority order, dropping removed peers.
        const first = await teamChats.inbox(filter);
        const rows = new Map(first.threads.map((t) => [rowKey(t), t]));
        let offset = first.nextOffset;
        for (let i = 1; valid() && i < pages.current && offset !== null; i++) {
          const page = await teamChats.inbox(filter, offset);
          page.threads.forEach((t) => rows.set(rowKey(t), t));
          offset = page.nextOffset;
        }
        if (valid()) {
          setData({ ...first, threads: [...rows.values()], nextOffset: offset });
          fail(false);
          useShopInboxStore.getState().setUnreadCount(first.unreadCount);
        }
      } catch (e) {
        if (!valid()) return;
        if (teamDenied(e)) useShopInboxStore.getState().resetTeam(true);
        else fail(true);
      } finally {
        if (valid()) more(false);
      }
    },
    [filter],
  );
  const refresh = useFloorRefresh(actor, 15000, read, clear);
  useEffect(() => {
    refreshRef.current = refresh;
    return () => {
      refreshRef.current = null;
    };
  }, [refreshRef, refresh]);
  const open = (threadId: string) => {
    const epoch = useShopInboxStore.getState().teamEpoch;
    router.push({ pathname: "/team-chat", params: { threadId, epoch: String(epoch) } } as Href);
  };
  return (
    <View className="gap-3">
      {failed ? <ErrorNotice message="Could not refresh messages." onRetry={refresh} /> : null}
      {data ? (
        <InboxView
          data={data}
          filter={filter}
          select={select}
          open={open}
          now={now}
          choosing={choosing}
          choose={choose}
          loadingMore={loadingMore}
          loadMore={() => {
            more(true);
            ++pages.current;
            void refresh();
          }}
        />
      ) : !failed ? (
        <SkeletonList label="Loading messages" count={4} />
      ) : null}
    </View>
  );
}

type Open = (id: string) => void;
function InboxView({
  data,
  filter,
  select,
  open,
  now,
  choosing,
  choose,
  loadingMore,
  loadMore,
}: Props & {
  data: TeamInbox;
  open: Open;
  now: Date;
  choosing: boolean;
  choose: (show: boolean) => void;
  loadingMore: boolean;
  loadMore: () => void;
}) {
  const colors = useThemeColors();
  const members = [...data.members].sort((a, b) => Number(online(b, now)) - Number(online(a, now)));
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 py-1">
        <Bubble unread={data.group.unread} open={open} now={now} />
        {members.map((m) => (
          <Bubble key={m.threadId} peer={m} unread={m.unread} open={open} now={now} />
        ))}
      </ScrollView>
      <View className="flex-row flex-wrap gap-2 pb-1" accessibilityRole="tablist">
        {(Object.keys(tabs) as TeamFilter[]).map((k) => (
          <Pressable
            key={k}
            accessibilityRole="tab"
            accessibilityState={{ selected: k === filter }}
            accessibilityLabel={tabs[k]}
            onPress={() => {
              if (k !== filter) select(k);
            }}
            className={
              k === filter
                ? "gg-touch justify-center rounded-pill bg-action-yellow px-5"
                : "gg-touch justify-center rounded-pill border border-outline bg-surface px-5"
            }
          >
            <Text
              className={
                k === filter ? "text-body-lg font-bold text-action-yellow-on" : "text-body-lg text-text-primary"
              }
            >
              {tabs[k]}
            </Text>
          </Pressable>
        ))}
      </View>
      {data.threads.map((r) => (
        <Conversation key={rowKey(r)} row={r} all={filter === "all"} members={members} now={now} open={open} />
      ))}
      {!data.threads.length ? (
        <Text className="text-body text-text-secondary">
          {filter === "clients"
            ? "No Express chats yet."
            : filter === "team"
              ? "No team messages yet."
              : "No messages yet."}
        </Text>
      ) : null}
      {data.nextOffset !== null ? (
        <SecondaryButton
          disabled={loadingMore}
          label={loadingMore ? "Loading…" : "Show more conversations"}
          onPress={loadMore}
        />
      ) : null}
      {filter === "team" ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: choosing }}
            onPress={() => choose(!choosing)}
            className="gg-touch flex-row items-center justify-center gap-2 rounded-card border border-dashed border-outline bg-surface p-3"
          >
            <Plus size={18} color={colors.textSecondary} />
            <Text className="shrink text-button text-text-secondary">New message to a team member</Text>
          </Pressable>
          {choosing ? (
            members.length ? (
              members.map((m) => (
                <Pressable
                  key={m.threadId}
                  accessibilityRole="button"
                  onPress={() => open(m.threadId)}
                  className="gg-card flex-row items-center gap-3"
                >
                  <Face peer={m} now={now} />
                  <Text className="flex-1 text-body-lg text-text-primary">
                    {m.firstName} · {roles[m.role]}
                  </Text>
                </Pressable>
              ))
            ) : (
              <EmptyState title="No teammates available" body="Only active members of this shop can chat." />
            )
          ) : null}
          <Text className="text-body text-text-secondary">
            Green means active in the last 5 minutes. Team chats are only for this shop’s owner and staff. Clients
            and riders never see them.
          </Text>
        </>
      ) : null}
    </>
  );
}

function Face({ peer, now, size = 44 }: { peer?: Peer; now: Date; size?: number }) {
  return peer ? (
    <View>
      {peer.photoFileId ? (
        <TeamFace key={peer.photoFileId} name={peer.firstName} photoFileId={peer.photoFileId} size={size} />
      ) : (
        <PersonCircle name={peer.firstName} size={size} />
      )}
      {online(peer, now) ? (
        <View
          testID="peer-online"
          className="absolute bottom-0 right-0 h-4 w-4 rounded-pill border-2 border-surface bg-success"
        />
      ) : null}
    </View>
  ) : (
    <View
      className="items-center justify-center rounded-pill bg-action-yellow-on"
      style={{ width: size, height: size }}
    >
      <Text className={size > 44 ? "text-button text-action-yellow" : "text-caption font-bold text-action-yellow"}>
        TEAM
      </Text>
    </View>
  );
}

function Bubble({ peer, unread, open, now }: { peer?: Peer; unread: number; open: Open; now: Date }) {
  const name = peer?.firstName ?? "Team",
    role = peer ? roles[peer.role] : "Group";
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => open(peer?.threadId ?? "group")}
      accessibilityLabel={[
        name,
        role,
        peer && online(peer, now) ? "Online" : null,
        unread ? unread + " unread" : null,
      ]
        .filter(Boolean)
        .join(", ")}
      className="w-[72px] items-center"
    >
      <Face peer={peer} now={now} size={60} />
      {unread ? (
        <View className="absolute right-0 top-0 rounded-pill border border-surface bg-accent px-1.5">
          <Text className="text-caption font-bold text-accent-on">{unread > 9 ? "9+" : unread}</Text>
        </View>
      ) : null}
      <Text className="mt-1 text-body font-bold text-text-primary" numberOfLines={1}>
        {name}
      </Text>
      <Text className="text-caption text-text-secondary">{role}</Text>
    </Pressable>
  );
}

function Conversation({
  row: r,
  members,
  now,
  open,
  all,
}: {
  row: InboxRow;
  members: Peer[];
  now: Date;
  open: Open;
  all: boolean;
}) {
  const client = r.type === "client" ? r : null;
  const peer = r.type === "team" ? members.find((m) => m.threadId === r.threadId) : undefined;
  if (r.type === "team" && r.threadId !== "group" && !peer) return null;
  const name = client?.clientFirstName ?? peer?.firstName ?? (all ? "Team" : "Team group");
  const last =
    r.type === "client"
      ? lastMessageLine(r.lastMessage)
      : { sender: r.lastMessage.mine ? "You" : r.lastMessage.senderFirstName, text: r.lastMessage.body };
  const summary = last ? [last.sender, last.text].filter(Boolean).join(": ") : "";
  const meta = client
    ? [threadReference(client), chatStatusLabel(client.status), handledLine(client)].filter(Boolean).join(" · ")
    : "";
  const tag = client ? "CLIENT" : "TEAM";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        name,
        tag,
        meta,
        summary,
        client?.needsReply ? "Needs reply" : null,
        r.unread ? r.unread + " unread" : null,
      ]
        .filter(Boolean)
        .join(", ")}
      className="gg-card flex-row items-center gap-3"
      onPress={() => (r.type === "client" ? router.push(threadHref(r)) : open(r.threadId))}
    >
      {client ? <PersonCircle name={name} size={44} /> : <Face peer={peer} now={now} />}
      <View className="min-w-0 flex-1 gap-0.5">
        <View className="flex-row items-center gap-2">
          <Text className="shrink text-body-lg font-bold text-text-primary" numberOfLines={1}>
            {name}
          </Text>
          {all ? (
            <Text
              className={
                client
                  ? "rounded-pill bg-action-yellow-soft px-2 text-caption font-bold text-text-primary"
                  : "rounded-pill bg-surface-variant px-2 text-caption font-bold text-info"
              }
            >
              {tag}
            </Text>
          ) : null}
        </View>
        {summary ? (
          <Text className="text-body text-text-secondary" numberOfLines={1}>
            {summary}
          </Text>
        ) : null}
        {meta ? (
          <Text className="text-caption text-text-muted" numberOfLines={2}>
            {meta}
          </Text>
        ) : null}
      </View>
      <View className="items-end gap-1">
        <Text className="text-caption text-text-secondary">{rowTime(r.updatedAt, now)}</Text>
        <View className="flex-row items-center gap-1">
          {client?.needsReply ? (
            <View testID="needs-reply" className="h-3 w-3 rounded-pill bg-action-yellow" />
          ) : null}
          {r.unread ? (
            <Text className="rounded-pill bg-accent px-2 text-caption font-bold text-accent-on">
              {r.unread > 9 ? "9+" : r.unread}
            </Text>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}
