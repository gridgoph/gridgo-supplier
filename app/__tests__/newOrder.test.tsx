import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { Linking } from "react-native";
import NewOrderScreen from "@/app/new-order/[id]";
import * as api from "@/lib/api";
import { answerTime, type NewOrder } from "@/lib/newOrders";
import { resetServerClock } from "@/lib/serverClock";
import { askConfirm } from "@/store/sheets";

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "one" }),
  Redirect: () => null,
  router: { dismissTo: jest.fn() },
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
}));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getSettings: jest.fn(), getNewOrder: jest.fn(), replyToNewOrder: jest.fn(),
}));
jest.mock("@/store/sheets", () => ({ askConfirm: jest.fn(), askDate: jest.fn() }));
jest.mock("expo-crypto", () => ({ randomUUID: () => Math.random().toString() }));

const settings = api.getSettings as jest.Mock;
const read = jest.mocked(api.getNewOrder);
const reply = jest.mocked(api.replyToNewOrder);
const later = (ms: number) => new Date(Date.now() + ms).toISOString();

function order(): NewOrder {
  return {
    deal: {
      id: "one", version: 1, priceMode: "negotiable", status: "waiting", expiresAt: later(892000),
      acceptStartsAt: later(-8000), acceptBy: later(892000), mode: "dated", rush: true, actionBy: "supplier",
      shopPayMinor: 40800, regularShopPayMinor: 30800, fileChecked: false, agreedMinor: null, readyAt: null, events: [],
    },
    request: {
      date: "2026-12-16", usualReadyAt: "2026-12-18T02:00:00Z",
      job: {
        service: {
          name: "Banner", quantityUnit: "pcs", rates: [{ unit: "per sq ft" }], measureUnit: "ft",
          controls: [{ key: "rope", optional: true, label: "Finish", options: [{ id: "a", label: "Rope" }] }],
        },
        measurement: { width: 4000, height: 6000 }, sizeOverrideFileIds: ["art"],
        specialInstructions: "Hang outdoors", quantity: 1, specs: { rope: "a" },
        files: [{ file: { fileId: "art", originalFilename: "banner.pdf" } }], links: [],
      },
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  resetServerClock();
  settings.mockResolvedValue({ oneOrderFlow: { enabled: true } });
  read.mockResolvedValue(order());
  jest.mocked(askConfirm).mockResolvedValue(true);
});
afterEach(() => {
  resetServerClock(0, false);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it.each([{}, { oneOrderFlow: { enabled: false } }])("keeps a direct link closed without rollout", async config => {
  settings.mockResolvedValue({ ...config, newOrderFlow: { enabled: true } });
  await render(<NewOrderScreen />);
  expect(settings).toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("shows the selected size, override, finishes, notes and server pay and renews artwork", async () => {
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  await render(<NewOrderScreen />);
  for (const label of ["RUSH", "4 × 6 ft (24 sq ft)", "Rope", /kept the print size/, "Hang outdoors", "₱308", "₱408"]) {
    expect(screen.getByText(label)).toBeTruthy();
  }
  const fresh = order();
  fresh.request.job.files[0].file.downloadUrl = "https://example.test/fresh";
  read.mockResolvedValue(fresh);
  await fireEvent.press(screen.getByText("View file"));
  expect(open).toHaveBeenCalledWith("https://example.test/fresh");
});

it("shows the server's separate listing charge and duration", async () => {
  const data = order();
  data.request.job.service.controls.unshift({ key: "box", label: "Product", options: [{ id: "sku", label: "Banner 10 oz" }] });
  data.request.job.specs.box = "sku";
  data.deal.usualProductionDays = 3;
  data.deal.rushShopPayMinor = 7250;
  read.mockResolvedValue(data);
  await render(<NewOrderScreen />);
  expect(screen.getByText("Wed, Dec 16")).toBeTruthy();
  expect(screen.getByText("Your usual time for this is 3 days")).toBeTruthy();
  expect(screen.getByText("Banner 10 oz")).toBeTruthy();
  expect(screen.getAllByText("Product")).toHaveLength(1);
  expect(screen.getByText("Rush price (your listing)")).toBeTruthy();
  expect(screen.getByText("+ ₱72.50")).toBeTruthy();
  expect(screen.getByText("₱408")).toBeTruthy();
});

it("shows the agreed deadline in Manila with its weekday", async () => {
  const data = order();
  data.deal.status = "agreed";
  data.deal.estimatedReadyAt = "2026-12-16T06:00:00Z";
  data.deal.neededBy = data.deal.readyAt = "2026-12-16T09:00:00.000Z";
  read.mockResolvedValue(data);
  await render(<NewOrderScreen />);
  expect(screen.getByText("Wed, Dec 16 · 5:00 PM")).toBeTruthy();
  expect(screen.queryByText(/estimated/i)).toBeNull();
});

it("shows fractional production hours in minutes and marks the time as estimated", async () => {
  const data = order();
  data.deal.usualProductionHours = 0.25;
  data.deal.neededBy = null;
  data.deal.estimatedReadyAt = "2026-12-16T09:00:00.000Z";
  read.mockResolvedValue(data);
  await render(<NewOrderScreen />);
  expect(screen.getByText("Your usual time for this is 15 minutes")).toBeTruthy();
  expect(screen.getByText("Wed, Dec 16 · 5:00 PM")).toBeTruthy();
  expect(screen.getByText("(estimated)")).toBeTruthy();
  expect(screen.getByLabelText("Wed, Dec 16, estimated ready time 5:00 PM")).toBeTruthy();
});

it("separates an estimate on another Manila day from the requested date", async () => {
  const data = order();
  data.deal.estimatedReadyAt = "2026-12-16T16:30:00.000Z";
  read.mockResolvedValue(data);
  await render(<NewOrderScreen />);
  expect(screen.getByText("Wed, Dec 16")).toBeTruthy();
  expect(screen.getByText(/Estimated ready Thu, Dec 17, 12:30 AM/)).toBeTruthy();
});

it("keeps zero charges and singular durations, with no invented cutoff", async () => {
  const data = order();
  data.deal.usualProductionHours = 1;
  data.deal.rushShopPayMinor = 0;
  read.mockResolvedValue(data);
  await render(<NewOrderScreen />);
  expect(screen.getByText("Wed, Dec 16")).toBeTruthy();
  expect(screen.getByText("Your usual time for this is 1 hour")).toBeTruthy();
  expect(screen.getByText("+ ₱0")).toBeTruthy();
});

it.each(["expired", "cancelled"] as const)("explains a request that is %s and returns to New orders", async status => {
  const data = order();
  data.deal.status = status;
  data.deal.anotherShopOffered = status === "expired";
  read.mockResolvedValue(data);
  await render(<NewOrderScreen />);
  expect(screen.getByText(status === "expired" ? /client was offered another shop/ : /client cancelled before placing/)).toBeTruthy();
  expect(screen.getByText(/This does not count against you/)).toBeTruthy();
  await fireEvent.press(screen.getByText("Back to New orders"));
  expect(router.dismissTo).toHaveBeenCalledWith("/(tabs)/home");
});

it("uses the saved opening, then expires and refetches with the card open", async () => {
  jest.useFakeTimers();
  const data = order();
  data.deal.acceptStartsAt = later(2000);
  data.deal.expiresAt = data.deal.acceptBy = later(902000);
  read.mockResolvedValue(data);
  await render(<NewOrderScreen />);
  expect(screen.getByText(/15 minutes start when you open/)).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(screen.getByText("Answer in 15:00")).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(900000); });
  expect(screen.getByText("Request expired")).toBeTruthy();
  expect(screen.getByText(/Time ran out/)).toBeTruthy();
  expect(screen.queryByText(/offered another shop/)).toBeNull();
  expect(screen.queryByText("Accept rush order")).toBeNull();
  expect(read).toHaveBeenCalledTimes(2);
});

it("keeps Print now on its own deadline and fixed price", async () => {
  const data = order();
  Object.assign(data.deal, { mode: "now", rush: false, priceMode: "fixed", expiresAt: later(45000) });
  read.mockResolvedValue(data);
  expect(answerTime(data.deal, new Date())).toBe("Answer in 0:45");
  await render(<NewOrderScreen />);
  expect(screen.queryByText("Discuss price with client")).toBeNull();
  expect(screen.getByText("Accept order")).toBeTruthy();
});

it("retries an offline decline with the same key and reason", async () => {
  reply.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ ...order().deal, status: "declined", version: 2 });
  await render(<NewOrderScreen />);
  await fireEvent.press(screen.getByText("Decline: too rush"));
  await fireEvent.press(screen.getByText("Decline: too rush"));
  expect(reply.mock.calls[0]).toEqual(["one", 1, { action: "decline", reason: "too_rush" }, expect.any(String)]);
  expect(reply.mock.calls[1]).toEqual(reply.mock.calls[0]);
  expect(screen.getByText("Request declined")).toBeTruthy();
});

it("confirms artwork once across repeat accept taps and waits for checkout", async () => {
  let finish!: (value: boolean) => void;
  jest.mocked(askConfirm).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  reply.mockResolvedValue({ ...order().deal, status: "agreed", version: 2, agreedMinor: 99999, readyAt: later(950000) });
  await render(<NewOrderScreen />);
  await fireEvent.press(screen.getByText("Accept rush order"));
  await fireEvent.press(screen.getByText("Accept rush order"));
  await act(async () => { finish(true); });
  await waitFor(() => expect(reply).toHaveBeenCalledTimes(1));
  expect(reply).toHaveBeenCalledWith("one", 1, { action: "accept", fileChecked: true }, expect.any(String));
  expect(screen.getByText("Order accepted")).toBeTruthy();
  expect(screen.queryByText(/999/)).toBeNull();
});
