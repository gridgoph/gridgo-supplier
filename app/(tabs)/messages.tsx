import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { Pressable } from "@/components/Pressable";
import { router, useFocusEffect } from "expo-router";
import { ChevronRight, Headset, Lock, MessagesSquare } from "lucide-react-native";

import { AlertsBell } from "@/components/AlertsBell";
import { EmptyState } from "@/components/EmptyState";
import { ErrorNotice } from "@/components/ErrorNotice";
import { PersonCircle } from "@/components/PersonCircle";
import { ScreenHeader } from "@/components/ScreenHeader";
import { ShopChatRow } from "@/components/ShopChatRow";
import { SkeletonList } from "@/components/Skeleton";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useNow } from "@/hooks/useNow";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { useReadVersion } from "@/hooks/useReadVersion";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import { humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import { CLIENT_CHAT_NOTICE, clientChatHref, clientChatOf, showsClientChat } from "@/lib/clientChat";
import { expressView } from "@/lib/expressOrder";
import { orderReference } from "@/lib/orderReference";
import {
  SHARED_INBOX_NOTE,
  SHOP_INBOX_FILTERS,
  firstNameOf,
  threadHref,
  type ShopInbox,
  type ShopInboxFilter,
} from "@/lib/shopInbox";
import { useAlertsStore } from "@/store/alerts";
import { isShopStaff, useSession } from "@/store/session";
import { useShopInboxStore } from "@/store/shopInbox";
import { useSupportChatStore } from "@/store/supportChat";

/**
 * Messages: the shop's shared inbox (gridgo-supplier#306, report 2F969819
 * screen S5).
 *
 * One inbox for the whole shop — the Owner, managers and staff all see every
 * Express chat, filtered All / Needs reply / Mine by GRIDGO. Each row says who
 * the client is, the order, the last message and who wrote it, how long a
 * client has waited, and who on the team has handled it.
 *
 * Under it, the conversations that are not Express chats keep their way in:
 * the shop's line to the GRIDGO team (the Owner's) and the client chat of a
 * regular job.
 */
export default function MessagesScreen() {
  const colors = useThemeColors();
  const user = useSession((s) => s.user);
  const staff = isShopStaff(user);
  const me = firstNameOf(user?.worker?.name ?? user?.name);
  const shopName = user?.supplierName?.trim() || "your shop";
  const teamUnread = useSupportChatStore((s) => s.unreadCount);
  const setInboxUnread = useShopInboxStore((s) => s.setUnreadCount);
  const inboxNotices = useAlertsStore((state) => state.inbox);
  const unreadIds = useAlertsStore((state) => state.unreadIds);
  const unreadOrders = useMemo(() => {
    const ids = new Set(unreadIds);
    return (inboxNotices ?? [])
      .filter((row) => row.type === CLIENT_CHAT_NOTICE && ids.has(row.id) && row.orderId)
      .map((row) => row.orderId as string);
  }, [inboxNotices, unreadIds]);

  const [filter, setFilter] = useState<ShopInboxFilter>("all");
  const [inbox, setInbox] = useState<ShopInbox | null>(null);
  const [allThreadIds, setAllThreadIds] = useState<Set<string>>(() => new Set());
  const [needsReplyCount, setNeedsReplyCount] = useState(0);
  const [jobs, setJobs] = useState<api.Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(30_000);

  const beginRead = useReadVersion();
  const reload = useCallback(async () => {
    const current = beginRead();
    setLoading(true);
    try {
      const [everything, list] = await Promise.all([
        api.getShopChats("all"),
        api.listJobs().catch(() => null),
      ]);
      const shown = filter === "all" ? everything : await api.getShopChats(filter);
      if (!current()) return;
      setInbox(shown);
      setAllThreadIds(new Set(everything.threads.map((thread) => thread.orderId)));
      setNeedsReplyCount(everything.threads.filter((thread) => thread.needsReply).length);
      setInboxUnread(everything.unreadCount);
      if (list) setJobs(list);
      setError(null);
    } catch (e) {
      if (!current()) return;
      setError(humanizeApiError(e, offlineMessage("load your messages")));
    } finally {
      if (current()) setLoading(false);
    }
  }, [beginRead, filter, setInboxUnread]);

  useLiveRefresh(["jobs", "orders", "notifications"], reload);
  // A reply sent from a chat that lands after the shop came back here.
  const inboxChangedAt = useShopInboxStore((s) => s.changedAt);
  const handledChange = useRef(0);
  useEffect(() => {
    if (!inboxChangedAt || inboxChangedAt === handledChange.current) return;
    handledChange.current = inboxChangedAt;
    void reload();
  }, [inboxChangedAt, reload]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const { refreshing, onRefresh } = usePullToRefresh(reload);

  const pagesByOrder = useMemo(() => {
    const map = new Map<string, string>();
    for (const job of jobs) {
      const pages = expressView(job)?.totalPages;
      if (pages != null) map.set(job.id, pages === 1 ? "1 page" : `${pages} pages`);
    }
    return map;
  }, [jobs]);

  // Client chats not already listed in the shared Express inbox (regular jobs,
  // or any active Express job whose chat is open on the job read) stay reachable here.
  const otherChats = useMemo(
    () =>
      jobs
        .filter((job) => !allThreadIds.has(job.id))
        .map((job) => ({ job, chat: clientChatOf(job) }))
        .filter((row) => showsClientChat(row.chat))
        .sort(
          (a, b) =>
            Number(unreadOrders.includes(b.job.id)) - Number(unreadOrders.includes(a.job.id)) ||
            Number(b.chat?.status === "open") - Number(a.chat?.status === "open"),
        ),
    [allThreadIds, jobs, unreadOrders],
  );

  const threads = inbox?.threads ?? [];
  const loaded = inbox !== null;

  return (
    <View className="gg-screen">
      <ScrollView
        className="flex-1"
        contentContainerClassName="gg-page pb-10"
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={[0]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textMuted} />}
      >
        <View className="bg-canvas">
          <ScreenHeader
            title="Messages"
            subtitle={`Shared with your team · ${shopName}`}
            right={
              <View className="flex-row items-center gap-2">
                <AlertsBell />
                <PersonCircle name={me} size={44} ring testID="messages-me" />
              </View>
            }
          />
          <View className="flex-row flex-wrap gap-2 pb-2" accessibilityRole="tablist">
            {SHOP_INBOX_FILTERS.map((option) => {
              const selected = option.value === filter;
              const label =
                option.value === "needs_reply" && needsReplyCount > 0 ? `${option.label} · ${needsReplyCount}` : option.label;
              return (
                <Pressable
                  key={option.value}
                  onPress={() => setFilter(option.value)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  accessibilityLabel={label}
                  className={
                    selected
                      ? "gg-touch justify-center rounded-pill bg-action-yellow px-4"
                      : "gg-touch justify-center rounded-pill border border-outline px-4"
                  }
                  testID={`messages-filter-${option.value}`}
                >
                  <Text
                    className={
                      selected ? "text-body-lg font-bold text-action-yellow-on" : "text-body-lg text-text-primary"
                    }
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {loading && !loaded ? <SkeletonList label="Loading your messages" count={4} /> : null}
        {error && !loaded ? (
          <EmptyState title="Messages are not reachable" body={error} actionLabel="Try again" onAction={() => void reload()} />
        ) : error ? (
          <View className="my-2">
            <ErrorNotice message={error} onRetry={() => void reload()} />
          </View>
        ) : null}

        {loaded && !threads.length ? (
          <EmptyState
            title={EMPTY[filter].title}
            body={EMPTY[filter].body}
          />
        ) : null}

        <View testID="messages-threads">
          {threads.map((thread) => (
            <ShopChatRow
              key={thread.orderId}
              thread={thread}
              pages={pagesByOrder.get(thread.orderId) ?? null}
              now={now}
              onPress={() => router.push(threadHref(thread))}
            />
          ))}
        </View>

        {loaded ? (
          <View
            className="mt-4 flex-row items-start gap-3 rounded-card border border-outline bg-surface-variant px-4 py-3"
            testID="messages-shared-note"
          >
            <Lock size={16} color={colors.textSecondary} strokeWidth={2} style={{ marginTop: 2 }} aria-hidden />
            <Text className="flex-1 text-body text-text-secondary">{SHARED_INBOX_NOTE}</Text>
          </View>
        ) : null}

        {!staff || otherChats.length ? (
          <Text className="mb-2 mt-8 text-body font-medium text-text-secondary">Other conversations</Text>
        ) : null}

        {staff ? null : (
          <Pressable
            onPress={() => router.push("/chat")}
            accessibilityRole="button"
            accessibilityLabel={teamUnread > 0 ? `GRIDGO team, ${teamUnread} unread` : "GRIDGO team"}
            className="gg-card gg-touch mb-2 flex-row items-center gap-3"
            style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
            testID="messages-gridgo-team"
          >
            <View className="h-11 w-11 items-center justify-center rounded-pill bg-surface-variant">
              <Headset size={20} color={colors.textPrimary} strokeWidth={2} aria-hidden />
            </View>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text className="text-body font-medium text-text-primary">GRIDGO team</Text>
              <Text className="text-caption text-text-muted">Questions about your shop, payouts or a job</Text>
            </View>
            {teamUnread > 0 ? <UnreadDot count={teamUnread} /> : null}
            <ChevronRight size={18} color={colors.textMuted} aria-hidden />
          </Pressable>
        )}

        <View className="gap-2">
          {otherChats.map(({ job, chat }) => {
            const unread = unreadOrders.includes(job.id);
            const ref = orderReference(job.id);
            const open = chat?.status === "open";
            return (
              <Pressable
                key={job.id}
                onPress={() => router.push(clientChatHref(job.id))}
                accessibilityRole="button"
                accessibilityLabel={`Messages about ${job.title}${unread ? ", new messages" : ""}`}
                className="gg-touch flex-row items-center gap-3 rounded-card border border-outline bg-surface px-3 py-3"
                style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
                testID="messages-client-row"
              >
                <View
                  className={
                    open
                      ? "h-11 w-11 items-center justify-center rounded-pill bg-accent"
                      : "h-11 w-11 items-center justify-center rounded-pill bg-surface-variant"
                  }
                >
                  <MessagesSquare size={18} color={open ? colors.accentOn : colors.textSecondary} strokeWidth={2} aria-hidden />
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="text-body font-medium text-text-primary" numberOfLines={1}>
                    {job.title}
                  </Text>
                  <Text className="text-caption text-text-muted" numberOfLines={1}>
                    {[ref ? `#${ref}` : null, open ? "Open" : "Closed"].filter(Boolean).join("  ")}
                  </Text>
                </View>
                {unread ? <UnreadDot label="New" /> : null}
                <ChevronRight size={18} color={colors.textMuted} aria-hidden />
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const EMPTY: Record<ShopInboxFilter, { title: string; body: string }> = {
  all: {
    title: "No client messages yet",
    body: "Once a client sends your shop an Express order, they can message you here.",
  },
  needs_reply: { title: "Nothing waiting for a reply", body: "Every client message has an answer." },
  mine: { title: "No chats of yours yet", body: "Chats for the jobs you accept show here." },
};

function UnreadDot({ count, label }: { count?: number; label?: string }) {
  return (
    <View className="rounded-pill bg-accent px-2 py-0.5">
      <Text className="text-caption font-medium text-accent-on">{label ?? (count && count > 9 ? "9+" : String(count))}</Text>
    </View>
  );
}
