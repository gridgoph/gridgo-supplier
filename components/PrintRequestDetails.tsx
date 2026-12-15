import { oneOrderFlowOn, type NewOrder } from "@/lib/newOrders";
import { ExternalLink, FileText } from "lucide-react-native";
import { useRef, useState } from "react";
import { Linking, Text, View } from "react-native";

import { DesignLinks } from "@/components/DesignLinks";
import { ErrorNotice } from "@/components/ErrorNotice";
import { Pressable } from "@/components/Pressable";
import { useReadVersion } from "@/hooks/useReadVersion";
import { useThemeColors } from "@/hooks/useTheme";
import * as api from "@/lib/api";
import { formatDueFull } from "@/lib/dates";
import { toDesignLink } from "@/lib/designLink";
import { formatPhp } from "@/lib/money";
import { hasShopPay, orderFlowOn, requestDay, requestState, type PrintRequest, type RequestEvent } from "@/lib/printRequests";
import { serverNow } from "@/lib/serverClock";

export function RequestFiles({ data, refresh, compact }: {
  compact?: false;
  data: PrintRequest;
  refresh: () => Promise<unknown>;
} | {
  compact: true;
  data: NewOrder;
  refresh: () => Promise<unknown>;
}) {
  const { job } = data.request;
  const colors = useThemeColors();
  const nextGrant = useReadVersion();
  const opening = useRef(false);
  const [failed, setFailed] = useState(false);
  const links = job.links.map((link) => toDesignLink(link)).filter((link) => link !== null);

  // Request files are short-lived grants. Only the live request can issue
  // a fresh URL. Never fall back to the order artwork endpoint.
  async function open(fileId: string) {
    if (opening.current) return;
    opening.current = true;
    setFailed(false);
    // A background inbox update must not cancel an explicit file tap.
    const current = nextGrant();
    try {
      const enabled = (compact ? oneOrderFlowOn : orderFlowOn)(await api.getSettings());
      if (!current()) return;
      if (!enabled) {
        void refresh();
        return;
      }
      const fresh = await (compact ? api.getNewOrder : api.getPrintRequest)(data.deal.id);
      if (!current()) return;
      if (fresh.deal.id !== data.deal.id || !["regular", "express", "agreed"].includes(requestState(fresh.deal, serverNow()))) {
        void refresh();
        return;
      }
      const url = fresh.request.job.files.find(({ file }) => file.fileId === fileId)?.file.downloadUrl;
      if (!url || !toDesignLink({ url })) throw new Error();
      await Linking.openURL(url);
    } catch (error) {
      if (!current()) return;
      setFailed(true);
      if (error instanceof api.ApiError && [401, 403, 404, 405, 409].includes(error.status)) void refresh();
    } finally {
      opening.current = false;
    }
  }

  if (compact) return (
    <View>
      {job.files.map(({ file }) => (
        <Pressable key={file.fileId} onPress={() => void open(file.fileId)} accessibilityRole="link"
          accessibilityLabel={`View file, ${file.originalFilename}`} hitSlop={{ top: 12, bottom: 12 }}
          className="flex-row items-start justify-between gap-3 py-1">
          <Text className="text-body text-text-secondary">Artwork</Text>
          <Text className="shrink text-right text-body font-bold text-order-highlight underline">
            {job.files.length === 1 ? "View file" : file.originalFilename}
          </Text>
        </Pressable>
      ))}
      <DesignLinks links={links} />
      {failed ? <ErrorNotice message="Could not open the file. Tap the file to try again." /> : null}
    </View>
  );

  return (
    <View className="gap-2">
      <View className="gg-card-flush">
        {job.files.map(({ file }, index) => (
          <Pressable
            key={file.fileId}
            onPress={() => void open(file.fileId)}
            accessibilityRole="link"
            className={index ? "border-t border-outline-subtle" : ""}
          >
            <View className="min-h-14 flex-row items-center gap-3 px-4 py-3">
              <FileText size={20} color={colors.textSecondary} aria-hidden />
              <View className="min-w-0 flex-1">
                <Text className="text-body font-medium text-text-primary">{file.originalFilename}</Text>
                {file.detected?.pageCount ? (
                  <Text className="text-caption text-text-secondary">
                    {file.detected.pageCount} {file.detected.pageCount === 1 ? "page" : "pages"}
                  </Text>
                ) : null}
              </View>
              <ExternalLink size={16} color={colors.textMuted} aria-hidden />
            </View>
          </Pressable>
        ))}
      </View>
      <DesignLinks links={links} />
      {failed ? <ErrorNotice message="Could not open the file. Tap the file to try again." /> : null}
    </View>
  );
}

export function ShopPay({ amount, clientTotal, historical = false }: {
  amount?: number | null;
  clientTotal?: number | null;
  historical?: boolean;
}) {
  if (hasShopPay(amount)) {
    return (
      <Text className={historical ? "text-body font-medium text-text-primary" : "text-h2 font-bold text-success"}>
        {historical ? "Shop pay" : "You get"} {formatPhp(amount)}
      </Text>
    );
  }
  if (clientTotal == null) return null;
  return (
    <View className="gap-1">
      <Text className="text-body font-medium text-text-primary">Client total {formatPhp(clientTotal)}</Text>
      <Text className="text-caption text-text-secondary">Includes GRIDGO’s fee and any delivery charge.</Text>
    </View>
  );
}

export function Discussion({ events }: { events: RequestEvent[] }) {
  return events.map((event) => {
    if (event.kind === "message") {
      const counter = event.counterMinor != null;
      return (
        <View key={event.id} className={event.mine ? "gg-card max-w-full self-end gap-1" : "gg-card max-w-full self-start gap-1"}>
          <Text className="text-caption font-medium text-text-secondary">
            {counter ? "Client counter" : event.mine ? "You" : "Client"}
          </Text>
          {counter ? (
            <>
              <ShopPay amount={event.shopPayMinor} clientTotal={event.counterMinor} historical />
              {event.readyAt ? (
                <Text className="text-body text-text-secondary">Ready {formatDueFull(event.readyAt)}</Text>
              ) : event.date ? (
                <Text className="text-body text-text-secondary">Requested for {requestDay(event.date)}</Text>
              ) : null}
            </>
          ) : (
            <Text selectable className="text-body text-text-primary">{event.text}</Text>
          )}
        </View>
      );
    }
    const status = event.status === "open" ? "Waiting for client" : event.status === "accepted" ? "Accepted" : "Replaced";
    return (
      <View key={event.id} className="gg-card gap-1">
        <Text className="text-caption font-medium text-text-secondary">
          {event.kind === "schedule" ? "New schedule" : "Your offer"} · {status}
        </Text>
        <ShopPay amount={event.shopPayMinor} clientTotal={event.totalMinor} historical />
        <Text className="text-body text-text-secondary">Ready {formatDueFull(event.readyAt)}</Text>
        {event.note ? <Text className="text-body text-text-primary">{event.note}</Text> : null}
      </View>
    );
  });
}
