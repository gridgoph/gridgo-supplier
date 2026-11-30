import { Text, View } from "react-native";

import { PersonCircle } from "@/components/PersonCircle";
import { Pressable } from "@/components/Pressable";
import {
  chatStatusLabel,
  handledLine,
  handlers,
  lastMessageLine,
  rowTime,
  threadReference,
  unansweredLine,
  type ShopInboxThread,
} from "@/lib/shopInbox";

type Props = {
  thread: ShopInboxThread;
  /** "12 pages", when the job list knows it. */
  pages: string | null;
  now: Date;
  onPress: () => void;
};

/**
 * One chat in the shared inbox (report 2F969819, screen S5): the client, the
 * order, its status, the last message with who sent it, how long a client has
 * waited for a reply, and who on the team has handled it.
 */
export function ShopChatRow({ thread, pages, now, onPress }: Props) {
  const last = lastMessageLine(thread.lastMessage);
  const waiting = unansweredLine(thread, now);
  const handled = handledLine(thread);
  const people = handlers(thread);
  const unread = thread.unread > 0;
  const meta = [threadReference(thread), pages, chatStatusLabel(thread.status)].filter(Boolean).join(" · ");
  const label = [
    thread.clientFirstName,
    meta,
    last ? `${last.sender ? `${last.sender}: ` : ""}${last.text}` : null,
    unread ? `${thread.unread} unread` : null,
    waiting,
    handled,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="gg-touch flex-row items-center gap-3 border-b border-outline py-3"
      style={({ pressed }) => (pressed ? { opacity: 0.7 } : undefined)}
      testID="shop-chat-row"
    >
      <PersonCircle name={thread.clientFirstName} tone="plain" size={44} />
      <View className="min-w-0 flex-1 gap-0.5">
        <View className="flex-row items-center justify-between gap-2">
          <Text className="min-w-0 flex-1 text-body-lg font-bold text-text-primary" numberOfLines={1}>
            {thread.clientFirstName}
          </Text>
          <Text className="text-caption text-text-muted">{rowTime(thread.updatedAt, now)}</Text>
        </View>
        <Text className="text-caption text-text-muted" numberOfLines={1}>
          {meta}
        </Text>
        {last ? (
          <View className="flex-row items-center gap-2">
            <Text
              className={unread ? "min-w-0 flex-1 text-body font-medium text-text-primary" : "min-w-0 flex-1 text-body text-text-secondary"}
              numberOfLines={1}
              testID="shop-chat-last"
            >
              {last.sender ? <Text className="font-bold text-text-primary">{`${last.sender}: `}</Text> : null}
              {last.text}
            </Text>
            {unread ? (
              <View className="min-w-6 items-center rounded-pill bg-action-yellow px-2 py-0.5" testID="shop-chat-unread">
                <Text className="text-caption font-bold text-action-yellow-on">
                  {thread.unread > 9 ? "9+" : String(thread.unread)}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
        {waiting ? (
          <Text className="text-caption font-bold text-brand" testID="shop-chat-waiting">
            {waiting}
          </Text>
        ) : null}
        {handled ? (
          <View className="flex-row items-center gap-2" testID="shop-chat-handled">
            <View className="flex-row">
              {people.slice(0, 3).map((name, index) => (
                <View key={name} style={{ marginLeft: index ? -6 : 0 }}>
                  <PersonCircle name={name} size={18} stacked />
                </View>
              ))}
            </View>
            <Text className="min-w-0 flex-1 text-caption text-text-muted" numberOfLines={1}>
              {handled}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
