import { render, screen } from "@testing-library/react-native";
import { Dimensions } from "react-native";


import JobWorkspaceScreen from "@/app/job/[id]/index";
import type { MilestoneCode, Order, PayoutMilestone } from "@/lib/api";
import { getOrder } from "@/lib/api";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), navigate: jest.fn() },
  useLocalSearchParams: () => ({ id: "ord_1" }),
  useNavigation: () => ({ setOptions: jest.fn() }),
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(callback, [callback]);
  },
}));

// The rider-on-the-way map asks OSRM for a road; a test never reaches the internet.
jest.mock("@/lib/osrm", () => ({
  ...jest.requireActual("@/lib/osrm"),
  fetchRoute: jest.fn(async (from: { lat: number; lng: number }, to: { lat: number; lng: number }) =>
    jest.requireActual("@/lib/osrm").fallbackRoute(from, to),
  ),
}));

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  getRiderApproach: jest.fn(async () => ({
    ping: { lat: 7.09, lng: 125.6, at: new Date().toISOString() },
    shop: { lat: 7.0731, lng: 125.6128 },
    hidden: null,
  })),
  getMyProductionLapses: jest.fn(async () => ({ lapses: [] })),
  listCalls: jest.fn(async () => []),
  getFile: jest.fn(async (fileId: string) => ({
    fileId,
    originalFilename: `${fileId}.jpg`,
    detectedContentType: fileId === "file_pdf" ? "application/pdf" : "image/jpeg",
    declaredContentType: "image/jpeg",
  })),
  getDownloadUrl: jest.fn(async (fileId: string) => ({
    fileId,
    url: `https://example.test/${fileId}.jpg`,
    expiresAt: "2099-01-01T00:00:00.000Z",
    expiresInSeconds: 300,
  })),
}));

const SHARES: Record<MilestoneCode, number> = {
  printing: 50,
  packaging_qc: 15,
  delivered: 25,
  retention: 10,
};

function milestones(
  status: Partial<Record<MilestoneCode, PayoutMilestone["status"]>> = {},
  files: Partial<Record<MilestoneCode, string[]>> = {},
): PayoutMilestone[] {
  return (Object.keys(SHARES) as MilestoneCode[]).map((code) => ({
    code,
    sharePercent: SHARES[code],
    amountMinor: Math.round((100000 * SHARES[code]) / 100),
    status: status[code] ?? "pending_pof",
    pofFileIds: files[code] ?? [],
    releasedAt: null,
  }));
}

function job(partial: Partial<Order> = {}): Order {
  return {
    id: "ord_1", clientId: "user_client", supplierId: "user_supplier", riderId: null, state: "ready_for_dispatch",
    productId: "prod_express", title: "Express print", quantity: 1, size: "A4", material: "", deadline: "2026-12-17T10:00:00+08:00",
    address: "Davao", zone: "davao_central", supplierPriceMinor: 3600, totalMinor: 2350, deliveryFeeMinor: 0,
    paymentMethod: "counter_cash", paymentStatus: "cash_due", payoutMilestones: milestones(), payoutHold: false,
    promisedDate: null, artworkName: null, createdAt: "2026-12-18T00:00:00.000Z", updatedAt: "2026-12-18T00:00:00.000Z",
    timeline: [],
    ...partial,
  } as Order;
}

const MESSAGE =
  "Do not take cash or hand this order over: the voucher pays part of the printing. GRIDGO will close it. This does not count against your shop.";

/** Astra's order as gridgo-api 34e11bb sends it to the shop Owner (review of #444, S1, S3, S4). */
const blocked = (state: string) =>
  job({
    state,
    orderType: "express",
    fulfillmentMode: "pickup",
    payments: { initial: { method: "cash", status: "not_submitted", amountMinor: 2350 } },
    clientPayment: { methods: ["counter_cash", "voucher"], settlement: "daily" },
    expressOrder: {
      status: state === "ready_for_dispatch" ? "ready" : "printing", pickupHandover: "on_my_way_pin", onMyWay: null, pickupPinIssued: false,
      voucherCashBlocked: { reason: "voucher_pays_shop", code: "express_voucher_cash_unavailable", nextStep: "do_not_hand_over", recovery: null, message: MESSAGE },
      printSettings: [{ fileId: "f1", copies: 1, paper: "a4", colour: "bw", pages: { printed: 12, total: 12 } }],
    },
  } as unknown as Partial<Order>);

afterEach(() => jest.clearAllMocks());

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
/** The tracker GRIDGO sends with it: the job is printed and its ready step is current. */
const withTracker = (order: Order) =>
  ({
    ...order,
    tracker: {
      version: 1,
      status: "ready",
      readyBy: ago(10),
      steps: [
        { key: "sent", status: "done", at: ago(60) },
        { key: "accepted", status: "done", at: ago(58), byFirstName: "Joan" },
        { key: "printing", status: "done", at: ago(50), byFirstName: "Joan" },
        { key: "ready", status: "current", at: ago(10), byFirstName: "Joan" },
        { key: "picked_up", status: "upcoming", at: null },
      ],
      pickup: { handover: "on_my_way_pin" },
    },
  }) as unknown as Order;

// dev-vouchercash-20261218 failure 3: STEP 4 OF 6, "Pickup & packing", a current "Ready for
// pickup" and owner earnings "still to come" after the rider's delivery evidence stayed on a
// blocked job; at text 2.0 the stage and the report-problem label were cut.
it("shows a blocked job on hold: no step count, no ready-for-pickup, no payout promise", async () => {
  Dimensions.set({ window: { width: 360, height: 800, scale: 2, fontScale: 2 } });
  (getOrder as jest.Mock).mockResolvedValue(withTracker(blocked("ready_for_dispatch")));
  await render(<JobWorkspaceScreen />);
  expect(await screen.findByText(MESSAGE)).toBeTruthy();
  expect(screen.getByTestId("tracker-held-ready")).toBeTruthy();
  expect(screen.queryByText(/STEP \d/)).toBeNull();
  expect(screen.queryByText("Pickup & packing")).toBeNull();
  expect(screen.queryByText("Ready for pickup")).toBeNull();
  expect(screen.queryByText(/still to come/i)).toBeNull();
  expect(screen.queryByText(/delivery evidence/)).toBeNull();
  expect(screen.getByText("₱1,000.00 · on hold")).toBeTruthy();
  // The report-problem button grows with its label rather than cutting it at 44 pt.
  const report = screen.getByRole("button", { name: "Report a problem with this job" });
  expect(report.props.style).toEqual(expect.objectContaining({ height: "auto", minHeight: 44 }));
  // The earnings row opens on its own here: the amount on hold, never milestones waiting on a rider.
  expect(screen.getByText("Nothing is released while GRIDGO closes this order.")).toBeTruthy();
  expect(screen.getByTestId("earnings-cash-blocked")).toBeTruthy();
  expect(screen.queryByText(/delivery evidence/)).toBeNull();
});
