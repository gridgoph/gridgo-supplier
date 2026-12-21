import { render, screen } from "@testing-library/react-native";

import JobWorkspaceScreen from "@/app/job/[id]/index";
import { JobCard } from "@/components/JobCard";
import type { MilestoneCode, Order, PayoutMilestone } from "@/lib/api";
import { getOrder } from "@/lib/api";
import { formatDueFull } from "@/lib/dates";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), navigate: jest.fn() },
  useLocalSearchParams: () => ({ id: "ord_1" }),
  useNavigation: () => ({ setOptions: jest.fn() }),
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(callback, [callback]);
  },
}));

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  getMyProductionLapses: jest.fn(async () => ({ lapses: [] })),
  listCalls: jest.fn(async () => []),
  getFile: jest.fn(async (fileId: string) => ({ fileId, originalFilename: `${fileId}.jpg`, detectedContentType: "image/jpeg" })),
  getDownloadUrl: jest.fn(async (fileId: string) => ({
    fileId,
    url: `https://example.test/${fileId}.jpg`,
    expiresAt: "2099-01-01T00:00:00.000Z",
    expiresInSeconds: 300,
  })),
}));

const SHARES: Record<MilestoneCode, number> = { printing: 50, packaging_qc: 15, delivered: 25, retention: 10 };

function milestones(status: PayoutMilestone["status"]): PayoutMilestone[] {
  return (Object.keys(SHARES) as MilestoneCode[]).map((code) => ({
    code,
    sharePercent: SHARES[code],
    amountMinor: Math.round((100000 * SHARES[code]) / 100),
    status,
    pofFileIds: ["file_pof"],
    releasedAt: status === "released" ? "2026-12-18T07:00:00.000Z" : null,
  }));
}

const HOUR = 3_600_000;
const DELIVERED_AT = new Date(Date.now() - 2 * HOUR).toISOString();

/** Astra's COD order 885C-48C8-B10B: paid out, finished early, its ready-by still 17 hours ahead. */
function job(partial: Partial<Order> = {}): Order {
  return {
    id: "ord_1", clientId: "user_client", supplierId: "user_supplier", riderId: "user_rider", state: "payout_released",
    productId: "prod_flyer", title: "COD flyers", quantity: 100, size: "A5", material: "", deadline: null,
    address: "Davao", zone: "davao_central", supplierPriceMinor: 100000, totalMinor: 120000, deliveryFeeMinor: 0,
    paymentMethod: "cash_on_delivery", payoutMilestones: milestones("released"), payoutHold: false,
    readyBy: new Date(Date.now() + 17 * HOUR).toISOString(), fulfillmentMode: "delivery",
    promisedDate: null, artworkName: null, createdAt: "2026-12-17T00:00:00.000Z", updatedAt: DELIVERED_AT,
    tracker: {
      version: 1, status: "delivered", readyBy: null,
      steps: [
        { key: "sent", status: "done", at: "2026-12-17T00:00:00.000Z" },
        { key: "ready", status: "done", at: new Date(Date.now() - 5 * HOUR).toISOString() },
        { key: "delivered", status: "done", at: DELIVERED_AT },
      ],
    },
    timeline: [],
    ...partial,
  } as Order;
}

afterEach(() => jest.clearAllMocks());

for (const state of ["payout_released", "completed", "issue_window_open"]) {
  it(`says when a ${state} job was delivered, never Due in or Ready by`, async () => {
    (getOrder as jest.Mock).mockResolvedValue(job({ state }));
    const view = await render(<JobWorkspaceScreen />);
    expect(await screen.findByTestId("job-finished-at")).toHaveTextContent(`Delivered ${formatDueFull(DELIVERED_AT)}`);
    expect(screen.queryByText(/Due in/)).toBeNull();
    expect(screen.queryAllByText(/Ready by /)).toHaveLength(0);
    await view.unmount();
  });
}

it("says when a cancelled job was cancelled", async () => {
  const at = new Date(Date.now() - HOUR).toISOString();
  (getOrder as jest.Mock).mockResolvedValue(
    job({ state: "cancelled", tracker: undefined, payoutMilestones: milestones("pending_pof"), cancelledAt: at } as Partial<Order>),
  );
  const view = await render(<JobWorkspaceScreen />);
  expect(await screen.findByTestId("job-finished-at")).toHaveTextContent(`Cancelled ${formatDueFull(at)}`);
  expect(screen.queryByText(/Due in/)).toBeNull();
  await view.unmount();
});

it("keeps Ready by and Due in on live work", async () => {
  (getOrder as jest.Mock).mockResolvedValue(
    job({ state: "production", tracker: undefined, payoutMilestones: milestones("pending_pof") }),
  );
  const view = await render(<JobWorkspaceScreen />);
  expect((await screen.findAllByText(/^Ready by /)).length).toBeGreaterThan(0);
  expect(screen.getByText("Due in 17 hours")).toBeTruthy();
  expect(screen.queryByTestId("job-finished-at")).toBeNull();
  await view.unmount();
});

it("the job card of a finished job says when it was delivered, not its ready-by", async () => {
  const view = await render(<JobCard job={job()} />);
  expect(screen.getByText(`Delivered ${formatDueFull(DELIVERED_AT)}`)).toBeTruthy();
  expect(screen.queryByText(/Ready by/)).toBeNull();
  await view.unmount();
});
