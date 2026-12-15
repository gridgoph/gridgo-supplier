import { isPrintLayoutCode, PRINT_LAYOUT_LABEL } from "@/lib/printLayout";
import type { Notification, Settings } from "@/lib/api";
import { formatDueFull } from "@/lib/dates";
import { readUsualProductionTime, timeLabel } from "@/lib/productionDays";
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
export type NewDeal = Deal & Timing & {
  regularShopPayMinor?: number;
  rushShopPayMinor?: number | null;
  usualProductionDays?: number | null;
  usualProductionHours?: number | null;
  neededBy?: string | null;
  anotherShopOffered?: boolean;
};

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
  request: {
    date: string;
    usualReadyAt: string | null;
    job: NewJob;
  };
};

export type NewReply =
  | { action: "accept"; fileChecked: true }
  | { action: "decline"; reason?: "too_rush" }
  | { action: "message"; text: string }
  | { action: "offer"; fileChecked: true; unitMinor: number; readyAt: string; note?: string }
  | { action: "accept_counter"; counterId: string };

// A printer estimate is not a client deadline. Before agreement a dated
// request can have just the requested calendar day in Manila.
export function neededByLabel({ deal, request: { date } }: NewOrder) {
  const neededBy = deal.neededBy ?? (deal.status === "agreed" ? deal.readyAt : null);
  const hasTime = !!neededBy && Number.isFinite(Date.parse(neededBy));
  const at = new Date(hasTime ? neededBy : `${date}T00:00:00+08:00`);
  const day = at.toLocaleDateString("en-US", {
    timeZone: "Asia/Manila", weekday: "short", month: "short", day: "numeric",
  });
  if (!hasTime) return day;
  const time = at.toLocaleTimeString("en-US", {
    timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit", hour12: true,
  });
  return `${day} · ${time}`;
}

export function usualTimeLabel({ deal, request: { usualReadyAt } }: NewOrder) {
  const time = readUsualProductionTime(deal);
  if (time) {
    const duration = time.unit === "days" ? `${time.days} ${time.days === 1 ? "day" : "days"}` : timeLabel(time);
    return `Your usual time for this is ${duration}`;
  }
  return usualReadyAt ? `Usually ready ${formatDueFull(usualReadyAt)}` : null;
}

// Expiry alone does not mean GRIDGO found a replacement. Only an actual
// order enters performance tracking, even if the client had agreed to a price.
export function closedRequestBody(deal: NewDeal) {
  if (deal.orderId || deal.status === "ordered") return "Wait for the job to appear in Jobs before printing.";
  if (deal.status === "cancelled") return "The client cancelled before placing the order. There’s nothing to print. This does not count against you.";
  if (deal.anotherShopOffered === true) return "The client was offered another shop. This does not count against you.";
  if (deal.status === "declined") return "The client can choose another shop or a later date. This does not count against you.";
  return "Time ran out before the order was placed. There’s nothing to print. This does not count against you.";
}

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
