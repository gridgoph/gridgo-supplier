import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";

import ExpressOfferScreen from "@/app/express-offer";
import * as api from "@/lib/api";
import { parseAskPriceForm } from "@/lib/askPrice";
import { resetServerClock } from "@/lib/serverClock";
import { useSession } from "@/store/session";

/**
 * Ask price on a new Express order (gridgo-api#530, docs/EXPRESS_API.md "Ask
 * price"): a shop with no live rate gets GRIDGO's own form instead of Accept,
 * fills it in whole pesos inside the minute, and sees what it earns as it types.
 */

jest.mock("expo-router", () => {
  const React = jest.requireActual("react");
  return {
    router: { back: jest.fn(), navigate: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
    useLocalSearchParams: () => ({ orderId: "ord_ask", id: "ord_ask" }),
    useFocusEffect: (callback: () => void | (() => void)) => {
      React.useEffect(callback, [callback]);
    },
  };
});
jest.mock("react-native-keyboard-controller", () => {
  const { ScrollView, View } = require("react-native");
  return {
    KeyboardAvoidingView: (props: Record<string, unknown>) => <View {...props} />,
    KeyboardAwareScrollView: (props: Record<string, unknown>) => <ScrollView {...props} />,
  };
});
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  getFile: jest.fn(),
  getClientChat: jest.fn(),
  acceptExpress: jest.fn(),
  getPriceDiscussion: jest.fn(),
  getAskPriceForm: jest.fn(),
  saveAskPrices: jest.fn(),
  askPriceNotNow: jest.fn(),
}));

const product = { type: "documents", code: "documents", name: "Documents", unit: "page" };

/** An Ask price offer: 12 pages, 8 black-and-white and 4 colour, a minute to answer. */
const askJob = (overrides: { discussion?: string; note?: string; deadlineMs?: number } = {}) =>
  ({
    id: "ord_ask", title: "Express print", state: "supplier_assigned", timeline: [],
    clientId: "c", supplierId: "shop", riderId: null, productId: "p", quantity: 1, size: "", material: "",
    deadline: null, address: "", zone: "", totalMinor: null, deliveryFeeMinor: 0, paymentMethod: null,
    paymentStatus: "unpaid", promisedDate: null, artworkName: null,
    createdAt: "2026-12-05T00:00:00Z", updatedAt: "2026-12-05T00:00:00Z",
    supplierPriceMinor: null, orderType: "express", fulfillmentMode: "pickup",
    shopAcceptance: {
      assignedAt: new Date(Date.now() - 15_000).toISOString(),
      deadlineAt: new Date(Date.now() + (overrides.deadlineMs ?? 45_000)).toISOString(),
      windowSeconds: 60, status: "pending",
    },
    productionItems: overrides.note ? [{ id: "l1", itemName: "Docs", specialInstructions: overrides.note }] : [],
    expressOrder: {
      status: "sending", acceptFlow: 2, askPrice: true,
      product: { ...product, unitCount: 12 },
      priceDiscussion: { status: overrides.discussion ?? "awaiting_prices", deadlineAt: null },
      printSettings: [{ fileId: "f1", pages: { total: 12, range: null, printed: 12 }, copies: 1, colour: "colour", paper: "a4", sides: "one", layout: "fit_to_paper", note: overrides.note ?? "" }],
    },
  }) as unknown as api.Order;

const askForm = (valuesMinor: Record<string, number | null> = { bwMinor: null, colourMinor: null }) => ({
  orderId: "ord_ask",
  acceptBy: new Date(Date.now() + 45_000).toISOString(),
  product,
  priceGroups: [
    {
      key: "documents", product, paper: null, planType: null, ink: null,
      fields: [
        { key: "bwMinor", label: "Black & white", unit: "page" },
        { key: "colourMinor", label: "Colour", unit: "page" },
      ],
      unitCounts: { bwMinor: 8, colourMinor: 4 },
      valuesMinor,
    },
  ],
});

const owner = { id: "u1", email: "o@example.test", name: "Dana", role: "supplier", supplierName: "Sample Print Hub" } as api.User;

beforeEach(() => {
  jest.clearAllMocks();
  (api.getFile as jest.Mock).mockResolvedValue({ originalFilename: "Thesis.pdf" });
  (api.getClientChat as jest.Mock).mockResolvedValue({ chat: null, messages: [], nextAfter: null });
  (api.getPriceDiscussion as jest.Mock).mockResolvedValue(null);
  useSession.setState({ user: owner });
  resetServerClock();
});

describe("Ask price", () => {
  it("opens GRIDGO's form instead of Accept, with the minute and the units", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm()));
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("ask-price-group-documents")).toBeTruthy();
    expect(api.getAskPriceForm).toHaveBeenCalledWith("ord_ask");
    expect(screen.getByText("Set your prices within")).toBeTruthy();
    expect(screen.getByTestId("ask-price-clock")).toBeTruthy();
    expect(screen.getByText("Black & white (per page)")).toBeTruthy();
    expect(screen.getByText("8 pages in this job")).toBeTruthy();
    expect(screen.getByText("4 pages in this job")).toBeTruthy();
    expect(screen.queryByTestId("express-alert-accept")).toBeNull();
    expect(screen.getByTestId("ask-price-earn-amount")).toHaveTextContent("—");
    await view.unmount();
  });

  it("shows earnings as units times rate and saves exactly the fields sent", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm()));
    (api.saveAskPrices as jest.Mock).mockResolvedValue({ listingStatus: "live" });
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.changeText(await screen.findByLabelText("Documents, Black & white, per page"), "3");
    expect(screen.getByTestId("ask-price-earn-amount")).toHaveTextContent("₱24");
    expect(screen.getByTestId("ask-price-line-documents-bwMinor")).toHaveTextContent("₱3 × 8 pages = ₱24");
    await fireEvent.changeText(screen.getByLabelText("Documents, Colour, per page"), "10");
    expect(screen.getByTestId("ask-price-earn-amount")).toHaveTextContent("₱64");
    await fireEvent.press(screen.getByText("Send prices · ₱64"));
    expect(api.saveAskPrices).toHaveBeenCalledWith("ord_ask", {
      pricesMinor: { documents: { bwMinor: 300, colourMinor: 1000 } },
    });
    expect(await screen.findByText("Prices sent")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("ask-price-open-chat"));
    expect(router.replace).toHaveBeenCalledWith({ pathname: "/job/[id]/client-messages", params: { id: "ord_ask" } });
    await view.unmount();
  });

  it("prefills the shop's recorded rates and says when GRIDGO reviews the listing first", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 200, colourMinor: null })));
    (api.saveAskPrices as jest.Mock).mockResolvedValue({ listingStatus: "pending_review" });
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByDisplayValue("2")).toBeTruthy();
    expect(screen.getByTestId("ask-price-earn-amount")).toHaveTextContent("₱16");
    // A field left empty is named, and nothing is sent.
    await fireEvent.press(screen.getByText("Send prices"));
    expect(api.saveAskPrices).not.toHaveBeenCalled();
    expect(screen.getByText("Enter a price.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Documents, Colour, per page"), "5");
    await fireEvent.press(screen.getByText("Send prices · ₱36"));
    expect(await screen.findByText("Prices saved")).toBeTruthy();
    expect(screen.getByText(/GRIDGO checks your new listing first/)).toBeTruthy();
    expect(screen.getByTestId("ask-price-done")).toBeTruthy();
    await view.unmount();
  });

  it("asks the notes to be read before sending, and sends the tick", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob({ note: "Staple top left" }));
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 200, colourMinor: 500 })));
    (api.saveAskPrices as jest.Mock).mockResolvedValue({ listingStatus: "live" });
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Send prices · ₱36"));
    expect(api.saveAskPrices).not.toHaveBeenCalled();
    expect(screen.getByText("Tick that you read the notes to send your prices.")).toBeTruthy();
    await fireEvent.press(screen.getByText("I've read the notes"));
    await fireEvent.press(screen.getByText("Send prices · ₱36"));
    expect(api.saveAskPrices).toHaveBeenCalledWith("ord_ask", {
      pricesMinor: { documents: { bwMinor: 200, colourMinor: 500 } },
      specialInstructionsRead: true,
    });
    await view.unmount();
  });

  it("Not now is one tap with no warning", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm()));
    (api.askPriceNotNow as jest.Mock).mockResolvedValue(undefined);
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByTestId("ask-price-not-now"));
    expect(api.askPriceNotNow).toHaveBeenCalledWith("ord_ask");
    expect(await screen.findByText("Not this time")).toBeTruthy();
    await view.unmount();
  });

  it("a late save says time is up instead of offering the form again", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 200, colourMinor: 500 })));
    (api.saveAskPrices as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "express_ask_price_closed" }));
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Send prices · ₱36"));
    expect(await screen.findByText("Time's up. The client will choose another shop.")).toBeTruthy();
    expect(screen.queryByTestId("ask-price-send")).toBeNull();
    await view.unmount();
  });

  it("is not a form for Staff, who never set the shop's prices", async () => {
    useSession.setState({ user: { ...owner, name: "Jo", shopRole: "staff", shopStatus: "active", shopId: "shop" } as api.User });
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("ask-price-staff")).toBeTruthy();
    expect(screen.getByText(/Only the shop owner can set prices/)).toBeTruthy();
    expect(api.getAskPriceForm).not.toHaveBeenCalled();
    expect(screen.queryByTestId("ask-price-send")).toBeNull();
    await act(async () => undefined);
    await view.unmount();
  });

  it("an ordinary priced offer still shows Accept", async () => {
    const priced = askJob();
    (priced as unknown as { expressOrder: Record<string, unknown> }).expressOrder.askPrice = false;
    (api.getOrder as jest.Mock).mockResolvedValue(priced);
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("express-alert-accept")).toBeTruthy();
    expect(screen.queryByTestId("ask-price")).toBeNull();
    await view.unmount();
  });
});
