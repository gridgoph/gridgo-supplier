import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Redirect, router } from "expo-router";
import { Linking } from "react-native";
import NewOrderScreen from "@/app/new-order/[id]";
import * as api from "@/lib/api";
import { answerTime, type NewOrder } from "@/lib/newOrders";
import { resetServerClock } from "@/lib/serverClock";
import { invalidate } from "@/lib/live";
import { askConfirm, askDate } from "@/store/sheets";

jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "one" }),
  Redirect: jest.fn(() => null),
  router: { dismissTo: jest.fn() },
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
}));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getSettings: jest.fn(), getOrder: jest.fn(), getNewOrder: jest.fn(), replyToNewOrder: jest.fn(), previewNewOrderOffer: jest.fn(),
}));
jest.mock("@/store/sheets", () => ({ askConfirm: jest.fn(), askDate: jest.fn() }));
jest.mock("expo-crypto", () => ({ randomUUID: () => Math.random().toString() }));

const settings = api.getSettings as jest.Mock;
const read = jest.mocked(api.getNewOrder);
const reply = jest.mocked(api.replyToNewOrder);
const preview = jest.mocked(api.previewNewOrderOffer);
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
  reply.mockReset();
  jest.mocked(api.getOrder).mockReset();
  preview.mockReset().mockResolvedValue({ shopPayMinor: 39000 });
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
  expect(preview).not.toHaveBeenCalled();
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

it("suggests an offer or decline when a dated request can no longer be accepted", async () => {
  reply.mockRejectedValueOnce(new api.ApiError(409, { error: "deadline_not_met" }));
  await render(<NewOrderScreen />);
  await fireEvent.press(screen.getByText("Accept rush order"));
  expect(screen.getByText("You can no longer meet this date. Offer another price or ready time, or decline.")).toBeTruthy();
  expect(screen.getByText("Discuss price with client")).toBeTruthy();
  expect(screen.getByText("Decline: too rush")).toBeTruthy();
});

it("only suggests declining when a fixed request misses its deadline", async () => {
  const data = order();
  Object.assign(data.deal, { mode: "now", rush: false, priceMode: "fixed" });
  read.mockResolvedValue(data);
  reply.mockRejectedValueOnce(new api.ApiError(409, { error: "deadline_not_met" }));
  await render(<NewOrderScreen />);
  await fireEvent.press(screen.getByText("Accept order"));
  expect(screen.getByText("You can no longer meet this time. Decline the request.")).toBeTruthy();
  expect(screen.getByText("Decline order")).toBeTruthy();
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

it("keeps unsent messages and quotes across mode changes and offline retries", async () => {
  const data = order();
  data.request.date = later(3 * 86400000).slice(0, 10);
  read.mockResolvedValue(data);
  const ready = new Date(later(86400000));
  jest.mocked(askDate).mockResolvedValue(ready);
  reply.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({
    ...data.deal, status: "discussing", version: 2, fileChecked: true, actionBy: "client",
    events: [{ kind: "price", id: "a", status: "open", readyAt: ready.toISOString(), shopPayMinor: 39000, totalMinor: 54000 }],
  });
  await render(<NewOrderScreen />);
  await fireEvent.press(screen.getByText("Discuss price with client"));
  await fireEvent.changeText(screen.getByLabelText("Message to client"), "Keep this");
  await fireEvent.press(screen.getByText("Offer price"));
  await fireEvent.changeText(screen.getByLabelText("Your unit price"), "12.50");
  await fireEvent.changeText(screen.getByLabelText("Offer note"), "Rope included");
  await fireEvent.press(screen.getByLabelText("Ready time"));
  await screen.findByText("You earn ₱390 for this job");
  await fireEvent.press(screen.getByText("Send offer"));
  expect(askConfirm).toHaveBeenCalledWith(expect.objectContaining({
    consequence: expect.stringContaining("You earn ₱390 for this job at ₱12.50 per sq ft."),
  }));
  expect(preview).toHaveBeenCalledWith("one", {
    expectedVersion: 1, unitMinor: 1250, readyAt: ready.toISOString(),
  }, expect.anything());
  expect(screen.getByDisplayValue("12.50")).toBeTruthy();
  await fireEvent.press(screen.getByText("Back to order"));
  await fireEvent.press(screen.getByText("Discuss price with client"));
  expect(screen.getByDisplayValue("Rope included")).toBeTruthy();
  await screen.findByText("You earn ₱390 for this job");
  await fireEvent.press(screen.getByText("Send offer"));
  expect(reply.mock.calls[0]).toEqual(["one", 1, {
    action: "offer", unitMinor: 1250, fileChecked: true, note: "Rope included", readyAt: ready.toISOString(),
  }, expect.any(String)]);
  expect(reply.mock.calls[1]).toEqual(reply.mock.calls[0]);
  expect(screen.getByDisplayValue("Keep this")).toBeTruthy();
  expect(screen.getByText("Shop pay ₱390")).toBeTruthy();
  expect(screen.queryByText(/540/)).toBeNull();
});

async function editOffer() {
  const data = order();
  data.request.date = later(3 * 86400000).slice(0, 10);
  read.mockResolvedValue(data);
  jest.mocked(askDate).mockResolvedValue(new Date(later(86400000)));
  await render(<NewOrderScreen />);
  await fireEvent.press(screen.getByText("Discuss price with client"));
  await fireEvent.press(screen.getByText("Offer price"));
  await fireEvent.changeText(screen.getByLabelText("Your unit price"), "295");
  await fireEvent.press(screen.getByLabelText("Ready time"));
  return data;
}

it("keeps ready-time guidance where the shop can edit the offer", async () => {
  preview.mockRejectedValueOnce(new api.ApiError(409, { error: "deadline_not_met" }));
  await editOffer();
  expect(await screen.findByText(/Choose a later ready time/)).toBeTruthy();
  expect(screen.getByLabelText("Ready time")).toBeTruthy();
});

it("withdraws stale totals immediately on rate and version changes", async () => {
  jest.useFakeTimers();
  let finish!: (value: { shopPayMinor: number }) => void;
  preview.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const data = await editOffer();
  const tick = async () => act(async () => { jest.advanceTimersByTime(400); });
  await tick();
  const send = () => screen.getByRole("button", { name: "Send offer" });
  expect(send()).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText("Your unit price"), "12.50");
  await tick();
  await act(async () => { finish({ shopPayMinor: 708000 }); });
  expect(screen.queryByText(/7,080/)).toBeNull();
  expect(screen.getByText("You earn ₱390 for this job")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Your unit price"), "13");
  expect(send()).toBeDisabled();
  expect(screen.queryByText(/You earn/)).toBeNull();
  await tick();
  expect(send()).not.toBeDisabled();
  read.mockResolvedValue({ ...data, deal: { ...data.deal, version: 2 } });
  await act(async () => { invalidate("notifications"); jest.advanceTimersByTime(100); });
  expect(send()).toBeDisabled();
  expect(screen.queryByText(/You earn/)).toBeNull();
  expect(reply).not.toHaveBeenCalled();
});

it("retains the draft offline and never substitutes client totals for shop pay", async () => {
  jest.useFakeTimers();
  preview.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ shopPayMinor: NaN });
  await editOffer();
  const tick = async () => act(async () => { jest.advanceTimersByTime(400); });
  await tick();
  expect(screen.getByDisplayValue("295")).toBeTruthy();
  expect(screen.getByText(/Couldn’t check your shop pay/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Send offer" })).toBeDisabled();
  await fireEvent.press(screen.getByText("Send offer"));
  expect(askConfirm).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Try again"));
  await tick();
  expect(screen.getByText(/Shop pay is unavailable/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Send offer" })).toBeDisabled();
  await fireEvent.press(screen.getByText("Try again"));
  await tick();
  expect(screen.getByText("You earn ₱390 for this job")).toBeTruthy();
  expect(reply).not.toHaveBeenCalled();
});

it("only accepts a current, priced counter, including after a later message", async () => {
  const data = order();
  const readyAt = later(500000);
  data.deal = {
    ...data.deal, status: "discussing", version: 4, fileChecked: true, currentCounterId: "b",
    events: [
      { kind: "message", id: "a", mine: false, sentAt: later(0), text: "Counter · PHP 990", counterMinor: 99000 },
      { kind: "message", id: "b", mine: false, sentAt: later(0), text: "Counter · PHP 980", counterMinor: 98000, shopPayMinor: 32500, readyAt },
      { kind: "message", id: "c", mine: false, sentAt: later(0), text: "Can you do this?" },
    ],
  };
  read.mockResolvedValue(data);
  reply.mockResolvedValue({ ...data.deal, status: "agreed", readyAt, version: 5, shopPayMinor: 32500 });
  await render(<NewOrderScreen />);
  expect(screen.queryByText(/990|980/)).toBeNull();
  expect(screen.getByText("Can you do this?")).toBeTruthy();
  expect(screen.getByText("No available price for this proposal.")).toBeTruthy();
  await fireEvent.press(screen.getByText("Accept counter · ₱325"));
  expect(reply).toHaveBeenCalledWith("one", 4, { action: "accept_counter", counterId: "b" }, expect.any(String));
  expect(screen.getByText("Order accepted")).toBeTruthy();
  expect(screen.queryByText("Accept counter · ₱325")).toBeNull();
});

it("explains why a confirmation stopped after a live request update", async () => {
  jest.useFakeTimers();
  let finish!: (value: boolean) => void;
  jest.mocked(askConfirm).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await render(<NewOrderScreen />);
  await fireEvent.press(screen.getByText("Accept rush order"));
  const next = order();
  next.deal.version++;
  next.deal.events.push({ id: "message", kind: "message", mine: false, text: "Hello", sentAt: later(0) });
  read.mockResolvedValue(next);
  await act(async () => { invalidate("notifications"); jest.advanceTimersByTime(100); });
  await act(async () => { finish(true); });
  expect(reply).not.toHaveBeenCalled();
  expect(screen.getByText("The request changed. Review the latest details before replying.")).toBeTruthy();
});

it("takes down replies immediately on a live cancellation, including during confirmation", async () => {
  jest.useFakeTimers();
  let finish!: (value: boolean) => void;
  jest.mocked(askConfirm).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  await render(<NewOrderScreen />);
  await fireEvent.press(screen.getByText("Accept rush order"));
  const next = order();
  next.deal.status = "cancelled";
  next.deal.version++;
  read.mockResolvedValue(next);
  await act(async () => { invalidate("notifications"); jest.advanceTimersByTime(100); });
  expect(screen.getByText("Client cancelled")).toBeTruthy();
  await act(async () => { finish(true); });
  expect(reply).not.toHaveBeenCalled();
});

it("does not erase a newer message while the previous one is in flight", async () => {
  let finish!: (value: NewOrder["deal"]) => void;
  reply.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  await render(<NewOrderScreen />);
  await fireEvent.press(screen.getByText("Discuss price with client"));
  const input = screen.getByLabelText("Message to client");
  await fireEvent.changeText(input, "First");
  await fireEvent.press(screen.getByText("Send message"));
  await fireEvent.press(screen.getByText("Send message"));
  await fireEvent.changeText(input, "Second");
  await act(async () => { finish({ ...order().deal, version: 2 }); });
  expect(reply).toHaveBeenCalledTimes(1);
  expect(reply).toHaveBeenCalledWith("one", 1, { action: "message", text: "First" }, expect.any(String));
  expect(screen.getByDisplayValue("Second")).toBeTruthy();
});

it("uses the selected product and area unit for a sized catalogue service", async () => {
  const data = order();
  const job = data.request.job;
  job.service.rates = [];
  job.service.controls.unshift({ key: "box", label: "Product", options: [{ id: "sku", label: "Banner 10 oz" }] });
  job.specs.box = "sku";
  read.mockResolvedValue(data);
  await render(<NewOrderScreen />);
  expect(screen.getByText("Banner 10 oz")).toBeTruthy();
  expect(screen.getAllByText("Product")).toHaveLength(1);
  await fireEvent.press(screen.getByText("Discuss price with client"));
  await fireEvent.press(screen.getByText("Offer price"));
  expect(screen.getByText("Your price per sq ft")).toBeTruthy();
});

it("follows a live checkout only when the shop can open the job without another decision", async () => {
  jest.useFakeTimers();
  const data = order();
  data.deal.status = "agreed";
  read.mockResolvedValue(data);
  await render(<NewOrderScreen />);
  expect(screen.getByText("Waiting for the client to place the order")).toBeTruthy();
  expect(api.getOrder).not.toHaveBeenCalled();
  read.mockResolvedValue({ ...data, deal: { ...data.deal, status: "ordered", orderId: "placed", version: 2 } });
  const job = jest.mocked(api.getOrder);
  job.mockRejectedValueOnce(new Error("offline"))
    .mockRejectedValueOnce(new api.ApiError(404, {}))
    .mockResolvedValueOnce({ id: "placed", state: "initial_payment_review" } as api.Order)
    .mockResolvedValueOnce({ id: "placed", state: "supplier_assigned" } as api.Order)
    .mockResolvedValue({ id: "placed", state: "payment_authorized" } as api.Order);
  const hint = async () => act(async () => { invalidate("jobs"); jest.advanceTimersByTime(100); });
  await hint();
  expect(screen.getByText("Order placed")).toBeTruthy();
  expect(job).toHaveBeenCalledWith("placed");
  expect(screen.getByText("Try again")).toBeTruthy();
  await hint();
  expect(screen.queryByText("Try again")).toBeNull();
  await hint();
  await hint();
  expect(Redirect).not.toHaveBeenCalled();
  expect(screen.queryByText(/Accept/)).toBeNull();
  await hint();
  expect(jest.mocked(Redirect).mock.calls[0][0].href).toEqual({ pathname: "/job/[id]", params: { id: "placed" } });
  expect(reply).not.toHaveBeenCalled();
});

it("rechecks an agreement without live events, recovers offline and stops after payment", async () => {
  jest.useFakeTimers();
  const data = order();
  data.deal.status = "agreed";
  read.mockResolvedValueOnce(data).mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ ...data, deal: { ...data.deal, status: "ordered", orderId: "paid" } });
  jest.mocked(api.getOrder).mockResolvedValue({ id: "paid", state: "production" } as api.Order);
  await render(<NewOrderScreen />);
  const poll = async () => act(async () => { jest.advanceTimersByTime(10000); });
  await poll();
  expect(screen.getByText("Try again")).toBeTruthy();
  await poll();
  expect(jest.mocked(Redirect).mock.calls[0][0].href).toEqual({ pathname: "/job/[id]", params: { id: "paid" } });
  await poll();
  expect(read).toHaveBeenCalledTimes(3);
  expect(api.getOrder).toHaveBeenCalledTimes(1);
});

it.each(["preview", "send"])("uses the earliest time from %s and checks shop pay again before sending", async phase => {
  jest.useFakeTimers();
  const earliestReadyAt = later(90000000);
  const refusal = new api.ApiError(409, { error: "deadline_not_met", earliestReadyAt });
  if (phase === "preview") preview.mockRejectedValueOnce(refusal);
  else reply.mockRejectedValueOnce(refusal);
  await editOffer();
  await fireEvent.changeText(screen.getByLabelText("Offer note"), "Keep the rope");
  const tick = async () => act(async () => { jest.advanceTimersByTime(400); });
  await tick();
  const send = () => screen.getByRole("button", { name: "Send offer" });
  if (phase === "send") await fireEvent.press(send());
  expect(screen.getByText(/^Earliest ready time is /)).toBeTruthy();
  expect(send()).toBeDisabled();
  await fireEvent.press(screen.getByText("Use this time"));
  expect(screen.queryByText(/^Earliest ready time is /)).toBeNull();
  expect(screen.getByDisplayValue("Keep the rope")).toBeTruthy();
  expect(screen.getByDisplayValue("295")).toBeTruthy();
  expect(send()).toBeDisabled();
  await tick();
  expect(preview).toHaveBeenLastCalledWith("one", expect.objectContaining({ readyAt: earliestReadyAt }), expect.anything());
  expect(send()).not.toBeDisabled();
  expect(reply).toHaveBeenCalledTimes(phase === "send" ? 1 : 0);
});

it("does not offer to fill an earliest time after the client's requested day", async () => {
  jest.useFakeTimers();
  preview.mockRejectedValueOnce(new api.ApiError(409, { error: "deadline_not_met", earliestReadyAt: later(5 * 86400000) }));
  await editOffer();
  await act(async () => { jest.advanceTimersByTime(400); });
  expect(screen.getByText(/after the requested date/)).toBeTruthy();
  expect(screen.queryByText("Use this time")).toBeNull();
  expect(screen.getByRole("button", { name: "Send offer" })).toBeDisabled();
});

it("stops watching an agreement when the server switches the feature off", async () => {
  jest.useFakeTimers();
  const data = order();
  data.deal.status = "agreed";
  read.mockResolvedValue(data);
  await render(<NewOrderScreen />);
  settings.mockResolvedValue({ oneOrderFlow: { enabled: false } });
  await act(async () => { invalidate("settings"); jest.advanceTimersByTime(100); });
  expect(jest.mocked(Redirect).mock.calls[0][0].href).toBe("/(tabs)/home");
  await act(async () => { jest.advanceTimersByTime(20000); });
  expect(read).toHaveBeenCalledTimes(1);
  expect(api.getOrder).not.toHaveBeenCalled();
  expect(settings).toHaveBeenCalledTimes(2);
});
