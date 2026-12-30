import { Stack, useLocalSearchParams } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { Send } from "lucide-react-native";
import { useCallback, useContext, useRef, useState } from "react";
import { AppState, FlatList, Text, TextInput, View, type ViewToken } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { SkeletonList } from "@/components/Skeleton";
import { useFloorRefresh } from "@/hooks/useFloorRefresh";
import { useServerNow } from "@/hooks/useNow";
import { useThemeColors } from "@/hooks/useTheme";
import { ApiError, teamChats } from "@/lib/api";
import { rowTime } from "@/lib/shopInbox";
import { teamDenied, type TeamMessage } from "@/lib/teamChats";
import { previewFloor, useSession } from "@/store/session";
import { useShopInboxStore } from "@/store/shopInbox";

export default function TeamChat() {
  const { threadId, epoch } = useLocalSearchParams<{ threadId: string; epoch: string }>();
  const actor = useSession(previewFloor);
  const allowed = useShopInboxStore((s) => !s.teamDenied && String(s.teamEpoch) === epoch);
  if (!actor || !allowed || typeof threadId !== "string" || !/^[A-Za-z0-9_-]+$/.test(threadId))
    return (
      <View className="gg-screen gg-page pt-4">
        <Stack.Screen options={{ title: "Team chat" }} />
        <Text className="text-body text-text-primary">This chat is unavailable. Return to Messages.</Text>
      </View>
    );
  return <Conversation key={JSON.stringify([actor, threadId, epoch])} actor={actor} id={threadId} epoch={epoch} />;
}

const visibility = { itemVisiblePercentThreshold: 10, minimumViewTime: 200 };

function Conversation({ actor, id, epoch }: { actor: string; id: string; epoch: string }) {
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const now = useServerNow(30000);
  const [messages, setMessages] = useState<TeamMessage[]>();
  const [peer, name] = useState("");
  const [failed, fail] = useState(false);
  const [text, edit] = useState("");
  const [error, note] = useState("");
  const [busy, working] = useState(false);
  const turn = useRef(0);
  const sending = useRef(false);
  const cursor = useRef<string | undefined>(undefined);
  const seen = useRef<string | undefined>(undefined);
  const acknowledged = useRef<string | undefined>(undefined);
  const visible = useRef(false);
  const valid = useCallback(
    (token: number) =>
      token === turn.current &&
      visible.current &&
      AppState.currentState === "active" &&
      actor === previewFloor(useSession.getState()) &&
      String(useShopInboxStore.getState().teamEpoch) === epoch,
    [actor, epoch],
  );
  const clear = useCallback(() => {
    ++turn.current;
    visible.current = false;
    cursor.current = undefined;
    seen.current = undefined;
    acknowledged.current = undefined;
    sending.current = false;
    working(false);
    setMessages(undefined);
    name("");
    edit("");
    fail(false);
    note("");
  }, []);
  const revoke = useCallback(
    (e: unknown) => {
      if (!teamDenied(e)) return false;
      // A missing peer can close this DM without disabling the rest of the shop.
      useShopInboxStore.getState().resetTeam(!(id !== "group" && e instanceof ApiError && e.status === 404));
      return true;
    },
    [id],
  );
  const acknowledge = useCallback(async () => {
    const token = turn.current;
    const messageId = seen.current;
    if (!messageId || acknowledged.current === messageId || !valid(token)) return;
    acknowledged.current = messageId;
    try {
      await teamChats.read(id, messageId);
      if (valid(token)) useShopInboxStore.getState().markChanged();
    } catch (e) {
      if (valid(token) && !revoke(e) && acknowledged.current === messageId) acknowledged.current = undefined;
    }
  }, [id, valid, revoke]);
  const viewed = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken<TeamMessage>[] }) => {
      // Inverted list: the lowest index is the newest actually displayed row.
      const latest = viewableItems.filter((v) => v.isViewable).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))[0];
      if (latest && valid(turn.current)) {
        seen.current = latest.item.id;
        void acknowledge();
      }
    },
    [acknowledge, valid],
  );

  const read = useCallback(
    async (current: () => boolean) => {
      visible.current = true;
      const token = turn.current;
      const active = () => current() && valid(token);
      try {
        let after = cursor.current;
        if (!after && id !== "group") {
          const result = await teamChats.inbox("team", 0, 1);
          if (!active()) return;
          const member = result.members.find((m) => m.threadId === id);
          if (!member) {
            useShopInboxStore.getState().resetTeam();
            return;
          }
          name(member.firstName);
        }
        const fresh: TeamMessage[] = [];
        for (;;) {
          const page = await teamChats.page(id, after);
          if (!active()) return;
          if (page.threadId !== id || (page.nextAfter && page.nextAfter === after))
            throw new Error("Unexpected conversation");
          fresh.push(...page.messages);
          if (!page.nextAfter) break;
          after = page.nextAfter;
        }
        cursor.current = fresh.at(-1)?.id ?? cursor.current;
        const incoming = fresh.reverse();
        setMessages((rows) => (incoming.length ? [...incoming, ...(rows ?? [])] : (rows ?? [])));
        fail(false);
        void acknowledge();
      } catch (e) {
        if (!active() || revoke(e)) return;
        if (e instanceof ApiError && e.status === 400) {
          cursor.current = undefined;
          seen.current = undefined;
          acknowledged.current = undefined;
          setMessages(undefined);
        }
        fail(true);
      }
    },
    [acknowledge, id, revoke, valid],
  );
  const refresh = useFloorRefresh(actor, 5000, read, clear);
  const body = text.trim();
  async function send() {
    const token = turn.current;
    if (!valid(token) || sending.current || !messages || !body || body.length > 1000) return;
    sending.current = true;
    working(true);
    note("");
    try {
      await teamChats.send(id, body);
      if (!valid(token)) return;
      edit("");
      useShopInboxStore.getState().markChanged();
      // Catch up from the displayed cursor, including intervening peer replies.
      await refresh();
    } catch (e) {
      if (valid(token) && !revoke(e))
        note(
          e instanceof ApiError && e.status === 429
            ? "Too many messages. Wait a few minutes before trying again."
            : "Could not confirm delivery. Check the conversation before sending again.",
        );
    } finally {
      if (token === turn.current) {
        sending.current = false;
        working(false);
      }
    }
  }
  return (
    <View className="gg-screen">
      <Stack.Screen options={{ title: id === "group" ? "Team group" : peer || "Team chat" }} />
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={{ flex: 1 }}>
        <View className="gg-page flex-1 gap-3 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 12) }}>
          <Text className="text-center text-caption text-text-secondary">
            {id === "group" ? "Shared with your shop team" : "Private team message"}
          </Text>
          {failed ? <ErrorNotice message="Could not refresh this chat." onRetry={refresh} /> : null}
          {!messages ? (
            !failed ? (
              <SkeletonList label="Loading conversation" count={3} />
            ) : null
          ) : (
            <FlatList
              testID="team-transcript"
              inverted
              data={messages}
              keyExtractor={(m) => m.id}
              keyboardShouldPersistTaps="handled"
              viewabilityConfig={visibility}
              onViewableItemsChanged={viewed}
              ListEmptyComponent={
                <Text className="py-4 text-center text-body text-text-secondary">Start the conversation.</Text>
              }
              renderItem={({ item }) => <MessageBubble item={item} now={now} />}
            />
          )}
          {error ? <ErrorNotice announce message={error} /> : null}
          {messages ? (
            <View className="flex-row items-end gap-2">
              <TextInput
                accessibilityLabel="Team message"
                multiline
                maxLength={1000}
                value={text}
                onChangeText={edit}
                editable={!busy}
                placeholder="Message"
                placeholderTextColor={colors.textMuted}
                className="max-h-32 min-h-12 flex-1 rounded-field border border-outline bg-surface px-3 py-3 text-body-lg text-text-primary"
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send team message"
                accessibilityState={{ disabled: busy || !body }}
                disabled={busy || !body}
                onPress={send}
                className={
                  busy || !body
                    ? "h-12 w-12 items-center justify-center rounded-pill bg-surface-variant"
                    : "h-12 w-12 items-center justify-center rounded-pill bg-action-yellow"
                }
              >
                <Send size={22} color={busy || !body ? colors.textMuted : colors.actionYellowOn} />
              </Pressable>
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

function MessageBubble({ item, now }: { item: TeamMessage; now: Date }) {
  return (
    <View
      className={
        item.mine
          ? "mb-3 max-w-[85%] self-end gap-1 rounded-card bg-action-yellow-soft p-3"
          : "gg-card mb-3 max-w-[85%] self-start gap-1"
      }
    >
      <Text className="text-caption font-bold text-text-secondary">
        {item.mine ? "You" : item.senderFirstName} · {rowTime(item.createdAt, now)}
      </Text>
      <Text selectable className="text-body-lg text-text-primary">
        {item.body}
      </Text>
    </View>
  );
}
