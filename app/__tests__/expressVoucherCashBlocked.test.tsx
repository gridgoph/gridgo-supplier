import { render, screen } from "@testing-library/react-native";

import CounterCodeScreen from "@/app/job/[id]/counter-code";
import * as api from "@/lib/api";

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), navigate: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => ({ id: "ord_pin" }),
  useFocusEffect: (callback: () => void) => { jest.requireActual("react").useEffect(callback, [callback]); },
}));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  enterCounterCode: jest.fn(),
  handOverWithPin: jest.fn(),
}));

const MESSAGE =
  "Do not take cash or hand this order over: the voucher pays part of the printing. GRIDGO will close it. This does not count against your shop.";

/** Astra, 18 Dec: the client tapped I'm on my way before the order was blocked; an older copy still says so. */
const blockedOnTheWay = () =>
  ({
    id: "ord_pin", title: "Express print", state: "ready_for_dispatch", timeline: [],
    clientId: "client_1", supplierId: "shop", riderId: null, productId: "p",
    quantity: 1, size: "", material: "", deadline: null, address: "", zone: "",
    totalMinor: 2350, deliveryFeeMinor: 0, paymentMethod: null, paymentStatus: "pending",
    promisedDate: null, artworkName: null, createdAt: "2026-12-18T06:00:00Z", updatedAt: "2026-12-18T06:00:00Z",
    orderType: "express", fulfillmentMode: "pickup",
    expressOrder: {
      status: "ready",
      pickupHandover: "on_my_way_pin",
      onMyWay: { at: "2026-12-18T07:20:00Z", walkMinutes: 6, clientLabel: "Mara L." },
      pickupPinIssued: true,
      pickupPinLocked: false,
      counterCollection: { amountMinor: 2350 },
      voucherCashBlocked: { reason: "voucher_pays_shop", code: "express_voucher_cash_unavailable", nextStep: "do_not_hand_over", recovery: null, message: MESSAGE },
      printSettings: [{ fileId: "f1", copies: 1, paper: "a4", colour: "bw", pages: { printed: 12, total: 12 } }],
    },
  }) as api.Order;

it("tells the counter not to hand over, with no client on the way, no PIN entry and no cash", async () => {
  (api.getOrder as jest.Mock).mockResolvedValue(blockedOnTheWay());
  const view = await render(<CounterCodeScreen />);
  expect(await screen.findByText(MESSAGE)).toBeTruthy();
  expect(screen.queryByText("Mara L. is on the way")).toBeNull();
  expect(screen.queryByText("ON THE WAY")).toBeNull();
  expect(screen.queryByText(/collect ₱/)).toBeNull();
  expect(screen.queryByText("Ask for the 6-digit pickup PIN")).toBeNull();
  expect(screen.queryByText("Hand over · cash received")).toBeNull();
  expect(screen.queryByTestId("number-pad-1")).toBeNull();
  expect(api.handOverWithPin).not.toHaveBeenCalled();
  await view.unmount();
});
