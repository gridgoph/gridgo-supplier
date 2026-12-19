import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { AccessibilityInfo, Dimensions, Platform, ScrollView } from "react-native";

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

/** Astra, 18 Dec (supplier 4999e59, 360×800, text 2.0): a client on the way with ₱43.50 cash. */
const onTheWay = () =>
  ({
    id: "ord_pin", title: "Express print", state: "ready_for_dispatch", timeline: [],
    clientId: "client_1", supplierId: "shop", riderId: null, productId: "p",
    quantity: 1, size: "", material: "", deadline: null, address: "", zone: "",
    totalMinor: 4350, deliveryFeeMinor: 0, paymentMethod: null, paymentStatus: "pending",
    promisedDate: null, artworkName: null, createdAt: "2026-11-27T06:00:00Z", updatedAt: "2026-11-27T06:00:00Z",
    orderType: "express", fulfillmentMode: "pickup",
    expressOrder: {
      status: "ready", pickupHandover: "on_my_way_pin",
      onMyWay: { at: "2026-11-27T07:20:00Z", walkMinutes: 6, clientLabel: "Mara L." },
      pickupPinIssued: true, pickupPinLocked: false, counterCollection: { amountMinor: 4350 },
      printSettings: [{ fileId: "f1", copies: 1, paper: "a4", colour: "bw", pages: { printed: 12, total: 12 } }],
    },
  }) as api.Order;

const scrollTo = jest.fn();
(ScrollView.prototype as unknown as { scrollTo: jest.Mock }).scrollTo = scrollTo;

async function open() {
  Dimensions.set({ window: { width: 360, height: 800, scale: 2, fontScale: 2 } });
  (api.getOrder as jest.Mock).mockResolvedValue(onTheWay());
  const view = await render(<CounterCodeScreen />);
  await screen.findByText("Ask for the 6-digit pickup PIN");
  // Where the PIN sits in the scroll at text 2.0, under the stacked on-the-way card.
  await fireEvent(screen.getByTestId("pin-group"), "layout", { nativeEvent: { layout: { x: 0, y: 420, width: 328, height: 200 } } });
  return view;
}

async function typePin(pin: string) {
  for (const digit of pin) await fireEvent.press(screen.getByTestId(`number-pad-${digit}`));
}

async function handOver() {
  await fireEvent.press(screen.getByTestId("pin-hand-over-button"));
}

/** The message sits in the PIN group, above the pad, as an assertive alert. */
function expectAlertUnderPin(text: string) {
  const group = screen.getByTestId("pin-group");
  const line = within(group).getByText(text);
  expect(line).toBeTruthy();
  expect(within(screen.getByTestId("number-pad")).queryByText(text)).toBeNull();
  // ErrorNotice's own container carries the alert role and the assertive live region.
  type Node = { props: Record<string, unknown>; parent: Node | null };
  let node = line as unknown as Node | null;
  while (node && node.props.accessibilityRole !== "alert") node = node.parent;
  expect(node?.props.accessibilityLiveRegion).toBe("assertive");
}

beforeEach(() => jest.clearAllMocks());

it("shows a blank PIN's message under the boxes and scrolls it into view, sending nothing", async () => {
  const view = await open();
  await handOver();
  expect(api.handOverWithPin).not.toHaveBeenCalled();
  expectAlertUnderPin("Type all 6 numbers of the PIN.");
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 412, animated: true });
  // The pad and the action are still there to finish the hand-over.
  expect(screen.getByTestId("number-pad")).toBeTruthy();
  expect(screen.getByTestId("pin-hand-over-button")).toBeTruthy();
  await view.unmount();
});

it("says it again, and scrolls again, on a second tap with a partial PIN", async () => {
  const view = await open();
  await handOver();
  await typePin("482");
  // Typing clears the message.
  expect(screen.queryByText("Type all 6 numbers of the PIN.")).toBeNull();
  scrollTo.mockClear();
  await handOver();
  expect(api.handOverWithPin).not.toHaveBeenCalled();
  expectAlertUnderPin("Type all 6 numbers of the PIN.");
  expect(scrollTo).toHaveBeenCalledTimes(1);
  await view.unmount();
});

it("shows a wrong PIN (GRIDGO 409) under the boxes, in view and announced", async () => {
  (api.handOverWithPin as jest.Mock).mockRejectedValue(
    new api.ApiError(409, { error: "express_pickup_code_mismatch", attemptsLeft: 7 }),
  );
  const view = await open();
  await typePin("111111");
  await handOver();
  expect(api.handOverWithPin).toHaveBeenCalledWith("ord_pin", "111111", true);
  const wrong = await within(screen.getByTestId("pin-group")).findByTestId("pin-wrong");
  expect(wrong).toHaveTextContent("Wrong PIN. Nothing was handed over. 7 tries left.");
  expect(wrong.props.accessibilityRole).toBe("alert");
  expect(wrong.props.accessibilityLiveRegion).toBe("assertive");
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 412, animated: true });
  expect(screen.getByTestId("pin-hand-over-button")).toBeTruthy();
  await view.unmount();
});

// Review of #451: a reflex tap after a 409 must not stack two errors or re-read the stale one.
it("shows only the blank-PIN message when Hand over is tapped again after a wrong PIN", async () => {
  (api.handOverWithPin as jest.Mock).mockRejectedValue(
    new api.ApiError(409, { error: "express_pickup_code_mismatch", attemptsLeft: 7 }),
  );
  const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
  const os = Platform.OS;
  Object.defineProperty(Platform, "OS", { value: "ios", configurable: true });
  try {
    const view = await open();
    await typePin("111111");
    await handOver();
    expect(await screen.findByTestId("pin-wrong")).toBeTruthy();
    expect(announce).toHaveBeenLastCalledWith("Wrong PIN. Nothing was handed over. 7 tries left.");
    announce.mockClear();

    await handOver();
    expect(api.handOverWithPin).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("pin-wrong")).toBeNull();
    expectAlertUnderPin("Type all 6 numbers of the PIN.");
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith("Type all 6 numbers of the PIN.");
    await view.unmount();
  } finally {
    Object.defineProperty(Platform, "OS", { value: os, configurable: true });
    announce.mockRestore();
  }
});

it("announces the message on iOS, which has no live regions", async () => {
  const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
  const os = Platform.OS;
  Object.defineProperty(Platform, "OS", { value: "ios", configurable: true });
  try {
    const view = await open();
    await handOver();
    expect(announce).toHaveBeenCalledWith("Type all 6 numbers of the PIN.");
    await view.unmount();
  } finally {
    Object.defineProperty(Platform, "OS", { value: os, configurable: true });
    announce.mockRestore();
  }
});

it("hands over with a valid PIN and shows no message", async () => {
  (api.handOverWithPin as jest.Mock).mockResolvedValue(undefined);
  const view = await open();
  await typePin("482917");
  await handOver();
  expect(api.handOverWithPin).toHaveBeenCalledWith("ord_pin", "482917", true);
  expect(await screen.findByTestId("counter-code-done")).toBeTruthy();
  expect(scrollTo).not.toHaveBeenCalled();
  await act(async () => undefined);
  await view.unmount();
});
