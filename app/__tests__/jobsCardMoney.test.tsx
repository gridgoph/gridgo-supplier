import { fireEvent, render, screen } from "@testing-library/react-native";
import JobsScreen from "@/app/(tabs)/jobs";
import * as api from "@/lib/api";
import type { Order, ProductionItem } from "@/lib/api";

jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  useFocusEffect: (callback: () => void) => {
    jest.requireActual("react").useEffect(callback, [callback]);
  },
}));
jest.mock("@/lib/api", () => ({ ...jest.requireActual("@/lib/api"), listJobs: jest.fn() }));

const item: ProductionItem = {
  id: "line_1", itemName: "Flyers", quantity: 100, pricingUnit: "per_piece",
  packageQty: null, measurement: null, structuredSpec: { material: "gloss_paper" },
  options: [{ groupName: "Size", label: "A5" }], artworkFileId: null, mockupFileId: null,
};
const job: Order = {
  id: "ord_12345678", clientId: "client", supplierId: "supplier", riderId: null,
  state: "out_for_delivery", productId: "flyers", title: "Flyers", quantity: 100,
  size: "", material: "", deadline: null, address: "", zone: "",
  supplierPriceMinor: 40000, totalMinor: 51500, deliveryFeeMinor: 1500,
  paymentMethod: null, paymentStatus: "paid", promisedDate: null, artworkName: null,
  createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z", timeline: [],
  productionItems: [item],
};

it("shows the shop amount and selected size even while a job waits on someone else", async () => {
  jest.mocked(api.listJobs).mockResolvedValue([job]);
  await render(<JobsScreen />);
  expect(await screen.findByText("IN FLIGHT")).toBeTruthy();
  expect(screen.getByText(/100 × A5 · gloss paper · ₱400\.00/)).toBeTruthy();
  expect(screen.queryByText(/₱515\.00/)).toBeNull();
});

it("tags a finished job under Needs you with what it needs, not Completed (UX review S-05)", async () => {
  const owesPhoto: Order = {
    ...job,
    id: "ord_87654321",
    state: "completed",
    payoutPlanVersion: 2,
    payoutMilestones: [
      { code: "production_started", label: "Start of production", sharePercent: 40, releaseRequires: "shop_proof",
        amountMinor: 16000, status: "pending_pof", pofFileIds: [], releasedAt: null },
      { code: "delivered", label: "Delivered", sharePercent: 35, releaseRequires: "delivery_proof",
        amountMinor: 14000, status: "released", pofFileIds: ["f1"], releasedAt: null },
    ],
  } as Order;
  jest.mocked(api.listJobs).mockResolvedValue([owesPhoto]);
  await render(<JobsScreen />);
  expect(await screen.findByText("NEEDS YOU")).toBeTruthy();
  expect(screen.getByText("Photo needed")).toBeTruthy();
  expect(screen.queryByText("Completed")).toBeNull();
});

it("shows an accepted Express job awaiting payment with Waiting for payment and under the Waiting on client filter", async () => {
  const awaitingExpress: Order = {
    ...job,
    id: "ord_express_awaiting",
    title: "Express documents",
    state: "awaiting_initial_payment",
    orderType: "express",
    fulfillmentMode: "pickup",
    supplierPriceMinor: 2400,
    payments: { initial: { amountMinor: 2400, method: "qr_manual", status: "not_submitted", submittedAt: null, confirmedAt: null, confirmationSource: null } },
    shopAcceptance: { assignedAt: "2026-12-11T00:52:33Z", deadlineAt: "2026-12-11T00:53:33Z", workingMinutes: 1, status: "accepted" },
    expressOrder: { status: "accepted", acceptFlow: 2, printSettings: [] },
  } as Order;
  jest.mocked(api.listJobs).mockResolvedValue([job, awaitingExpress]);
  await render(<JobsScreen />);
  expect(await screen.findByText("Express documents")).toBeTruthy();
  expect(screen.getByText("Waiting for payment")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Waiting on client, 1" }));
  expect(screen.getByText("Express documents")).toBeTruthy();
  expect(screen.queryByText("Flyers")).toBeNull();
});
