import { fireEvent, render, screen } from "@testing-library/react-native";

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

async function typePin(pin: string) {
  for (const digit of pin) await fireEvent.press(screen.getByTestId(`number-pad-${digit}`));
}

beforeEach(() => {
  jest.clearAllMocks();
  (api.getOrder as jest.Mock).mockResolvedValue(onTheWay(4350));
});

describe("PIN hand-over (report 83C6494A)", () => {
  it("shows who is coming, the walk and the cash, then hands over with cash received", async () => {
    (api.handOverWithPin as jest.Mock).mockResolvedValue(undefined);
    const view = await render(<CounterCodeScreen />);
    expect(await screen.findByText("Mara L. is on the way")).toBeTruthy();
    expect(screen.getByText("~6 min · 12 pages · A4 · B&W · collect ₱43.50 cash")).toBeTruthy();
    expect(screen.getByText("ON THE WAY")).toBeTruthy();
    expect(screen.getByText("Ask for the 6-digit pickup PIN")).toBeTruthy();
    expect(screen.getByText("Hand over · cash received")).toBeTruthy();
    expect(screen.getByText("Itugyan na")).toBeTruthy();

    await typePin("482917");
    // The PIN never sends itself: the tap is what says the cash is in the drawer.
    expect(api.handOverWithPin).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("pin-hand-over-button"));
    expect(api.handOverWithPin).toHaveBeenCalledWith("ord_pin", "482917", true);
    expect(await screen.findByTestId("counter-code-done")).toBeTruthy();
    expect(screen.getByText("Cash received.")).toBeTruthy();
    expect(api.enterCounterCode).not.toHaveBeenCalled();
    await view.unmount();
  });

  it("says Hand over, and confirms no cash, when the client already paid", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(onTheWay(0));
    (api.handOverWithPin as jest.Mock).mockResolvedValue(undefined);
    const view = await render(<CounterCodeScreen />);
    expect(await screen.findByText("~6 min · 12 pages · A4 · B&W")).toBeTruthy();
    expect(screen.getByText("Hand over")).toBeTruthy();
    expect(screen.queryByText("Hand over · cash received")).toBeNull();
    // The report's Bisaya line belongs to the cash hand-over only.
    expect(screen.queryByText("Itugyan na")).toBeNull();
    await typePin("000123");
    await fireEvent.press(screen.getByTestId("pin-hand-over-button"));
    expect(api.handOverWithPin).toHaveBeenCalledWith("ord_pin", "000123", false);
    expect(await screen.findByTestId("counter-code-done")).toBeTruthy();
    expect(screen.queryByText("Cash received.")).toBeNull();
    await view.unmount();
  });

  it("hands nothing over on a wrong PIN and says how many tries are left", async () => {
    (api.handOverWithPin as jest.Mock).mockRejectedValue(
      new api.ApiError(409, { error: "express_pickup_code_mismatch", attemptsLeft: 7 }),
    );
    const view = await render(<CounterCodeScreen />);
    await screen.findByText("Mara L. is on the way");
    await typePin("111111");
    await fireEvent.press(screen.getByTestId("pin-hand-over-button"));
    expect(await screen.findByText("Wrong PIN. Nothing was handed over. 7 tries left.")).toBeTruthy();
    expect(screen.queryByTestId("counter-code-done")).toBeNull();
    expect(screen.getByTestId("pin-input").props.value).toBe("");
    await view.unmount();
  });

  it("does not send fewer than six numbers", async () => {
    const view = await render(<CounterCodeScreen />);
    await screen.findByText("Mara L. is on the way");
    await typePin("482");
    await fireEvent.press(screen.getByTestId("pin-hand-over-button"));
    expect(api.handOverWithPin).not.toHaveBeenCalled();
    expect(screen.getByText("Type all 6 numbers of the PIN.")).toBeTruthy();
    await view.unmount();
  });

  it("offers no hand-over at all once GRIDGO has locked the PIN", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(onTheWay(4350, { pickupPinLocked: true }));
    const view = await render(<CounterCodeScreen />);
    expect(await screen.findByTestId("pin-locked")).toBeTruthy();
    expect(screen.queryByTestId("pin-hand-over-button")).toBeNull();
    expect(screen.queryByTestId("number-pad")).toBeNull();
    await view.unmount();
  });

  it("locks when GRIDGO answers the tenth wrong PIN", async () => {
    (api.handOverWithPin as jest.Mock).mockRejectedValue(new api.ApiError(423, { error: "express_pickup_pin_locked" }));
    const view = await render(<CounterCodeScreen />);
    await screen.findByText("Mara L. is on the way");
    await typePin("999999");
    await fireEvent.press(screen.getByTestId("pin-hand-over-button"));
    expect(await screen.findByTestId("pin-locked")).toBeTruthy();
    expect(screen.queryByTestId("pin-hand-over-button")).toBeNull();
    await view.unmount();
  });

  it("waits for the client when they have not tapped I'm on my way", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(
      onTheWay(0, { onMyWay: null, pickupPinIssued: false, counterCollection: undefined }),
    );
    (api.handOverWithPin as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "express_pickup_pin_not_issued" }));
    const view = await render(<CounterCodeScreen />);
    expect(await screen.findByText("Waiting for the client")).toBeTruthy();
    await typePin("123456");
    await fireEvent.press(screen.getByTestId("pin-hand-over-button"));
    expect(await screen.findByText("The client has no PIN yet. It shows on their phone when they tap I'm on my way.")).toBeTruthy();
    await view.unmount();
  });

  it("keeps the counter code for an order placed before the opt-in", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue({
      ...onTheWay(0),
      expressOrder: { status: "ready", pickupHandover: "counter_code", printSettings: [] },
    });
    const view = await render(<CounterCodeScreen />);
    expect(await screen.findByTestId("counter-code-input")).toBeTruthy();
    expect(screen.queryByTestId("pin-hand-over")).toBeNull();
    await view.unmount();
  });
});
