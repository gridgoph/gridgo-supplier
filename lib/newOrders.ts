import { isPrintLayoutCode, PRINT_LAYOUT_LABEL } from "@/lib/printLayout";
import type { Notification, Settings } from "@/lib/api";
import { formatDueFull } from "@/lib/dates";
import type { Deal, PrintJob, RequestSummary } from "@/lib/printRequests";

export function oneOrderFlowOn(settings?: Pick<Settings, "oneOrderFlow"> | null) {
  return settings?.oneOrderFlow?.enabled === true;
}

export function newOrderId(notice?: Notification) {
  return notice?.type === "order_flow_update" && notice.oneOrderFlow === true
    ? notice.orderFlowRequestId : undefined;
}

type Timing = {
  mode: "now" | "dated";
  rush: boolean;
  acceptStartsAt: string;
  acceptBy: string;
  expiresAt: string;
  actionBy: "client" | "supplier" | null;
  status: Deal["status"];
};

export type NewOrderSummary = RequestSummary & Timing;
export type NewDeal = Deal & Timing & { regularShopPayMinor?: number };

export type NewJob = PrintJob & {
  service: {
    measureUnit?: string;
  };
  measurement?: { width: number; height: number };
  sizeOverrideFileIds?: string[];
  sizeCounts?: Record<string, number>;
  specialInstructions?: string | null;
};

export type NewOrder = {
  deal: NewDeal;
  request: { date: string; usualReadyAt: string | null; job: NewJob };
};

export type NewReply =
  | { action: "accept"; fileChecked: true }
  | { action: "decline"; reason?: "too_rush" }
  | { action: "message"; text: string }
  | { action: "offer"; fileChecked: true; unitMinor: number; readyAt: string; note?: string }
  | { action: "accept_counter"; counterId: string };

export function answerTime(item: Timing, now: Date) {
  if (item.status === "agreed") return "Waiting for the client to place the order";
  if (item.mode === "dated" && Date.parse(item.acceptStartsAt) > now.getTime()) {
    return `Your 15 minutes start when you open at ${formatDueFull(item.acceptStartsAt)}. You can answer now.`;
  }
  const seconds = Math.max(0, Math.ceil((Date.parse(item.expiresAt) - now.getTime()) / 1000));
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return item.actionBy === "client" ? `Client has ${time}` : `Answer in ${time}`;
}

export function jobDetails(job: NewJob) {
  const rows: [string, string][] = [["Product", job.service.name]];
  const finishing: string[] = [];
  const { measurement, service } = job;
  let complete = job.files.length > 0 && (!service.measureUnit || !!measurement);
  if (measurement && service.measureUnit) {
    const w = measurement.width / 1000;
    const h = measurement.height / 1000;
    const area = service.measureUnit === "ft" ? ` (${measurement.width * measurement.height / 1000000} sq ft)` : "";
    rows.push(["Size", `${w} × ${h} ${service.measureUnit}${area}`]);
  }
  for (const control of service.controls) {
    const selected = job.specs[control.key];
    const label = control.options.find((option) => option.id === selected)?.label;
    if (!label) {
      if (!control.optional || selected != null) complete = false;
    } else if (control.key === "box" && control.label === "Product") {
      // Sized listings name the family on the service and the actual product on the box.
      rows[0] = ["Product", label];
    } else if (control.key === "layout" && isPrintLayoutCode(selected)) {
      rows.push([control.label, PRINT_LAYOUT_LABEL[selected]]);
    } else if (control.optional) finishing.push(label);
    else rows.push([control.label, label]);
  }
  if (finishing.length) rows.push(["Finishing", finishing.join(", ")]);
  if (job.sizeCounts) rows.push(["Sizes", Object.entries(job.sizeCounts).map(([size, n]) => `${size} × ${n}`).join(", ")]);
  rows.push(["Quantity", String(job.quantity)]);
  return { rows, complete };
}
