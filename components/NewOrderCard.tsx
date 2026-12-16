import { Text, View } from "react-native";
import { RushTag } from "@/components/NewOrders";
import { RequestFiles } from "@/components/PrintRequestDetails";
import { formatDueFull } from "@/lib/dates";
import { formatPhpShort } from "@/lib/money";
import { answerTime, jobDetails, requestTiming, usualTimeLabel, type NewOrder } from "@/lib/newOrders";
import { hasShopPay } from "@/lib/printRequests";

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row flex-wrap justify-between gap-x-2">
      <Text className="text-body text-text-secondary">{label}</Text>
      <Text selectable className="shrink text-right text-body font-bold text-text-primary">{value}</Text>
    </View>
  );
}

export function NewOrderCard({ data, now, refresh }: {
  data: NewOrder; now: Date; refresh: () => Promise<unknown>;
}) {
  const { deal, request: { job } } = data;
  const timing = deal.mode === "dated" ? requestTiming(data) : null;
  const usual = usualTimeLabel(data);
  const { rows, complete } = jobDetails(job);
  const agreed = deal.status === "agreed";
  const listed = deal.status === "waiting";
  const changed = job.files.filter(({ file }) => job.sizeOverrideFileIds?.includes(file.fileId));
  return (
    <View className={deal.rush ? "rounded-card border-2 border-rush bg-surface p-3.5" : "rounded-card border border-outline bg-surface p-3.5"}>
      <View className="mb-2 flex-row flex-wrap items-center gap-2">
        {deal.rush ? <RushTag /> : null}
        <Text className="rounded-pill bg-surface-high px-2.5 py-0.5 text-caption font-bold text-text-primary">
          {deal.mode === "now" ? "Print now" : "Regular order"}
        </Text>
        <Text className="ml-auto text-caption font-bold tabular-nums text-order-highlight">{answerTime(deal, now)}</Text>
      </View>
      <Text className="text-caption text-text-secondary">{agreed ? "Ready by" : "Needed by"}</Text>
      <View accessible accessibilityLabel={timing?.estimateLabel} className="flex-row flex-wrap items-baseline gap-x-1">
        <Text className="shrink text-body-lg font-bold text-text-primary">
          {timing?.label ?? (agreed ? formatDueFull(deal.readyAt) : "Print now")}
        </Text>
        {timing?.estimateLabel ? (
          <Text className="text-caption text-text-secondary">(estimated)</Text>
        ) : null}
      </View>
      {timing?.separateEstimate ? (
        <Text className="text-caption text-text-secondary">Estimated ready {timing.separateEstimate}</Text>
      ) : null}
      {usual && deal.mode === "dated" && !agreed ? (
        <Text className={deal.rush ? "text-caption text-rush-text" : "text-caption text-text-secondary"}>
          {usual}
        </Text>
      ) : null}
      <View className="my-2.5 rounded-field bg-order-canvas p-3">
        {rows.map(([label, value], i) => <Row key={i} label={label} value={value} />)}
        {changed.map(({ file }) => (
          <Text key={file.fileId} className="text-body text-rush-text">
            The client kept the print size even though {file.originalFilename} has a different size.
          </Text>
        ))}
        <RequestFiles data={data} refresh={refresh} compact />
        {job.specialInstructions ? (
          <View className="mt-1 border-t border-outline pt-1.5">
            <Text className="text-caption text-text-secondary">Client&apos;s note</Text>
            <Text selectable className="text-body text-text-primary">{job.specialInstructions}</Text>
          </View>
        ) : null}
        {!complete ? <Text className="text-body text-error">Some job details are missing. Refresh before agreeing.</Text> : null}
      </View>
      {listed && deal.rush && hasShopPay(deal.regularShopPayMinor) ? (
        <Row label="Regular price" value={formatPhpShort(deal.regularShopPayMinor)} />
      ) : null}
      {listed && deal.rush && hasShopPay(deal.rushShopPayMinor) ? (
        <Row label="Rush price (your listing)" value={`+ ${formatPhpShort(deal.rushShopPayMinor)}`} />
      ) : null}
      <View className="mt-1 flex-row flex-wrap justify-between gap-x-2 border-t border-outline pt-1">
        <Text className="text-body-lg font-bold text-text-primary">
          {agreed ? "You earn" : listed ? "You earn if accepted" : "Your offer"}
        </Text>
        <Text selectable className="text-body-lg font-bold text-order-highlight">
          {hasShopPay(deal.shopPayMinor) ? formatPhpShort(deal.shopPayMinor) : "Unavailable"}
        </Text>
      </View>
    </View>
  );
}
