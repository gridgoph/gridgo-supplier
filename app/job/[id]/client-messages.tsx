import { ChevronLeft } from "lucide-react-native";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
import { useCallback } from "react";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";

import { ClientChatConversation } from "@/components/ClientChatConversation";
import { ExpressChatConversation } from "@/components/ExpressChatConversation";
import { PersonCircle } from "@/components/PersonCircle";
import { useJob } from "@/hooks/useJob";
import { useUploadedNames } from "@/hooks/useUploadedNames";
import { usePriceDiscussion } from "@/hooks/usePriceDiscussion";
import { useThemeColors } from "@/hooks/useTheme";
import { expressAlertSummary } from "@/lib/expressAlert";
import { expressView, isExpressDocumentOrder } from "@/lib/expressOrder";
import { isPriceSettled, priceDiscussionOf, unitCountLine } from "@/lib/priceDiscussion";
import { orderReference } from "@/lib/orderReference";
import { chatStatusLabel } from "@/lib/shopInbox";
import { useSession } from "@/store/session";
import { useViewing } from "@/store/toasts";

/**
 * Messages with the client about one job, through GRIDGO (gridgo-client#246).
 * Opened from the job, the shared inbox or a `client_shop_chat_message`
 * notice; `lib/clientChat.ts` holds the rules and the words.
 *
 * An Express job's chat is the shop's shared thread (report 2F969819 screen
 * S6): the client and the order in the header, the status beside them, and
 * every teammate's name on their replies. A regular job keeps its own
 * conversation screen. While a price is being discussed, or after no deal,
 * the header is report 14BC3220's (P1-R2): "Client · Express order" over the
 * file and its page count.
 */
export default function ClientChatScreen() {
  const { id, client } = useLocalSearchParams<{ id: string; client?: string }>();
  const router = useRouter();
  const colors = useThemeColors();
  const { width } = useWindowDimensions();
  const { job, loading } = useJob(id);
  // After a price discussion ends with no deal the job is another shop's and
  // its read is refused, but this shop may still read the chat and the result.
  const { discussion } = usePriceDiscussion(id, !job && !loading);
  const shopName = useSession((s) => s.user?.supplierName?.trim() || "your shop");
  const fileIds = (job ? (expressView(job)?.prints ?? []) : [])
    .map((print) => print.fileId)
    .filter((fileId): fileId is string => Boolean(fileId));
  const names = useUploadedNames(fileIds);

  // A message about this job is already on screen; it must not toast over it.
  useFocusEffect(
    useCallback(() => {
      useViewing.getState().setOrder(id ?? null);
      return () => useViewing.getState().setOrder(null);
    }, [id]),
  );

  const openJob = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: "/job/[id]", params: { id } });
  };

  // Reached from a notification with nothing behind it to go back to.
  const escape = !router.canGoBack()
    ? {
        headerLeft: () => (
          <Pressable
            onPress={openJob}
            accessibilityRole="button"
            accessibilityLabel="Back to the job"
            hitSlop={12}
            className="flex-row items-center gap-1 pr-3"
          >
            <ChevronLeft size={24} color={colors.textPrimary} strokeWidth={2} />
            <Text className="text-body-lg text-text-primary">Job</Text>
          </Pressable>
        ),
      }
    : {};

  if (!job && loading) return <Stack.Screen options={escape} />;

  if ((job && isExpressDocumentOrder(job)) || discussion) {
    const name = typeof client === "string" && client.trim() ? client.trim() : "Client";
    const number = job?.orderNumber?.trim() || orderReference(id);
    const specs = job ? expressAlertSummary(job).specs : null;
    const status = job ? chatStatusLabel(job.state) : null;
    const ready = status === "Ready";
    const held = priceDiscussionOf(job) ?? discussion;
    const priceMode = held != null && !isPriceSettled(held);
    if (priceMode) {
      const file = job ? expressAlertSummary(job, names).title : null;
      const subtitle = [file, unitCountLine(held.product)].filter(Boolean).join(" · ") || `Order ${number}`;
      return (
        <>
          <Stack.Screen
            options={{
              ...escape,
              headerTitle: () => (
                <View className="min-w-0" style={{ maxWidth: Math.max(160, width - PRICE_TITLE_RESERVE) }} testID="express-chat-header">
                  <Text className="text-h3 font-bold text-text-primary" numberOfLines={1}>
                    {`${name} · Express order`}
                  </Text>
                  <Text className="text-body text-text-secondary" numberOfLines={1} testID="express-chat-subtitle">
                    {subtitle}
                  </Text>
                </View>
              ),
              headerRight: () => null,
            }}
          />
          <ExpressChatConversation orderId={id} shopName={shopName} onOpenJob={openJob} job={job} />
        </>
      );
    }
    return (
      <>
        <Stack.Screen
          options={{
            ...escape,
            headerTitle: () => (
              <View className="flex-row items-center gap-3" style={{ maxWidth: Math.max(160, width - TITLE_RESERVE) }} testID="express-chat-header">
                <PersonCircle name={name} tone="plain" size={40} />
                <View className="min-w-0 shrink">
                  <Text className="text-body-lg font-bold text-text-primary" numberOfLines={1}>
                    {name === "Client" ? "Client" : `${name} · Client`}
                  </Text>
                  <Text className="text-caption text-text-muted" numberOfLines={2}>
                    {[number ? `Order ${number}` : null, specs].filter(Boolean).join(" · ")}
                  </Text>
                </View>
              </View>
            ),
            headerRight: () =>
              status ? (
                <View
                  className="mr-1 rounded-pill px-3 py-1"
                  style={{ backgroundColor: ready ? colors.success : colors.surfaceVariant }}
                  accessibilityLabel={`Status: ${status}`}
                  testID="express-chat-status"
                >
                  <Text className="text-caption font-bold" style={{ color: ready ? colors.accentOn : colors.textPrimary }}>
                    {status.toUpperCase()}
                  </Text>
                </View>
              ) : null,
          }}
        />
        <ExpressChatConversation orderId={id} shopName={shopName} onOpenJob={openJob} job={job} />
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={escape} />
      <ClientChatConversation orderId={id} onOpenJob={openJob} />
    </>
  );
}

/** Room beside the client's name for the back control and the status chip. */
const TITLE_RESERVE = 170;
/** The discussion header has no status chip on its right: only the back control and the margins. */
const PRICE_TITLE_RESERVE = 88;
