import { render, screen, within } from "@testing-library/react-native";
import { Dimensions } from "react-native";

import { onTheWayStacks } from "@/components/express/OnTheWayCard";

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

/** Report 83C6494A: a client who opted into I'm on my way, now walking over with ₱43.50 cash. */
const onTheWay = (collect: number, extra: Record<string, unknown> = {}) =>
  ({
    id: "ord_pin", title: "Express print", state: "ready_for_dispatch", timeline: [],
    clientId: "client_1", supplierId: "shop", riderId: null, productId: "p",
    quantity: 1, size: "", material: "", deadline: null, address: "", zone: "",
    totalMinor: 4350, deliveryFeeMinor: 0, paymentMethod: null, paymentStatus: "pending",
    promisedDate: null, artworkName: null, createdAt: "2026-11-27T06:00:00Z", updatedAt: "2026-11-27T06:00:00Z",
    orderType: "express", fulfillmentMode: "pickup",
    expressOrder: {
      status: "ready",
      pickupHandover: "on_my_way_pin",
      onMyWay: { at: "2026-11-27T07:20:00Z", walkMinutes: 6, clientLabel: "Mara L." },
      pickupPinIssued: true,
      pickupPinLocked: false,
      counterCollection: { amountMinor: collect },
      printSettings: [{ fileId: "f1", copies: 1, paper: "a4", colour: "bw", pages: { printed: 12, total: 12 } }],
      ...extra,
    },
  }) as api.Order;

// dev-vouchercash-20261218 failure 4: at text 2.0 the ON THE WAY badge squeezed the name, walk and
// cash into a column a word wide, and after Hand over the fixed action covered the PIN prompt with
// the keypad below the screen and nothing that scrolled.
it("stacks the badge and scrolls the PIN prompt and keypad above the hand-over button at text 2.0", async () => {
  Dimensions.set({ window: { width: 360, height: 800, scale: 2, fontScale: 2 } });
  (api.getOrder as jest.Mock).mockResolvedValue(onTheWay(4350));
  await render(<CounterCodeScreen />);
  expect(await screen.findByTestId("on-the-way-stacked")).toBeTruthy();
  expect(screen.getByText("Mara L. is on the way")).toBeTruthy();
  expect(screen.getByText("~6 min · 12 pages · A4 · B&W · collect ₱43.50 cash")).toBeTruthy();
  const scroll = screen.getByTestId("pin-hand-over-scroll");
  expect(within(scroll).getByText("Ask for the 6-digit pickup PIN")).toBeTruthy();
  expect(within(scroll).getByTestId("number-pad")).toBeTruthy();
  expect(within(scroll).queryByTestId("pin-hand-over-button")).toBeNull();
  expect(screen.getByTestId("pin-hand-over-button")).toBeTruthy();
});

describe("onTheWayStacks", () => {
  it("keeps the badge beside the words at normal text on a 360 phone", () => {
    expect(onTheWayStacks(360, 1)).toBe(false);
  });
  it.each([[360, 1.35], [360, 2], [320, 1]])("stacks at %i wide, text %f", (width, scale) => {
    expect(onTheWayStacks(width, scale)).toBe(true);
  });
});
