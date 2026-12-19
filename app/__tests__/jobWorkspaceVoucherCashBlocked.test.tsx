import { render, screen } from "@testing-library/react-native";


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

for (const state of ["ready_for_dispatch", "production"]) {
  it(`shows only GRIDGO's message on a blocked job in ${state}: no rider, cash, step or cancel`, async () => {
    (getOrder as jest.Mock).mockResolvedValue(blocked(state));
    const view = await render(<JobWorkspaceScreen />);
    expect(await screen.findByText(MESSAGE)).toBeTruthy();
    expect(screen.queryByText("Waiting on a rider")).toBeNull();
    expect(screen.queryByText(/Cash to collect/)).toBeNull();
    expect(screen.queryByText("Ready for the client")).toBeNull();
    expect(screen.queryByText("Start production")).toBeNull();
    expect(screen.queryByText("Cancel this job")).toBeNull();
    expect(screen.queryByText("Late")).toBeNull();
    await view.unmount();
  });
}
