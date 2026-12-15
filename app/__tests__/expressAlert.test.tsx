import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";

import ExpressOfferScreen from "@/app/express-offer";
import DeclineJobScreen from "@/app/job/[id]/decline";
import * as api from "@/lib/api";
import { ALERT_DECLINE_REASON } from "@/lib/expressAlert";
import { resetServerClock } from "@/lib/serverClock";
import { useSession } from "@/store/session";
import { askConfirm } from "@/store/sheets";
import { useToasts } from "@/store/toasts";

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), navigate: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: () => ({ orderId: "ord_x", id: "ord_x" }),
  useFocusEffect: (callback: () => void) => { jest.requireActual("react").useEffect(callback, [callback]); },
}));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  getSettings: jest.fn(),
  getFile: jest.fn(),
  acceptExpress: jest.fn(),
  declineExpress: jest.fn(),
}));
jest.mock("@/store/sheets", () => ({ ...jest.requireActual("@/store/sheets"), askConfirm: jest.fn() }));

/** An accept-first offer (gridgo-api docs/EXPRESS_API.md): 60 seconds, no working minutes. */
const offer = (overrides: { secondsLeft?: number; note?: string } = {}) => {
  const now = Date.now();
  const left = overrides.secondsLeft ?? 31;
  return {
    id: "ord_x", title: "Express print", state: "supplier_assigned", timeline: [],
    clientId: "c", supplierId: "shop", riderId: null, productId: "p", quantity: 1, size: "", material: "",
    deadline: null, address: "", zone: "", totalMinor: 13350, deliveryFeeMinor: 0, paymentMethod: null,
    paymentStatus: "unpaid", promisedDate: null, artworkName: null,
    createdAt: "2026-11-30T02:00:00Z", updatedAt: "2026-11-30T02:00:00Z",
    supplierPriceMinor: 10800,
    orderType: "express", fulfillmentMode: "pickup",
    shopAcceptance: {
      assignedAt: new Date(now - (60 - left) * 1000).toISOString(),
      deadlineAt: new Date(now + left * 1000).toISOString(),
      windowSeconds: 60, status: "pending",
    },
    productionItems: overrides.note ? [{ id: "l1", itemName: "Docs", specialInstructions: overrides.note }] : [],
    expressOrder: {
      status: "sending", acceptFlow: 2, acceptWindowSeconds: 60, request: { attempt: 1 },
      printSettings: [{ fileId: "f1", pages: { total: 12, range: null, printed: 12 }, copies: 3, colour: "bw", paper: "a4", sides: "one", layout: "fit_to_paper", note: overrides.note ?? "" }],
    },
  } as unknown as api.Order;
};

const owner = { id: "u1", email: "o@example.test", name: "Dana", role: "supplier", supplierName: "Sample Print Hub" } as api.User;

beforeEach(() => {
  jest.clearAllMocks();
  (api.getSettings as jest.Mock).mockResolvedValue({});
  (api.getFile as jest.Mock).mockResolvedValue({ originalFilename: "Sample-Quotation.pdf" });
  useSession.setState({ user: owner });
  useToasts.getState().clear();
  // A phone that has read GRIDGO's time (lib/serverClock.ts).
  resetServerClock();
});

it("shows the clock, what the printing pays, the pages and the file (report 14BC3220, P1-R1)", async () => {
  (api.getOrder as jest.Mock).mockResolvedValue(offer());
  const view = await render(<ExpressOfferScreen />);
  expect(await screen.findByLabelText("Sample-Quotation.pdf")).toBeTruthy();
  expect(screen.getByText("New Express order")).toBeTruthy();
  expect(screen.getByTestId("express-alert-back")).toBeTruthy();
  expect(screen.getByText("Answer within")).toBeTruthy();
  expect(screen.getByTestId("express-alert-clock").props.children).toMatch(/^0:(3[01])$/);
  expect(screen.getByText("Next shop at 0:00")).toBeTruthy();
  expect(screen.getByText("You earn")).toBeTruthy();
  expect(screen.getByText("₱108.00")).toBeTruthy();
  expect(screen.getByTestId("express-alert-pages")).toHaveTextContent(/^Pages\d+Client picks up here$/);
  expect(screen.getByText("TO PRINT")).toBeTruthy();
  expect(screen.getByText("12 pages · A4 · B&W · 3 copies")).toBeTruthy();
  expect(screen.getByText("Accept · ₱108.00")).toBeTruthy();
  // An Owner on an accept-first offer also gets Discuss price (report 14BC3220).
  expect(screen.getByTestId("express-alert-discuss")).toBeTruthy();
  // The client's total never reaches the shop's screen.
  expect(screen.queryByText(api.formatPhp(13350))).toBeNull();
  await view.unmount();
});

it("says how many pages GRIDGO measured as full colour under the file (report 14BC3220, image 4)", async () => {
  const order = offer();
  const print = (order.expressOrder as unknown as { printSettings: Record<string, unknown>[] }).printSettings[0];
  Object.assign(print, { colour: "colour", copies: 1, pagePricing: { counts: { bw: 1, light: 3, full: 8 }, pages: [] } });
  (api.getOrder as jest.Mock).mockResolvedValue(order);
  const view = await render(<ExpressOfferScreen />);
  expect(await screen.findByText("12 pages · A4 · Colour · 1 copy")).toBeTruthy();
  expect(screen.getByTestId("express-alert-colour")).toHaveTextContent("8 pages full colour");
  expect(screen.queryByText(/photo/i)).toBeNull();
  await view.unmount();
});

it("draws no colour line on a B&W file", async () => {
  (api.getOrder as jest.Mock).mockResolvedValue(offer());
  const view = await render(<ExpressOfferScreen />);
  await screen.findByText("12 pages · A4 · B&W · 3 copies");
  expect(screen.queryByTestId("express-alert-colour")).toBeNull();
  expect(screen.queryByTestId("design-link-chip")).toBeNull();
  await view.unmount();
});

it("shows Design link attached in the alert card when the client attached a link", async () => {
  const withLink = {
    ...offer(),
    productionItems: [
      { id: "l1", itemName: "Docs", artworkLinks: [{ formatCode: "canva_link", url: "https://www.canva.com/design/DAG1/view" }] },
    ],
  } as unknown as api.Order;
  (api.getOrder as jest.Mock).mockResolvedValue(withLink);
  const view = await render(<ExpressOfferScreen />);
  expect(await screen.findByText("Design link attached")).toBeTruthy();
  expect(screen.getByTestId("design-link-chip")).toBeTruthy();
  await view.unmount();
});

it("staff accept for the shop without seeing its money", async () => {
  useSession.setState({ user: { ...owner, name: "Jo", shopRole: "staff", shopStatus: "active", shopId: "shop" } as api.User });
  (api.getOrder as jest.Mock).mockResolvedValue(offer());
  const view = await render(<ExpressOfferScreen />);
  expect(await screen.findByText("Accept")).toBeTruthy();
  expect(screen.queryByText("You earn")).toBeNull();
  expect(screen.queryByText(/₱/)).toBeNull();
  expect(screen.getByTestId("express-alert-pages")).toBeTruthy();
  await view.unmount();
});

it("accepts in one tap and closes", async () => {
  (api.getOrder as jest.Mock).mockResolvedValue(offer());
  (api.acceptExpress as jest.Mock).mockResolvedValue(undefined);
  const view = await render(<ExpressOfferScreen />);
  await fireEvent.press(await screen.findByTestId("express-alert-accept"));
  expect(api.acceptExpress).toHaveBeenCalledWith("ord_x", false);
  expect(router.back).toHaveBeenCalled();
  await view.unmount();
});

it("declines in one tap: no question, no warning, and it closes", async () => {
  (api.getOrder as jest.Mock).mockResolvedValue(offer());
  (api.declineExpress as jest.Mock).mockResolvedValue(undefined);
  const view = await render(<ExpressOfferScreen />);
  await fireEvent.press(await screen.findByTestId("express-alert-decline"));
  expect(askConfirm).not.toHaveBeenCalled();
  expect(api.declineExpress).toHaveBeenCalledWith("ord_x", ALERT_DECLINE_REASON);
  expect(router.back).toHaveBeenCalled();
  expect(useToasts.getState().toasts.map((toast) => toast.title)).toContain("Declined");
  await view.unmount();
});

it("asks for the notes tick before accepting when the client wrote notes", async () => {
  (api.getOrder as jest.Mock).mockResolvedValue(offer({ note: "Staple each copy" }));
  (api.acceptExpress as jest.Mock).mockResolvedValue(undefined);
  const view = await render(<ExpressOfferScreen />);
  await fireEvent.press(await screen.findByTestId("express-alert-accept"));
  expect(api.acceptExpress).not.toHaveBeenCalled();
  expect(screen.getByText("Tick that you read the notes to accept.")).toBeTruthy();
  await fireEvent.press(screen.getByText("I've read the notes"));
  await fireEvent.press(screen.getByTestId("express-alert-accept"));
  expect(api.acceptExpress).toHaveBeenCalledWith("ord_x", true);
  await view.unmount();
});

it("says time is up when the minute ran out", async () => {
  (api.getOrder as jest.Mock).mockResolvedValue(offer());
  (api.acceptExpress as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "shop_acceptance_expired" }));
  const view = await render(<ExpressOfferScreen />);
  await fireEvent.press(await screen.findByTestId("express-alert-accept"));
  expect(await screen.findByText("Time's up")).toBeTruthy();
  expect(screen.getByText("It went to the next shop.")).toBeTruthy();
  expect(screen.getByText("Back to To do")).toBeTruthy();
  expect(screen.queryByTestId("express-alert-clock")).toBeNull();
  await view.unmount();
});

describe("in a browser, where GRIDGO's time cannot be read", () => {
  beforeEach(() => resetServerClock(0, false));

  it("never says time's up on the phone's clock alone: every answer stays while GRIDGO says pending, and it asks GRIDGO again", async () => {
    // On this phone's clock the minute ended 10 s ago; GRIDGO still says pending, then says it timed out.
    const late = offer({ secondsLeft: -10 });
    const expired = { ...late, shopAcceptance: { ...late.shopAcceptance!, status: "timed_out" as const } } as api.Order;
    (api.getOrder as jest.Mock).mockResolvedValueOnce(late).mockResolvedValueOnce(late).mockResolvedValue(expired);
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("express-alert-decline")).toBeTruthy();
    expect(screen.getByTestId("express-alert-accept")).toBeTruthy();
    expect(screen.getByTestId("express-alert-discuss")).toBeTruthy();
    expect(screen.queryByText("Time's up")).toBeNull();
    expect(screen.getByTestId("express-alert-clock")).toHaveTextContent("Checking…");
    // GRIDGO is asked again, and its own answer ends the minute.
    expect(await screen.findByText("Back to To do", {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByTestId("express-alert-decline")).toBeNull();
    expect((api.getOrder as jest.Mock).mock.calls.length).toBeGreaterThan(2);
    await view.unmount();
  }, 15000);

  it("shows no figure while the minute runs either, since the phone's clock may be off in either direction", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(offer({ secondsLeft: 40 }));
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("express-alert-clock")).toHaveTextContent("Checking…");
    expect(screen.getByTestId("express-alert-clock").props.accessibilityLabel).toBe("Checking the time left with GRIDGO");
    await view.unmount();
  });
});

it("says so when someone on the team already answered", async () => {
  const answered = { ...offer(), state: "awaiting_initial_payment", shopAcceptance: { ...offer().shopAcceptance, status: "accepted" } } as api.Order;
  (api.getOrder as jest.Mock).mockResolvedValue(answered);
  const view = await render(<ExpressOfferScreen />);
  expect(await screen.findByText("Accepted")).toBeTruthy();
  expect(screen.queryByTestId("express-alert-accept")).toBeNull();
  await view.unmount();
});

it("an accept-first decline from the job's own screen asks nothing and promises no clean record", async () => {
  (api.getOrder as jest.Mock).mockResolvedValue(offer());
  (api.declineExpress as jest.Mock).mockResolvedValue(undefined);
  const view = await render(<DeclineJobScreen />);
  expect(await screen.findByText("Why can't you take it?")).toBeTruthy();
  expect(screen.getByTestId("express-decline-no-penalty").props.children).toBe(
    "Saying no is OK. No warning; it only lowers your accept rate.",
  );
  await fireEvent.press(screen.getByText("Printer is down"));
  await fireEvent.press(screen.getByText("Send to another shop"));
  expect(askConfirm).not.toHaveBeenCalled();
  expect(api.declineExpress).toHaveBeenCalledWith("ord_x", "Printer is down");
  expect(await screen.findByText("No warning. It only lowers your accept rate.")).toBeTruthy();
  await view.unmount();
});

it.each([true, false])("handles a server-confirmed timeout with newOrderFlow enabled=%s", async (enabled) => {
  const job = offer();
  (api.getSettings as jest.Mock).mockResolvedValue({ newOrderFlow: { enabled } });
  (api.getOrder as jest.Mock).mockResolvedValue({ ...job, shopAcceptance: { ...job.shopAcceptance, status: "timed_out" } });
  await render(<ExpressOfferScreen />);
  expect(await screen.findByText(enabled ? "Time's up" : "No longer yours")).toBeTruthy();
  if (enabled) {
    expect(screen.getByText("The time to answer this offer ran out.")).toBeTruthy();
    expect(screen.queryByText(/Someone on your team|went to the next shop/)).toBeNull();
  }
  expect(screen.queryByTestId("express-alert-accept")).toBeNull();
});

it("does not attribute an unavailable offer to the team without a recorded answer", async () => {
  const job = offer();
  (api.getSettings as jest.Mock).mockResolvedValue({ newOrderFlow: { enabled: true } });
  (api.getOrder as jest.Mock).mockResolvedValue({ ...job, state: "cancelled", shopAcceptance: null });
  await render(<ExpressOfferScreen />);
  expect(await screen.findByText("This offer is no longer available.")).toBeTruthy();
  expect(screen.queryByText(/Time's up|Someone on your team/)).toBeNull();
});
