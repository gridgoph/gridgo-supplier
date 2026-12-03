import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";

import ExpressOfferScreen from "@/app/express-offer";
import SendPriceSheet from "@/app/express-price";
import * as api from "@/lib/api";
import { useSession } from "@/store/session";
import { useToasts } from "@/store/toasts";

/**
 * Discuss price on a new Express order (report 14BC3220, gridgo-api
 * docs/EXPRESS_API.md "Price discussion"): the button and tip, the paused
 * clock while discussing, the agreed-price sheet, and both results.
 */

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), navigate: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: () => ({ orderId: "ord_x", id: "ord_x" }),
  useFocusEffect: (callback: () => void) => { jest.requireActual("react").useEffect(callback, [callback]); },
}));
jest.mock("react-native-keyboard-controller", () => {
  const { View } = require("react-native");
  return { KeyboardAvoidingView: (props: Record<string, unknown>) => <View {...props} /> };
});
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  getFile: jest.fn(),
  getClientChat: jest.fn(),
  acceptExpress: jest.fn(),
  declineExpress: jest.fn(),
  startPriceDiscussion: jest.fn(),
  sendPriceOffer: jest.fn(),
  getPriceDiscussion: jest.fn(),
}));

const listedDiscussion = (overrides: Record<string, unknown> = {}) => ({
  status: "discussing",
  startedAt: new Date(Date.now() - 60_000).toISOString(),
  deadlineAt: new Date(Date.now() + 4 * 60_000).toISOString(),
  listedPrintingMinor: 3600,
  product: { type: "documents", code: "documents", unit: "page", unitCount: 12, requiresManualSelection: false },
  offer: null,
  resolvedAt: null,
  choiceDeadlineAt: null,
  destination: null,
  ...overrides,
});

/** An accept-first offer: 60 seconds, 12 pages at ₱3 a page. */
const offer = (overrides: { status?: string; state?: string; discussion?: Record<string, unknown> | null; note?: string } = {}) => {
  const now = Date.now();
  return {
    id: "ord_x", title: "Express print", state: overrides.state ?? "supplier_assigned", timeline: [],
    clientId: "c", supplierId: "shop", riderId: null, productId: "p", quantity: 1, size: "", material: "",
    deadline: null, address: "", zone: "", totalMinor: 4350, deliveryFeeMinor: 0, paymentMethod: null,
    paymentStatus: "unpaid", promisedDate: null, artworkName: null,
    createdAt: "2026-12-03T00:00:00Z", updatedAt: "2026-12-03T00:00:00Z",
    supplierPriceMinor: 3600,
    orderType: "express", fulfillmentMode: "pickup",
    shopAcceptance: {
      assignedAt: new Date(now - 18_000).toISOString(),
      deadlineAt: new Date(now + 42_000).toISOString(),
      windowSeconds: 60, status: overrides.status ?? "pending",
    },
    productionItems: overrides.note ? [{ id: "l1", itemName: "Docs", specialInstructions: overrides.note }] : [],
    expressOrder: {
      status: "sending", acceptFlow: 2, acceptWindowSeconds: 60, request: { attempt: 1 },
      product: { type: "documents", code: "documents", unit: "page", unitCount: 12, requiresManualSelection: false },
      ...(overrides.discussion ? { priceDiscussion: overrides.discussion } : {}),
      printSettings: [{ fileId: "f1", pages: { total: 12, range: null, printed: 12 }, copies: 1, colour: "colour", paper: "a4", sides: "one", layout: "fit_to_paper", note: overrides.note ?? "" }],
    },
  } as unknown as api.Order;
};

const owner = { id: "u1", email: "o@example.test", name: "Dana", role: "supplier", supplierName: "Sample Print Hub" } as api.User;

beforeEach(() => {
  jest.clearAllMocks();
  (api.getFile as jest.Mock).mockResolvedValue({ originalFilename: "Thesis.pdf" });
  (api.getClientChat as jest.Mock).mockResolvedValue({ chat: null, messages: [], nextAfter: null });
  (api.getPriceDiscussion as jest.Mock).mockResolvedValue(null);
  useSession.setState({ user: owner });
  useToasts.getState().clear();
});

describe("New Express order", () => {
  it("offers Discuss price beside Decline, above Accept, with the tip and the price per page", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(offer());
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("express-alert-discuss")).toBeTruthy();
    expect(screen.getByTestId("express-alert-discuss")).toHaveTextContent("Discuss price");
    expect(screen.getByTestId("express-alert-decline")).toBeTruthy();
    expect(screen.getByText("Accept · ₱36")).toBeTruthy();
    expect(screen.getByTestId("express-alert-discuss-tip")).toHaveTextContent(
      "File costs more to print than your listed price? Tap Discuss price to chat with the client. Your clock pauses for 5 minutes.",
    );
    expect(screen.getByTestId("express-alert-per-unit")).toHaveTextContent("₱3.00 per page");
    await view.unmount();
  });

  it("is not offered to Staff, who never see the shop's money", async () => {
    useSession.setState({ user: { ...owner, name: "Jo", shopRole: "staff", shopStatus: "active", shopId: "shop" } as api.User });
    (api.getOrder as jest.Mock).mockResolvedValue(offer());
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByText("Accept")).toBeTruthy();
    expect(screen.queryByTestId("express-alert-discuss")).toBeNull();
    expect(screen.queryByTestId("express-alert-discuss-tip")).toBeNull();
    await view.unmount();
  });

  it("Discuss price starts the discussion and opens the Express chat", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(offer());
    (api.startPriceDiscussion as jest.Mock).mockResolvedValue(undefined);
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByTestId("express-alert-discuss"));
    expect(api.startPriceDiscussion).toHaveBeenCalledWith("ord_x");
    expect(router.push).toHaveBeenCalledWith({ pathname: "/job/[id]/client-messages", params: { id: "ord_x" } });
    await view.unmount();
  });

  it("says why when GRIDGO refuses a second discussion", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(offer());
    (api.startPriceDiscussion as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "express_price_discussion_used" }));
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByTestId("express-alert-discuss"));
    expect(await screen.findByText("You already discussed the price on this job.")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    await view.unmount();
  });

  it("while discussing: the clock is paused, the five minutes show, Decline stays, Discuss price is gone", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(offer({ status: "discussing", discussion: listedDiscussion() }));
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("express-alert-discussing")).toBeTruthy();
    expect(screen.getByText("Discussing price")).toBeTruthy();
    expect(screen.getByTestId("express-alert-discussion-clock-time").props.children).toMatch(/^[34]:\d\d$/);
    expect(screen.queryByTestId("express-alert-clock")).toBeNull();
    expect(screen.queryByTestId("express-alert-discuss")).toBeNull();
    expect(screen.queryByTestId("express-alert-accept")).toBeNull();
    expect(screen.getByTestId("express-alert-decline")).toBeTruthy();
    await fireEvent.press(screen.getByText("Open chat"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/job/[id]/client-messages", params: { id: "ord_x" } });
    await view.unmount();
  });

  it("says the client agreed", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(
      offer({ state: "awaiting_initial_payment", status: "accepted", discussion: listedDiscussion({ status: "agreed" }) }),
    );
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByText("Client agreed.")).toBeTruthy();
    expect(screen.getByText("It's on To do.")).toBeTruthy();
    await view.unmount();
  });

  it("says no deal once the job has gone to another shop, read from the discussion route", async () => {
    // The five minutes have just run out on this phone; the next read finds the job gone.
    const ended = listedDiscussion({ status: "price_sent", deadlineAt: new Date(Date.now() - 1000).toISOString() });
    (api.getOrder as jest.Mock)
      .mockResolvedValueOnce(offer({ status: "discussing", discussion: ended }))
      .mockRejectedValue(new api.ApiError(403, { error: "forbidden" }));
    (api.getPriceDiscussion as jest.Mock).mockResolvedValue({
      ...listedDiscussion({ status: "disagreed" }),
      product: { unit: "page", unitCount: 12 },
      destination: "another_shop",
    });
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByText("No deal.")).toBeTruthy();
    expect(screen.getByText("It went to another shop.")).toBeTruthy();
    expect(api.getPriceDiscussion).toHaveBeenCalledWith("ord_x");
    await view.unmount();
  });
});

describe("opened from a no-deal notice", () => {
  it("says the result even though the job is already another shop's", async () => {
    (api.getOrder as jest.Mock).mockRejectedValue(new api.ApiError(403, { error: "forbidden" }));
    (api.getPriceDiscussion as jest.Mock).mockResolvedValue({
      ...listedDiscussion({ status: "timed_out" }),
      product: { unit: "page", unitCount: 12 },
      destination: "map",
    });
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByText("No deal.")).toBeTruthy();
    expect(screen.getByText("It went to another shop.")).toBeTruthy();
    expect(screen.queryByText(/not allowed|not open to your shop/)).toBeNull();
    expect(screen.getByText("Back to To do")).toBeTruthy();
    await view.unmount();
  });
});

describe("Send agreed price", () => {
  const discussing = () => offer({ status: "discussing", discussion: listedDiscussion() });

  it("shows the listed price, and the new price live per page against it", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(discussing());
    const view = await render(<SendPriceSheet />);
    expect(await screen.findByText("Your listed price: ₱36.00 · ₱3.00 per page · 12 pages")).toBeTruthy();
    expect(screen.getByText("New printing price (you get)")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("New printing price (you get)"), "54");
    expect(screen.getByTestId("express-price-change")).toHaveTextContent("₱4.50 per page · +₱18.00 from your listed price");
    expect(screen.getByText("Send to client · ₱54.00")).toBeTruthy();
    await view.unmount();
  });

  it("refuses a price that is not higher, and asks for a reason", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(discussing());
    const view = await render(<SendPriceSheet />);
    await fireEvent.changeText(await screen.findByLabelText("New printing price (you get)"), "36");
    expect(screen.getByTestId("express-price-error")).toHaveTextContent("Make it higher than your listed price of ₱36.00.");
    await fireEvent.press(screen.getByTestId("express-price-send"));
    expect(api.sendPriceOffer).not.toHaveBeenCalled();
    expect(screen.getByText("Pick why the price is higher.")).toBeTruthy();
    await view.unmount();
  });

  it("sends the price, the reason and the note, held to 100 characters", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(discussing());
    (api.sendPriceOffer as jest.Mock).mockResolvedValue(undefined);
    const view = await render(<SendPriceSheet />);
    await fireEvent.changeText(await screen.findByLabelText("New printing price (you get)"), "54.00");
    await fireEvent.press(screen.getByText("Heavy ink or photos"));
    await fireEvent.changeText(screen.getByLabelText("Short note for the client"), `8 pages are full-page photos ${"x".repeat(120)}`);
    expect(screen.getByLabelText("Short note for the client").props.value).toHaveLength(100);
    await fireEvent.press(screen.getByTestId("express-price-send"));
    expect(api.sendPriceOffer).toHaveBeenCalledWith("ord_x", {
      printingMinor: 5400,
      reason: "heavy_ink_or_photos",
      note: `8 pages are full-page photos ${"x".repeat(71)}`,
    });
    expect(router.back).toHaveBeenCalled();
    await view.unmount();
  });

  it("asks for the notes tick when the client wrote notes", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(offer({ status: "discussing", discussion: listedDiscussion(), note: "Staple it" }));
    (api.sendPriceOffer as jest.Mock).mockResolvedValue(undefined);
    const view = await render(<SendPriceSheet />);
    await fireEvent.changeText(await screen.findByLabelText("New printing price (you get)"), "54");
    await fireEvent.press(screen.getByText("Special paper"));
    await fireEvent.press(screen.getByTestId("express-price-send"));
    expect(api.sendPriceOffer).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("I've read the client's notes"));
    await fireEvent.press(screen.getByTestId("express-price-send"));
    expect(api.sendPriceOffer).toHaveBeenCalledWith("ord_x", { printingMinor: 5400, reason: "special_paper", specialInstructionsRead: true });
    await view.unmount();
  });

  it("is closed once the one card is sent", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(
      offer({
        status: "discussing",
        discussion: listedDiscussion({
          status: "price_sent",
          offer: {
            id: "m9", reason: "other", note: null,
            oldPrice: { printingMinor: 3600, perUnitMinor: 300, gridgoFeeMinor: 750 },
            newPrice: { printingMinor: 5400, perUnitMinor: 450, gridgoFeeMinor: 1100 },
          },
        }),
      }),
    );
    const view = await render(<SendPriceSheet />);
    expect(await screen.findByText("You already sent a price on this job.")).toBeTruthy();
    expect(screen.queryByTestId("express-price-send")).toBeNull();
    await view.unmount();
  });
});
