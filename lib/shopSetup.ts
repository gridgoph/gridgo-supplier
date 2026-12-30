import type { Href } from "expo-router";
import { serverNow } from "@/lib/serverClock";
import { priceDiscussionOf } from "@/lib/priceDiscussion";
import type { Order } from "@/lib/api";

export const SETUP_KEYS = ["hours", "prices", "payoutQr", "photo"] as const;
export type SetupKey = (typeof SETUP_KEYS)[number];
export type ShopSetup = {
  shopId: string;
  steps: { key: SetupKey; done: boolean }[];
  completed: number;
  total: number;
  current: SetupKey | null;
  currentNumber: number | null;
  complete: boolean;
  snoozedUntil: string | null;
  jobWaiting: boolean;
  show: boolean;
};

/** Reject stale shop IDs and inconsistent progress rather than guessing a next step. */
export function readShopSetup(raw: unknown, shopId: string): ShopSetup {
  const setup = (raw as { setup?: ShopSetup } | null)?.setup;
  if (!setup || setup.shopId !== shopId || setup.total !== SETUP_KEYS.length ||
      !Array.isArray(setup.steps) || setup.steps.length !== setup.total ||
      !SETUP_KEYS.every((key, index) => setup.steps[index]?.key === key && typeof setup.steps[index].done === "boolean") ||
      typeof setup.show !== "boolean" || typeof setup.jobWaiting !== "boolean" ||
      (setup.snoozedUntil !== null && (typeof setup.snoozedUntil !== "string" || !Number.isFinite(Date.parse(setup.snoozedUntil))))) {
    throw new Error("Invalid shop setup");
  }
  const next = setup.steps.findIndex((step) => !step.done);
  if (setup.completed !== setup.steps.filter((step) => step.done).length || setup.complete !== (next === -1) ||
      setup.current !== (setup.steps[next]?.key ?? null) || setup.currentNumber !== (next < 0 ? null : next + 1)) {
    throw new Error("Invalid shop setup progress");
  }
  return setup;
}

export function waitingJob(job: Pick<Order, "state" | "shopAcceptance" | "expressOrder">) {
  if (job.state !== "supplier_assigned") return false;
  const status = job.shopAcceptance?.status;
  if (status === "discussing") {
    const discussion = priceDiscussionOf(job);
    return discussion?.status === "discussing" && Date.parse(discussion.deadlineAt ?? "") > serverNow().getTime();
  }
  return !status || (status === "pending" && !(Date.parse(job.shopAcceptance?.deadlineAt ?? "") <= serverNow().getTime()));
}

export function canOfferSetup(setup: ShopSetup, busy: boolean, manual = false) {
  return !busy && !setup.complete && !setup.jobWaiting &&
    (manual || (setup.show && !setup.snoozedUntil));
}

export function setupHref(key: SetupKey): Href {
  switch (key) {
    case "hours": return { pathname: "/shop-hours", params: { setup: "1", checklist: "1" } };
    case "prices": return "/paper-prices?checklist=1" as Href;
    case "payoutQr": return "/payout-account";
    case "photo": return "/shop-photos" as Href;
  }
}

export const setupCopy = {
  hours: {
    label: "Opening hours", title: "Set your opening hours", badge: "Needed for the map",
    body: "Clients only see you as open during these hours.",
    local: "Ibutang ang oras sa imong tindahan.", action: "Set hours now, 1 min",
  },
  prices: {
    label: "Your prices", title: "Set your prices", badge: "Recommended",
    body: "You’re on GRIDGO market prices. If your prices are different, set your own so clients see the right total.",
    local: "Ibutang ang imong presyo.", action: "Set my prices, 2 min",
  },
  payoutQr: {
    label: "Payout QR", title: "Add your payout QR", badge: "Needed to get paid",
    body: "Upload your e-wallet or bank QR so GRIDGO can send your earnings. You can’t get paid until this is done.",
    local: "I-upload ang imong QR.", action: "Upload QR, 1 min",
  },
  photo: {
    label: "Shop photo", title: "Add a photo of your shopfront", badge: "Recommended",
    body: "Clients find you faster when they know what to look for.",
    local: null, action: "Add a photo, 1 min",
  },
};
