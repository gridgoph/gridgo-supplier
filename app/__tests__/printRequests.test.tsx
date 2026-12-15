import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { Linking } from "react-native";
import PrintRequestScreen from "@/app/print-request/[id]";
import PrintRequestsScreen from "@/app/print-requests";
import * as api from "@/lib/api";
import { invalidate } from "@/lib/live";
import type { Deal, PrintRequest } from "@/lib/printRequests";
import { resetServerClock } from "@/lib/serverClock";
import { askConfirm, askDate } from "@/store/sheets";

let mockFocus = 0;
const mockParams = { id: "one" };
jest.mock("expo-router", () => ({
  router: { replace: jest.fn(), push: jest.fn() },
  Redirect: () => null,
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback, mockFocus]),
}));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getSettings: jest.fn(), listPrintRequests: jest.fn(), getPrintRequest: jest.fn(), replyToPrintRequest: jest.fn(),
}));
jest.mock("@/store/sheets", () => ({ askConfirm: jest.fn(), askDate: jest.fn() }));
jest.mock("expo-crypto", () => {
  let n = 0;
  return { randomUUID: () => `key-${++n}` };
});

const settings = api.getSettings as jest.Mock;
const read = jest.mocked(api.getPrintRequest);
const reply = jest.mocked(api.replyToPrintRequest);
const day = "2026-12-19";
const later = (ms = 60000) => new Date(Date.now() + ms).toISOString();

function detail(change: Partial<Deal> = {}): PrintRequest {
  return {
    deal: {
      id: "one", version: 1, priceMode: "negotiable", status: "waiting", expiresAt: later(),
      fileChecked: false, agreedMinor: null, readyAt: null, events: [], ...change,
    },
    request: {
      date: day, fulfillmentMode: "delivery",
      job: {
        service: {
          name: "Flyers", quantityUnit: "pcs", rates: [{ unit: "per pack of 100" }],
          controls: [{ key: "box", label: "Paper", options: [{ id: "opaque", label: "A5 glossy" }] }],
        },
        quantity: 200, specs: { box: "opaque" },
        files: [{ file: { fileId: "flyer", originalFilename: "Sample.pdf", detected: { pageCount: 2 }, downloadUrl: "https://example.test/file" } }],
        links: [{ formatCode: "canva_link", url: "https://www.canva.com/design/example" }],
      },
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  resetServerClock();
  settings.mockResolvedValue({ newOrderFlow: { enabled: true } });
  read.mockResolvedValue(detail());
  jest.mocked(askConfirm).mockResolvedValue(true);
});
afterEach(() => {
  resetServerClock(0, false);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it("does not read requests through a direct link with the switch absent", async () => {
  settings.mockResolvedValue({});
  await render(<PrintRequestScreen />);
  await waitFor(() => expect(settings).toHaveBeenCalled());
  expect(read).not.toHaveBeenCalled();
  expect(screen.queryByText("Flyers")).toBeNull();
});

it("lists current requests in expiry order, links to their IDs and drops expired ones", async () => {
  const item = { version: 1, date: day, expiresAt: later(), summary: "Flyers", id: "one" };
  jest.mocked(api.listPrintRequests).mockResolvedValue([
    { ...item, id: "two", summary: "Cards", expiresAt: later(90000) },
    { ...item, id: "ended", summary: "Plans", expiresAt: later(-1) }, item,
  ]);
  await render(<PrintRequestsScreen />);
  await screen.findByText("Flyers");
  expect(screen.queryByText("Plans")).toBeNull();
  await fireEvent.press(screen.getAllByRole("button")[0]);
  expect(router.push).toHaveBeenCalledWith({ pathname: "/print-request/[id]", params: { id: "one" } });
});

it("opens a fresh signed file, describes the chosen options and confirms review before quoting", async () => {
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  await render(<PrintRequestScreen />);
  expect(await screen.findByText("A5 glossy")).toBeTruthy();
  expect(screen.getByText("200 pcs · Delivery")).toBeTruthy();
  expect(screen.getByText("2 pages")).toBeTruthy();
  expect(screen.getByTestId("design-links")).toBeTruthy();
  expect(screen.queryByText("Price")).toBeNull();
  const fresh = detail();
  fresh.request.job.files[0].file.downloadUrl = "https://example.test/fresh";
  read.mockResolvedValue(fresh);
  await fireEvent.press(screen.getByText("Sample.pdf"));
  await waitFor(() => expect(open).toHaveBeenCalledWith("https://example.test/fresh"));
  reply.mockResolvedValue(detail({ version: 2, fileChecked: true }).deal);
  await fireEvent.press(screen.getByText("Confirm file check"));
  expect(await screen.findByText("Files checked")).toBeTruthy();
  expect(reply).toHaveBeenCalledWith("one", 1, { action: "check" }, expect.any(String));
  expect(screen.getByText("Price")).toBeTruthy();
});

it("responds to a counter with a new unit cost or a time only, never accepting the client total", async () => {
  const readyAt = later(86400000);
  const current = detail({ version: 5, status: "discussing", fileChecked: true, events: [
    { id: "offer", kind: "price", totalMinor: 58000, status: "superseded", readyAt },
    { id: "proposal", kind: "message", mine: false, sentAt: later(), text: "Counter", date: day, counterMinor: 54000 },
  ] });
  read.mockResolvedValue(current);
  reply.mockResolvedValue({ ...current.deal, version: 6 });
  jest.mocked(askDate).mockResolvedValue(new Date(readyAt));
  await render(<PrintRequestScreen />);
  expect(await screen.findByText("The client suggests a new price")).toBeTruthy();
  expect(screen.getByText("Client total ₱540.00")).toBeTruthy();
  expect(screen.getByText("Send a price offer below.")).toBeTruthy();
  expect(screen.getByText(/Your offer · Replaced/)).toBeTruthy();
  await fireEvent.press(screen.getByText("Price"));
  expect(screen.getByText("Your price per pack of 100")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Your unit price"), "205.50");
  await fireEvent.press(screen.getByLabelText("Ready time"));
  await fireEvent.press(await screen.findByText("Send offer"));
  await waitFor(() => expect(reply).toHaveBeenCalledWith("one", 5, {
    action: "offer", unitMinor: 20550, readyAt,
  }, expect.any(String)));
  await fireEvent.press(screen.getByText("Schedule"));
  await fireEvent.press(screen.getByLabelText("Ready time"));
  await fireEvent.press(await screen.findByText("Send schedule"));
  expect(reply).toHaveBeenLastCalledWith("one", 6, { action: "schedule", readyAt }, expect.any(String));
});

it("replays only an unchanged failed reply and reloads on a conflict without retrying stale input", async () => {
  reply.mockRejectedValueOnce(new Error()).mockRejectedValueOnce(new Error())
    .mockRejectedValueOnce(new api.ApiError(409, { error: "request_version_conflict" }));
  await render(<PrintRequestScreen />);
  const box = await screen.findByLabelText("Message to client");
  await fireEvent.changeText(box, "  Please check  ");
  await fireEvent.press(screen.getByText("Send reply"));
  await fireEvent.press(screen.getByText("Send reply"));
  expect(reply.mock.calls[0]).toEqual(["one", 1, { action: "message", text: "Please check" }, expect.any(String)]);
  expect(reply.mock.calls[1]).toEqual(reply.mock.calls[0]);
  read.mockResolvedValue(detail({ status: "declined", version: 2 }));
  await fireEvent.changeText(box, "Revised");
  await fireEvent.press(screen.getByText("Send reply"));
  expect(await screen.findByText("Request closed")).toBeTruthy();
  expect(reply.mock.calls[2][3]).not.toBe(reply.mock.calls[0][3]);
  expect(screen.queryByText("Sample.pdf")).toBeNull();
  expect(reply).toHaveBeenCalledTimes(3);
});

it("shows a sent message and clears the composer, then closes on a revision hint", async () => {
  reply.mockResolvedValue(detail({ version: 2, events: [
    { id: "a", kind: "message", mine: true, sentAt: later(), text: "Looks good" },
  ] }).deal);
  await render(<PrintRequestScreen />);
  await fireEvent.changeText(await screen.findByLabelText("Message to client"), "Looks good");
  await fireEvent.press(screen.getByText("Send reply"));
  expect(await screen.findByText("You")).toBeTruthy();
  expect(screen.queryByText("Send reply")).toBeNull();
  read.mockResolvedValue(detail({ status: "declined", version: 3 }));
  await act(async () => { invalidate("notifications"); });
  expect(await screen.findByText("Request closed")).toBeTruthy();
  expect(screen.queryByTestId("design-links")).toBeNull();
});

it("combines Express file confirmation with acceptance, without price, schedule or chat", async () => {
  read.mockResolvedValue(detail({ priceMode: "fixed" }));
  reply.mockResolvedValue(detail({ version: 2, priceMode: "fixed", status: "agreed", agreedMinor: 20000, fileChecked: true, readyAt: later() }).deal);
  await render(<PrintRequestScreen />);
  const accept = await screen.findByText("Accept Express request");
  expect(screen.queryByLabelText("Message to client")).toBeNull();
  expect(screen.queryByText("Price")).toBeNull();
  jest.mocked(askConfirm).mockResolvedValueOnce(false);
  await fireEvent.press(accept);
  expect(reply).not.toHaveBeenCalled();
  await fireEvent.press(accept);
  expect(await screen.findByText("Waiting for the client to check out.")).toBeTruthy();
  expect(reply).toHaveBeenCalledWith("one", 1, { action: "accept", fileChecked: true }, expect.any(String));
  expect(screen.queryByText("Decline request")).toBeNull();
});

it("explains why a confirmation stopped after a live request update", async () => {
  jest.useFakeTimers();
  let finish!: (value: boolean) => void;
  jest.mocked(askConfirm).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await render(<PrintRequestScreen />);
  await fireEvent.press(screen.getByText("Decline request"));
  const next = detail();
  next.deal.version++;
  next.deal.events.push({ id: "message", kind: "message", mine: false, text: "Hello", sentAt: later(0) });
  read.mockResolvedValue(next);
  await act(async () => { invalidate("notifications"); jest.advanceTimersByTime(100); });
  await act(async () => { finish(true); });
  expect(reply).not.toHaveBeenCalled();
  expect(screen.getByText("The request changed. Review the latest details before replying.")).toBeTruthy();
});

it("withdraws files and actions at the server deadline", async () => {
  jest.useFakeTimers();
  read.mockResolvedValue(detail({ priceMode: "fixed", expiresAt: later(1200) }));
  await render(<PrintRequestScreen />);
  await screen.findByText("Accept Express request");
  await act(async () => { jest.advanceTimersByTime(2000); });
  expect(screen.getByText("Request expired")).toBeTruthy();
  expect(screen.queryByText("Sample.pdf")).toBeNull();
  expect(screen.queryByText("Accept Express request")).toBeNull();
});

it("confirms a decline and closes without an order transition", async () => {
  reply.mockResolvedValue(detail({ status: "declined", version: 2 }).deal);
  await render(<PrintRequestScreen />);
  await fireEvent.press(await screen.findByText("Decline request"));
  expect(askConfirm).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
  expect(reply).toHaveBeenCalledWith("one", 1, { action: "decline" }, expect.any(String));
  expect(await screen.findByText("Request closed")).toBeTruthy();
});

it("keeps the inbox through a network failure and clears the notice after retry", async () => {
  const list = jest.mocked(api.listPrintRequests);
  list.mockResolvedValue([{ version: 1, date: day, expiresAt: later(), summary: "Flyers", id: "one" }]);
  await render(<PrintRequestsScreen />);
  await screen.findByText("Flyers");
  list.mockRejectedValueOnce(new Error("Offline"));
  await act(async () => { invalidate("notifications"); });
  const retry = await screen.findByText("Try again");
  expect(screen.getByText("Flyers")).toBeTruthy();
  await fireEvent.press(retry);
  await waitFor(() => expect(screen.queryByText("Try again")).toBeNull());
  expect(screen.getByText("Flyers")).toBeTruthy();
});

it.each([503, 409])("shows a committed file check after a concurrent focus refresh fails with %i", async (status) => {
  let finish!: (deal: Deal) => void;
  reply.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const updated = detail({ fileChecked: true, version: 2 });
  await render(<PrintRequestScreen />);
  await fireEvent.press(await screen.findByText("Confirm file check"));
  await waitFor(() => expect(reply).toHaveBeenCalledTimes(1));
  read.mockRejectedValueOnce(new api.ApiError(status, {})).mockResolvedValue(updated);
  mockFocus++;
  await screen.rerender(<PrintRequestScreen />);
  await screen.findByText("Try again");
  if (status === 503) expect(screen.getByText("Sample.pdf")).toBeTruthy();
  else expect(screen.queryByText("Sample.pdf")).toBeNull();
  await act(async () => { finish(updated.deal); });
  expect(await screen.findByText("Files checked")).toBeTruthy();
  expect(screen.queryByText("Try again")).toBeNull();
  expect(read).toHaveBeenCalledTimes(status === 503 ? 2 : 3);
});

it("clears the previous reply failure when a manual refresh succeeds", async () => {
  reply.mockRejectedValueOnce(new api.ApiError(422, { error: "file_review_required" }));
  await render(<PrintRequestScreen />);
  await fireEvent.press(await screen.findByText("Confirm file check"));
  await screen.findByText("Check the files before you continue.");
  read.mockRejectedValueOnce(new Error("Offline"));
  await act(async () => { invalidate("notifications"); });
  await fireEvent.press(await screen.findByText("Try again"));
  await waitFor(() => expect(screen.queryByText("Check the files before you continue.")).toBeNull());
});

it("validates price immediately and keeps both send actions visible until ready", async () => {
  read.mockResolvedValue(detail({ fileChecked: true }));
  jest.mocked(askDate).mockResolvedValueOnce(new Date(0)).mockResolvedValueOnce(new Date(later()));
  await render(<PrintRequestScreen />);
  await fireEvent.press(await screen.findByText("Price"));
  const offer = () => screen.getByRole("button", { name: "Send offer" });
  const input = screen.getByLabelText("Your unit price");
  await fireEvent.changeText(input, "0");
  expect(screen.getByText(/Enter a positive price/)).toBeTruthy();
  expect(offer()).toBeDisabled();
  await fireEvent.changeText(input, "7.999");
  expect(screen.getByText(/Enter an amount in pesos/)).toBeTruthy();
  await fireEvent.press(screen.getByText("Schedule"));
  expect(screen.getByRole("button", { name: "Send schedule" })).toBeDisabled();
  await fireEvent.press(screen.getByLabelText("Ready time"));
  expect(await screen.findByText("Choose a ready time in the future.")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Ready time"));
  expect(screen.getByRole("button", { name: "Send schedule" })).not.toBeDisabled();
  await fireEvent.press(screen.getByText("Price"));
  expect(offer()).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText("Your unit price"), "");
  expect(offer()).not.toBeDisabled();
  expect(reply).not.toHaveBeenCalled();
});

it("opens one fresh file grant despite a second tap and a concurrent live refresh", async () => {
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  let finish!: (request: PrintRequest) => void;
  await render(<PrintRequestScreen />);
  const file = await screen.findByText("Sample.pdf");
  read.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  await fireEvent.press(file);
  await fireEvent.press(file);
  expect(read).toHaveBeenCalledTimes(2);
  await act(async () => { invalidate("notifications"); });
  await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  const fresh = detail();
  fresh.request.job.files[0].file.downloadUrl = "https://example.test/latest";
  await act(async () => { finish(fresh); });
  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith("https://example.test/latest");
});

it("does not open a file if the refreshed grant belongs to an expired request", async () => {
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  await render(<PrintRequestScreen />);
  const file = await screen.findByText("Sample.pdf");
  read.mockResolvedValue(detail({ status: "expired" }));
  await fireEvent.press(file);
  expect(await screen.findByText("Request expired")).toBeTruthy();
  expect(open).not.toHaveBeenCalled();
});

it("withdraws file access when the switch changes before a tap", async () => {
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  await render(<PrintRequestScreen />);
  const file = await screen.findByText("Sample.pdf");
  settings.mockResolvedValue({});
  await fireEvent.press(file);
  await waitFor(() => expect(screen.queryByText("Sample.pdf")).toBeNull());
  expect(read).toHaveBeenCalledTimes(1);
  expect(open).not.toHaveBeenCalled();
});

it.each(["fixed", "negotiable"] as const)("leads with the shop's pay before and after a %s answer", async (priceMode) => {
  read.mockResolvedValue(detail({ priceMode, shopPayMinor: 70000 }));
  await render(<PrintRequestScreen />);
  expect(await screen.findByText("You get ₱700.00")).toBeTruthy();
  const agreed = detail({ priceMode, status: "agreed", shopPayMinor: 62800, agreedMinor: 99960, readyAt: later() });
  read.mockResolvedValue(agreed);
  await act(async () => { invalidate("notifications"); });
  expect(await screen.findByText("You get ₱628.00")).toBeTruthy();
  expect(screen.queryByText(/Client total|₱999.60/)).toBeNull();
  expect(screen.queryByText("You get ₱700.00")).toBeNull();
});

function counter(change: Partial<Deal> = {}) {
  const readyAt = later(86400000);
  return detail({
    version: 3, fileChecked: true, status: "discussing", currentCounterId: "proposal", shopPayMinor: 70000,
    events: [
      { id: "first", kind: "price", status: "superseded", shopPayMinor: 70000, totalMinor: 110400, readyAt },
      { id: "proposal", kind: "message", mine: false, sentAt: later(), text: "Counter", date: day,
        counterMinor: 100000, shopPayMinor: 62800, readyAt },
      { id: "note", kind: "message", mine: false, sentAt: later(), text: "Thank you" },
    ],
    ...change,
  });
}

it("accepts only the identified counter in one tap, even with a newer message", async () => {
  read.mockResolvedValue(counter());
  reply.mockResolvedValue(counter({
    version: 4, currentCounterId: null, status: "agreed", shopPayMinor: 62800, agreedMinor: 99960, readyAt: later(),
  }).deal);
  await render(<PrintRequestScreen />);
  expect(await screen.findByText("You get ₱628.00")).toBeTruthy();
  expect(screen.getByText("The client suggests a new price")).toBeTruthy();
  expect(screen.queryByText(/Client total|Client offers up to|₱1,000|₱1,104/)).toBeNull();
  expect(screen.getByText("Shop pay ₱700.00")).toBeTruthy();
  expect(screen.getByText("Thank you")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Accept counter" }));
  expect(reply).toHaveBeenCalledWith("one", 3, { action: "accept_counter", counterId: "proposal" }, expect.any(String));
  expect(await screen.findByText("Agreed")).toBeTruthy();
  expect(screen.queryByText(/Client total|₱999.60|₱1,000|₱1,104/)).toBeNull();
  expect(screen.queryByText("Accept counter")).toBeNull();
});

it.each(["counter_not_current", "offer_not_current"])("reuses the retry key and explains %s", async (error) => {
  read.mockResolvedValueOnce(counter()).mockResolvedValue(counter({ version: 4, currentCounterId: null }));
  reply.mockRejectedValueOnce(new Error("Offline")).mockRejectedValueOnce(new api.ApiError(409, { error }));
  await render(<PrintRequestScreen />);
  await fireEvent.press(await screen.findByText("Accept counter"));
  await fireEvent.press(screen.getByText("Accept counter"));
  expect(reply.mock.calls[1]).toEqual(reply.mock.calls[0]);
  await waitFor(() => expect(screen.queryByText("Accept counter")).toBeNull());
  expect(read).toHaveBeenCalledTimes(2);
  expect(screen.getByText("This counter is no longer current. Review the latest details.")).toBeTruthy();
  expect(screen.queryByText(/tell Operations/)).toBeNull();
});

it.each([null, "unknown", "note"])("never accepts an absent or invalid counter ID (%s)", async (currentCounterId) => {
  read.mockResolvedValue(counter({ currentCounterId }));
  await render(<PrintRequestScreen />);
  await screen.findByText("Thank you");
  expect(screen.queryByText("Accept counter")).toBeNull();
});

it("does not infer pay or allow acceptance when counter terms are missing", async () => {
  const request = counter({ shopPayMinor: null });
  request.deal.events = request.deal.events.map((event) => ({ ...event, shopPayMinor: null }));
  read.mockResolvedValue(request);
  await render(<PrintRequestScreen />);
  await screen.findByText("The client suggests a new price");
  expect(screen.getByText("Client total ₱1,000.00")).toBeTruthy();
  expect(screen.getAllByText("Includes GRIDGO’s fee and any delivery charge.").length).toBeGreaterThan(0);
  expect(screen.getByText("Send a price offer below.")).toBeTruthy();
  expect(screen.queryByText(/You get|Shop pay|Accept counter/)).toBeNull();
  expect(screen.getByText("Price")).toBeTruthy();
});

it("keeps acceptance behind file review and complete counter terms", async () => {
  read.mockResolvedValue(counter({ fileChecked: false }));
  await render(<PrintRequestScreen />);
  await screen.findByText("Confirm file check");
  expect(screen.queryByText("Accept counter")).toBeNull();
  const partial = counter();
  partial.deal.events = partial.deal.events.map((event) => event.kind === "message"
    ? { ...event, readyAt: undefined } : event);
  read.mockResolvedValue(partial);
  await act(async () => { invalidate("notifications"); });
  await screen.findByText("Files checked");
  expect(screen.queryByText("Accept counter")).toBeNull();
});

it("makes a coded material readable without changing the client's file name", async () => {
  const request = detail();
  request.request.job.service.controls[0].options[0].label = "matte_150gsm";
  request.request.job.files[0].file.originalFilename = "print_me.pdf";
  read.mockResolvedValue(request);
  await render(<PrintRequestScreen />);
  expect(await screen.findByText("Matte 150gsm")).toBeTruthy();
  expect(screen.getByText("print_me.pdf")).toBeTruthy();
});

it("does not promise a job is available to print immediately after checkout", async () => {
  read.mockResolvedValue(detail({ status: "agreed", orderId: "placed" }));
  await render(<PrintRequestScreen />);
  await screen.findByText("Order placed");
  expect(screen.getByText("Wait for it to appear in Jobs before printing.")).toBeTruthy();
  expect(screen.queryByText("Sample.pdf")).toBeNull();
});

it("shows a dropped acceptance beside the button before the job details", async () => {
  read.mockResolvedValue(counter());
  reply.mockRejectedValueOnce(new Error("Offline"));
  await render(<PrintRequestScreen />);
  await fireEvent.press(await screen.findByText("Accept counter"));
  await screen.findByText(/Cannot reach GRIDGO/);
  const [button, notice, title] = screen.getAllByText(/Accept counter|Cannot reach GRIDGO|^Flyers$/);
  expect(button).toHaveTextContent("Accept counter");
  expect(notice).toHaveTextContent(/Cannot reach GRIDGO/);
  expect(title).toHaveTextContent("Flyers");
  expect(screen.getByRole("button", { name: "Accept counter" })).toBeEnabled();
});

it("sends one acceptance when the owner taps twice before the answer arrives", async () => {
  read.mockResolvedValue(counter());
  let finish!: (deal: Deal) => void;
  reply.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  await render(<PrintRequestScreen />);
  const accept = await screen.findByRole("button", { name: "Accept counter" });
  await fireEvent.press(accept);
  await fireEvent.press(accept);
  expect(reply).toHaveBeenCalledTimes(1);
  expect(accept).toBeDisabled();
  await act(async () => { finish(counter({ version: 4, status: "agreed", currentCounterId: null }).deal); });
  expect(screen.getByText("Agreed")).toBeTruthy();
});

it.each(["request_version_conflict", "counter_not_current"])("clears %s when a second owner already accepted", async (error) => {
  read.mockResolvedValueOnce(counter()).mockResolvedValue(counter({
    version: 4, status: "agreed", currentCounterId: null, shopPayMinor: 62800, readyAt: later(),
  }));
  reply.mockRejectedValueOnce(new api.ApiError(409, { error }));
  await render(<PrintRequestScreen />);
  await fireEvent.press(await screen.findByText("Accept counter"));
  expect(await screen.findByText("Agreed")).toBeTruthy();
  expect(screen.getByText("You get ₱628.00")).toBeTruthy();
  expect(screen.queryByText(/before replying|no longer current|tell Operations/)).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText("Accept counter")).toBeNull();
});

it("explains an older agreement total without offering a price change", async () => {
  read.mockResolvedValue(detail({ status: "agreed", agreedMinor: 1700, readyAt: later() }));
  await render(<PrintRequestScreen />);
  expect(await screen.findByText("Client total ₱17.00")).toBeTruthy();
  expect(screen.getByText("Includes GRIDGO’s fee and any delivery charge.")).toBeTruthy();
  expect(screen.queryByText(/You get|Send a price offer/)).toBeNull();
});
