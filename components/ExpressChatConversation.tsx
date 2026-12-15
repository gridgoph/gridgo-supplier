import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { router, useFocusEffect, type Href } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import {
  ScrollView,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { Lock, Send, ShieldCheck, Tag } from "lucide-react-native";

import { ChatDocument } from "@/components/ChatDocument";
import { ChatPhoto } from "@/components/ChatPhoto";
import { EmptyState } from "@/components/EmptyState";
import { PriceDiscussionBar } from "@/components/express/PriceDiscussionBar";
import { PriceOfferCard } from "@/components/express/PriceOfferCard";
import { ErrorNotice } from "@/components/ErrorNotice";
import { PersonCircle } from "@/components/PersonCircle";
import { Pressable } from "@/components/Pressable";
import { Screen } from "@/components/Screen";
import { SkeletonBlock } from "@/components/Skeleton";
import { useLiveRefresh } from "@/hooks/useLiveRefresh";
import { useShopTeam } from "@/hooks/useShopTeam";
import { useServerNow } from "@/hooks/useNow";
import { usePriceLoweringSwitch } from "@/hooks/usePriceLoweringSwitch";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import {
  clientChatReportError,
  clientChatSendError,
  clientChatUnavailable,
  type PickupChatUnavailable,
} from "@/lib/apiErrors";
import { isAtChatEnd, shouldRepinOnResize } from "@/lib/chatScroll";
import {
  CLIENT_CHAT_NOTICE,
  CLIENT_CHAT_POLL_MS,
  CLIENT_MESSAGE_MAX,
  CONTACT_WARNING_NOTE,
  REPORT_REASONS,
  hiddenSegments,
  isPdf,
  isReportReason,
  mergeMessages,
  type ClientChatMessage,
  type ClientChatThread,
} from "@/lib/clientChat";
import { chatTimeLabel, typingLine, TYPING_RENEW_MS } from "@/lib/expressChat";
import { isFixedPriceExpress } from "@/lib/expressOrder";
import { canSendPrice, discussionOpeningLine, isPriceSettled, type PriceDiscussion } from "@/lib/priceDiscussion";
import { loweredLine, lowerPriceWindow } from "@/lib/priceLowering";
import { firstNameOf } from "@/lib/shopInbox";
import { useAlertsStore } from "@/store/alerts";
import { usePriceLock } from "@/store/priceLock";
import { isShopStaff, useSession } from "@/store/session";
import { askPick } from "@/store/sheets";
import { useShopInboxStore } from "@/store/shopInbox";

const MAX_PAGES = 20;

/**
 * One Express chat, from the shop's side (gridgo-supplier#306, report 2F969819
 * screen S6). The whole team shares it: every shop reply carries the
 * teammate's name and circle, GRIDGO writes "Joan accepted the order" and
 * "Antonette marked it ready" as lines of their own, "SoySoy is typing…" keeps
 * two people from answering at once, and the composer says whose name a reply
 * goes out under.
 *
 * GRIDGO hides numbers, payment codes and (before a home printer accepts)
 * addresses before anyone reads them; this screen draws each as a "number
 * hidden" chip. A long press on the client's message reports it.
 *
 * While the price is being discussed (report 14BC3220, P1-R2) a yellow bar
 * holds the listed price and the five minutes, and "Send agreed price" sits
 * above the composer until the one card is sent (`lib/priceDiscussion.ts`).
 * That report draws the chat itself plainer, and it is drawn its way from
 * the opening line until the client agrees (`priceMode`): the transcript
 * from the top, the opening line as plain text, the shop's lines in charcoal
 * and the client's outlined, no team strip or quick replies, and a "Message"
 * composer. A teammate's name stays over their lines, so a shared phone still
 * shows who said what. Once the job is agreed the team chat above returns.
 */
export function ExpressChatConversation({
  orderId,
  shopName,
  onOpenJob,
  job = null,
}: {
  orderId: string;
  shopName: string;
  onOpenJob: () => void;
  /** The job as the screen read it: where a lower price can still apply (`lib/priceLowering.ts`). */
  job?: api.Order | null;
}) {
  const colors = useThemeColors();
  const listRef = useRef<ScrollView>(null);
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  const followingEnd = useRef(true);
  const viewportHeight = useRef<number | null>(null);
  const sequence = useRef(0);
  const lastId = useRef<string | null>(null);
  const typingSentAt = useRef(0);
  const user = useSession((s) => s.user);
  const me = firstNameOf(user?.worker?.name ?? user?.name) ?? "you";
  const staff = isShopStaff(user);
  const { team } = useShopTeam();
  const [chat, setChat] = useState<ClientChatThread | null>(null);
  const [messages, setMessages] = useState<ClientChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState<PickupChatUnavailable | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reported, setReported] = useState<Set<string>>(() => new Set());

  const clearNotices = useCallback(() => {
    const alerts = useAlertsStore.getState();
    const ids = (alerts.inbox ?? [])
      .filter((row) => row.type === CLIENT_CHAT_NOTICE && row.orderId === orderId && !row.read)
      .map((row) => row.id)
      .filter((id) => alerts.unreadIds.includes(id));
    if (ids.length) void alerts.markManyRead(ids);
  }, [orderId]);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    const first = lastId.current === null;
    try {
      let after = lastId.current;
      let thread: ClientChatThread | null = null;
      const incoming: ClientChatMessage[] = [];
      for (let page = 0; page < MAX_PAGES; page++) {
        const result = await api.getClientChat(orderId, after);
        if (current !== sequence.current) return;
        thread = result.chat ?? thread;
        incoming.push(...result.messages);
        if (!result.nextAfter) break;
        after = result.nextAfter;
      }
      if (thread) setChat(thread);
      setUnavailable(null);
      setLoadError(null);
      if (incoming.length) lastId.current = incoming[incoming.length - 1].id;
      else if (first) lastId.current = "";
      setMessages((previous) => {
        const next = mergeMessages(previous, incoming);
        if (next !== previous && followingEnd.current) {
          requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: previous.length > 0 }));
        }
        return next;
      });
      clearNotices();
    } catch (err) {
      if (current !== sequence.current) return;
      const closed = clientChatUnavailable(err);
      if (closed) {
        setUnavailable(closed);
        setChat(null);
        setMessages([]);
      } else {
        setLoadError("Could not load your messages. Check your connection and try again.");
      }
    } finally {
      if (current === sequence.current) setLoading(false);
    }
  }, [clearNotices, orderId]);

  useLiveRefresh(["notifications", "jobs", "orders"], load);

  useFocusEffect(
    useCallback(() => {
      void load();
      const timer = setInterval(() => void load(), CLIENT_CHAT_POLL_MS);
      return () => {
        sequence.current++;
        clearInterval(timer);
      };
    }, [load]),
  );

  // Leaving the chat takes "… is typing" down for everyone else at once.
  useEffect(
    () => () => {
      if (typingSentAt.current) void api.setClientChatTyping(orderId, false).catch(() => {});
    },
    [orderId],
  );

  const onDraft = useCallback(
    (text: string) => {
      setDraft(text);
      const at = Date.now();
      if (text.trim() && at - typingSentAt.current > TYPING_RENEW_MS) {
        typingSentAt.current = at;
        void api.setClientChatTyping(orderId, true).catch(() => {});
      } else if (!text.trim() && typingSentAt.current) {
        typingSentAt.current = 0;
        void api.setClientChatTyping(orderId, false).catch(() => {});
      }
    },
    [orderId],
  );

  const trackEnd = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
    followingEnd.current = isAtChatEnd({
      offsetY: contentOffset.y,
      viewportHeight: layoutMeasurement.height,
      contentHeight: contentSize.height,
    });
  }, []);

  const keepEndInView = useCallback((event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.height;
    if (shouldRepinOnResize(viewportHeight.current, next, followingEnd.current)) {
      listRef.current?.scrollToEnd({ animated: false });
    }
    viewportHeight.current = next;
  }, []);

  const deliver = useCallback(
    async (post: () => Promise<{ chat: ClientChatThread | null; message: ClientChatMessage | null }>) => {
      if (sending) return;
      setSending(true);
      setSendError(null);
      try {
        const posted = await post();
        useShopInboxStore.getState().markChanged();
        typingSentAt.current = 0;
        if (posted.chat) setChat(posted.chat);
        if (posted.message) {
          const message = posted.message;
          lastId.current = message.id;
          setMessages((current) => mergeMessages(current, [message]));
        }
        followingEnd.current = true;
        requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));
        return true;
      } catch (err) {
        setSendError(clientChatSendError(err));
        void load();
        return false;
      } finally {
        setSending(false);
      }
    },
    [load, sending],
  );

  const send = useCallback(async () => {
    const body = draft.trim();
    if (!body) return;
    if (await deliver(() => api.sendClientChatMessage(orderId, body))) setDraft("");
  }, [deliver, draft, orderId]);

  const report = useCallback(
    async (message: ClientChatMessage) => {
      if (message.mine || message.systemEvent || reported.has(message.id)) return;
      const reason = await askPick({
        title: "Report this message",
        body: "Operations reads every report. The client is not told who reported it.",
        options: REPORT_REASONS.map(({ value, label, detail }) => ({ value, label, detail })),
        selected: null,
      });
      if (!isReportReason(reason)) return;
      try {
        await api.reportClientChatMessage(orderId, message.id, reason);
        setReported((current) => new Set(current).add(message.id));
      } catch (err) {
        setSendError(clientChatReportError(err));
      }
    },
    [orderId, reported],
  );

  const open = chat?.status === "open";
  const teamNames = (team?.people ?? [])
    .filter((person) => person.status === "active")
    .sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner"))
    .map((person) => firstNameOf(person.name))
    .filter((name): name is string => Boolean(name));
  const circles = [...new Set(teamNames.length ? teamNames : [me])].slice(0, 5);
  const typing = typingLine(chat?.typing ?? []);
  const canSend = open && !sending && Boolean(draft.trim());
  const fixed = isFixedPriceExpress(job);
  const discussion = fixed ? null : (chat?.priceDiscussion ?? null);
  const visibleMessages = fixed
    ? messages.filter(({ systemEvent }) => systemEvent !== "price_offer" && systemEvent !== "price_discussion_started")
    : messages;
  const now = useServerNow(discussion?.deadlineAt ? 1000 : null);
  const unpaid = job?.state === "awaiting_initial_payment";
  const switchOn = usePriceLoweringSwitch(!staff && job != null);
  const locked = usePriceLock((s) => Boolean(s.locked[orderId]));
  const lowerTick = useServerNow(unpaid && switchOn ? 1000 : null);
  // The chat's own discussion is the fresher one; the job read carries the Pay window.
  const lowerWindow = lowerPriceWindow(job, { switchOn, staff, locked, discussion, now: discussion?.deadlineAt ? now : lowerTick });
  const agreePrice = open && canSendPrice(discussion, { staff, now });
  const sendPrice = agreePrice || (open && lowerWindow != null);
  const priceMode = discussion != null && !isPriceSettled(discussion);
  // Before the one card: either way. After it, or once accepted: a lower price only.
  const priceLabel = agreePrice ? "Send agreed price" : "Lower the price";

  if (unavailable) {
    return (
      <Screen edges={["bottom"]}>
        <View className="gg-page pt-6">
          <EmptyState title={unavailable.title} body={unavailable.body} secondaryLabel="Back to the job" onSecondary={onOpenJob} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen edges={["bottom"]}>
      <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={{ flex: 1 }}>
        {discussion ? <PriceDiscussionBar discussion={discussion} staff={staff} onExpire={() => void load()} /> : null}
        <View className="flex-1 gap-3 pb-3 pt-3">
          {priceMode ? null : (
            <View
              className="mx-4 flex-row items-center gap-3 rounded-card border border-outline bg-surface-variant px-3 py-2"
              testID="express-chat-shared"
            >
              <View className="flex-row">
                {circles.map((name, index) => (
                  <View key={name} style={{ marginLeft: index ? -6 : 0 }}>
                    <PersonCircle name={name} size={24} stacked />
                  </View>
                ))}
              </View>
              <Text className="flex-1 text-body text-text-secondary">Shared chat · the whole {shopName} team sees this</Text>
            </View>
          )}

          {chat?.warned ? (
            <View className="mx-4 flex-row items-start gap-2 rounded-field border border-outline px-3 py-2" accessibilityRole="alert">
              <ShieldCheck size={14} color={colors.warning} strokeWidth={2} style={{ marginTop: 3 }} aria-hidden />
              <Text className="flex-1 text-caption text-text-secondary">{CONTACT_WARNING_NOTE}</Text>
            </View>
          ) : null}

          {loadError && !chat ? (
            <View className="mx-4">
              <ErrorNotice
                message={loadError}
                onRetry={() => {
                  setLoading(true);
                  void load();
                }}
              />
            </View>
          ) : (
            <ScrollView
              ref={listRef}
              testID="express-chat-transcript"
              className="flex-1"
              contentContainerClassName={priceMode ? "grow justify-start gap-2.5 px-4 pb-2" : "grow justify-end gap-3 px-4 pb-2"}
              keyboardShouldPersistTaps="handled"
              onScroll={trackEnd}
              scrollEventThrottle={32}
              onLayout={keepEndInView}
              onContentSizeChange={() => {
                if (followingEnd.current) listRef.current?.scrollToEnd({ animated: false });
              }}
            >
              {loading && !chat ? (
                <View className="gap-3">
                  <SkeletonBlock className="h-14 w-2/3 rounded-card" />
                  <SkeletonBlock className="h-14 w-1/2 self-end rounded-card" />
                </View>
              ) : visibleMessages.length === 0 ? (
                <Text className="text-center text-body text-text-muted">No messages yet.</Text>
              ) : (
                visibleMessages.map((message) => (
                  <ChatLine
                    key={message.id}
                    message={message}
                    me={me}
                    shopName={shopName}
                    discussion={discussion}
                    staff={staff}
                    plain={priceMode}
                    reported={reported.has(message.id)}
                    onLongPress={() => void report(message)}
                  />
                ))
              )}
              {typing ? (
                <View className="flex-row items-center gap-2" accessibilityLiveRegion="polite" testID="express-chat-typing">
                  <PersonCircle name={typing.name} size={20} tone={typing.client ? "plain" : "person"} />
                  <Text className="text-body text-text-secondary">{typing.text}</Text>
                </View>
              ) : null}
            </ScrollView>
          )}

          {sendError ? (
            <Text className="mx-4 text-caption text-error" accessibilityLiveRegion="polite">
              {sendError}
            </Text>
          ) : null}

          {open ? (
            <>
              {sendPrice ? (
                <View className="px-4">
                  <Pressable
                    onPress={() => router.push({ pathname: "/express-price", params: { orderId } } as unknown as Href)}
                    accessibilityRole="button"
                    accessibilityLabel={priceLabel}
                    className="gg-btn-primary h-14 border-2 border-accent"
                    style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
                    testID="express-chat-send-price"
                  >
                    <Tag size={20} color={colors.actionYellowOn} strokeWidth={2} aria-hidden />
                    <Text className="text-body-lg font-bold text-action-yellow-on">{priceLabel}</Text>
                  </Pressable>
                </View>
              ) : null}
              {chat.quickReplies.length && !priceMode ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  className="grow-0"
                  contentContainerClassName="gap-2 px-4"
                >
                  {chat.quickReplies.map((reply) => (
                    <Pressable
                      key={reply.code}
                      onPress={() => void deliver(() => api.sendClientChatQuickReply(orderId, reply.code))}
                      disabled={sending}
                      accessibilityRole="button"
                      accessibilityLabel={`Send: ${reply.text}`}
                      className="gg-touch justify-center rounded-pill border border-outline px-4"
                      testID={`express-chat-quick-${reply.code}`}
                    >
                      <Text className="text-body-lg text-text-primary">{reply.text}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
              <View className="flex-row items-center gap-3 border-t border-outline px-4 pt-3">
                <View
                  className={
                    priceMode
                      ? "min-h-12 min-w-0 flex-1 flex-row items-center rounded-pill border border-outline bg-surface px-4"
                      : "min-h-12 min-w-0 flex-1 flex-row items-center gap-2 rounded-pill border border-outline bg-surface-variant pl-2 pr-4"
                  }
                >
                  {priceMode ? null : <PersonCircle name={me} size={32} />}
                  <TextInput
                    value={draft}
                    onChangeText={onDraft}
                    placeholder={priceMode ? "Message" : `Reply as ${me}`}
                    accessibilityLabel={`Reply as ${me}`}
                    multiline
                    // One line to start, as P1-R2 draws it; it still grows as the shop types.
                    numberOfLines={priceMode ? 1 : undefined}
                    maxLength={CLIENT_MESSAGE_MAX}
                    editable={!sending}
                    className="min-w-0 flex-1 py-2 text-body-lg text-text-primary"
                    placeholderTextColor={colors.textMuted}
                    testID="express-chat-input"
                  />
                </View>
                <Pressable
                  onPress={() => void send()}
                  disabled={!canSend}
                  accessibilityRole="button"
                  accessibilityLabel="Send"
                  accessibilityState={{ disabled: !canSend }}
                  className={
                    priceMode
                      ? "h-12 w-12 items-center justify-center rounded-pill bg-accent"
                      : "h-14 w-14 items-center justify-center rounded-pill bg-action-yellow"
                  }
                  style={{ opacity: canSend ? 1 : 0.5 }}
                  testID="express-chat-send"
                >
                  <Send size={22} color={priceMode ? colors.accentOn : colors.actionYellowOn} strokeWidth={2} aria-hidden />
                </Pressable>
              </View>
            </>
          ) : chat ? (
            <View className="mx-4 flex-row items-start gap-2 rounded-card border border-outline bg-surface-variant px-3 py-3" testID="express-chat-closed">
              <Lock size={14} color={colors.textMuted} strokeWidth={2} style={{ marginTop: 3 }} aria-hidden />
              <Text className="flex-1 text-body text-text-secondary">
                This chat has closed. The messages stay with the job.
              </Text>
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function ChatLine({
  message,
  me,
  shopName,
  discussion,
  staff,
  plain,
  reported,
  onLongPress,
}: {
  message: ClientChatMessage;
  me: string;
  shopName: string;
  discussion: PriceDiscussion | null;
  staff: boolean;
  /** The price discussion's plainer chat (report 14BC3220, P1-R2). */
  plain: boolean;
  reported: boolean;
  onLongPress: () => void;
}) {
  const colors = useThemeColors();
  const time = chatTimeLabel(message.createdAt);

  if (message.systemEvent === "price_offer") {
    const offer = message.priceOffer ?? (discussion?.offer?.id === message.id ? discussion.offer : null);
    if (offer) {
      return (
        <PriceOfferCard
          offer={offer}
          product={discussion?.product ?? null}
          shopName={shopName}
          status={discussion?.offer?.id === offer.id ? discussion.status : null}
          staff={staff}
        />
      );
    }
  }

  if (message.systemEvent) {
    const text =
      message.systemEvent === "price_discussion_started"
        ? discussionOpeningLine(shopName)
        : message.systemEvent === "price_lowered"
          ? loweredLine(staff ? null : (message.priceChange ?? null))
          : message.body;
    if (plain) {
      return (
        <Text className="text-center text-body text-text-secondary" testID="express-chat-system">
          {text}
        </Text>
      );
    }
    return (
      <View className="items-center" testID="express-chat-system">
        <View className="rounded-pill bg-surface-variant px-3 py-1">
          <Text className="text-caption text-text-secondary">
            {text} · {time}
          </Text>
        </View>
      </View>
    );
  }

  const shop = message.senderLabel === "Print shop" && message.senderFirstName != null;
  const gridgo = message.senderLabel === "GRIDGO";
  const right = shop || message.mine;
  const name = message.senderFirstName ?? (message.mine ? me : null);
  if (plain) {
    return (
      <PlainLine
        message={message}
        right={right}
        name={right && !message.mine ? name : null}
        reported={reported}
        onLongPress={right || gridgo ? undefined : onLongPress}
      />
    );
  }
  const body = (
    <View
      className="gap-1 rounded-card px-4 py-3"
      style={{ backgroundColor: right ? colors.actionYellow : colors.surfaceVariant }}
    >
      {message.body ? <Body body={message.body} onYellow={right} /> : null}
      {message.hiddenAttachments ? <HiddenChip onYellow={right} /> : null}
      {message.attachments.map((attachment) => (
        <View key={attachment.fileId}>
          {isPdf(attachment) ? (
            <ChatDocument attachment={attachment} inverse={false} />
          ) : (
            <ChatPhoto attachment={{ fileId: attachment.fileId }} />
          )}
        </View>
      ))}
      <Text
        className={right ? "self-end text-caption" : "text-caption"}
        style={{ color: right ? colors.actionYellowOnMuted : colors.textMuted }}
      >
        {time}
        {reported ? " · Reported" : ""}
      </Text>
    </View>
  );

  if (right) {
    return (
      <View className="items-end gap-1" testID="express-chat-shop">
        <Text className="mr-12 text-body font-bold text-text-secondary">
          {name ? (message.mine ? `${name} · You` : name) : "Your shop"}
        </Text>
        <View className="max-w-[90%] flex-row items-end gap-2">
          <View className="min-w-0 shrink">{body}</View>
          <PersonCircle name={name} size={36} />
        </View>
      </View>
    );
  }

  return (
    <Pressable
      onLongPress={onLongPress}
      delayLongPress={400}
      accessibilityHint={gridgo ? undefined : "Long press to report this message"}
      className="max-w-[80%] self-start"
      testID="express-chat-client"
    >
      {gridgo ? (
        <View className="mb-1 flex-row items-center gap-1">
          <ShieldCheck size={12} color={colors.textMuted} strokeWidth={2} aria-hidden />
          <Text className="text-caption text-text-muted">GRIDGO</Text>
        </View>
      ) : null}
      {body}
    </Pressable>
  );
}

/**
 * One line of the price discussion's chat: the shop's in charcoal on the
 * right, the client's outlined on the left. The time is said, not drawn; a
 * teammate's name sits over their line; hidden numbers stay chips.
 */
function PlainLine({
  message,
  right,
  name,
  reported,
  onLongPress,
}: {
  message: ClientChatMessage;
  right: boolean;
  name: string | null;
  reported: boolean;
  onLongPress?: () => void;
}) {
  const colors = useThemeColors();
  const time = chatTimeLabel(message.createdAt);
  // A bubble with a file keeps the file its own control, so a screen reader can still open it.
  const whole = message.attachments.length === 0;
  const bubble = (
    <View
      // P1-R2's bubbles: rounded but for the corner by the sender, 20pt lines.
      className={
        right
          ? "gap-1 rounded-card rounded-br-xs bg-accent px-3.5 py-2.5"
          : "gap-1 rounded-card rounded-bl-xs border border-outline bg-surface px-3.5 py-2.5"
      }
      accessible={whole}
      accessibilityLabel={whole ? [name, message.body, time, reported ? "Reported" : null].filter(Boolean).join(", ") : undefined}
    >
      {message.body ? <Body body={message.body} onYellow={false} ink={right ? colors.accentOn : undefined} leading={20} /> : null}
      {message.hiddenAttachments ? <HiddenChip onYellow={right} /> : null}
      {message.attachments.map((attachment) => (
        <View key={attachment.fileId}>
          {isPdf(attachment) ? (
            <ChatDocument attachment={attachment} inverse={right} />
          ) : (
            <ChatPhoto attachment={{ fileId: attachment.fileId }} />
          )}
        </View>
      ))}
      {reported ? <Text className="text-caption text-text-muted">Reported</Text> : null}
    </View>
  );
  if (right) {
    return (
      <View className="items-end gap-1 pl-12" testID="express-chat-shop">
        {name ? <Text className="text-caption font-bold text-text-secondary">{name}</Text> : null}
        {bubble}
      </View>
    );
  }
  return (
    <Pressable
      onLongPress={onLongPress}
      delayLongPress={400}
      accessibilityHint={onLongPress ? "Long press to report this message" : undefined}
      className="max-w-[80%] self-start"
      testID="express-chat-client"
    >
      {bubble}
    </Pressable>
  );
}

/** The message text with every hidden number drawn as a chip in its place. */
function Body({
  body,
  onYellow,
  ink: inkOverride,
  leading,
}: {
  body: string;
  onYellow: boolean;
  ink?: string;
  /** A tighter line, for the price chat's bubbles. */
  leading?: number;
}) {
  const colors = useThemeColors();
  const parts = hiddenSegments(body);
  const ink = inkOverride ?? (onYellow ? colors.actionYellowOn : colors.textPrimary);
  const textStyle = leading ? { color: ink, lineHeight: leading } : { color: ink };
  if (parts.every((part) => !part.hidden)) {
    return (
      <Text className="text-body-lg" style={textStyle}>
        {body}
      </Text>
    );
  }
  return (
    <View className="flex-row flex-wrap items-center gap-y-1">
      {parts.map((part, index) =>
        part.hidden ? (
          <HiddenChip key={index} onYellow={onYellow} />
        ) : (
          <Text key={index} className="text-body-lg" style={textStyle}>
            {part.text}
          </Text>
        ),
      )}
    </View>
  );
}

function HiddenChip({ onYellow }: { onYellow: boolean }) {
  const colors = useThemeColors();
  return (
    <View
      className="self-start rounded-field px-2 py-0.5"
      style={{ backgroundColor: onYellow ? colors.surfaceVariant : colors.outline }}
      testID="number-hidden-chip"
    >
      <Text className="text-body font-bold" style={{ color: colors.textPrimary }}>
        number hidden
      </Text>
    </View>
  );
}
