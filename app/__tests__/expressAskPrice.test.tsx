import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { router } from "expo-router";
import { AccessibilityInfo, Platform } from "react-native";
import { KeyboardController, useKeyboardState } from "react-native-keyboard-controller";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import ExpressOfferScreen from "@/app/express-offer";
import AcceptJobScreen from "@/app/job/[id]/accept";
import { PriceOfferCard } from "@/components/express/PriceOfferCard";
import { spacing } from "@/constants/theme";
import * as api from "@/lib/api";
import { parseAskPriceForm } from "@/lib/askPrice";
import { invalidate, setLiveOwner } from "@/lib/live";
import { loadBoard } from "@/lib/listingsApi";
import { parsePriceOffer } from "@/lib/priceDiscussion";
import { resetServerClock } from "@/lib/serverClock";
import { useSession } from "@/store/session";

/**
 * Ask price on a new Express order (gridgo-api#530, docs/EXPRESS_API.md "Ask
 * price"): a shop with no live rate gets GRIDGO's own form instead of Accept,
 * fills it in whole pesos inside the minute, and sees what it earns as it types.
 */

const mockRedirect = jest.fn();
const mockScrollToEnd = jest.fn();
jest.mock("expo-router", () => {
  const React = jest.requireActual("react");
  return {
    Redirect: ({ href }: { href: unknown }) => {
      mockRedirect(href);
      return null;
    },
    router: { back: jest.fn(), navigate: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
    useLocalSearchParams: () => ({ orderId: "ord_ask", id: "ord_ask" }),
    useFocusEffect: (callback: () => void | (() => void)) => {
      React.useEffect(callback, [callback]);
    },
  };
});
jest.mock("react-native-keyboard-controller", () => {
  const React = jest.requireActual("react");
  const { ScrollView, View } = jest.requireActual("react-native");
  return {
    KeyboardController: { dismiss: jest.fn() },
    useKeyboardState: jest.fn(() => false),
    KeyboardAvoidingView: (props: Record<string, unknown>) => <View {...props} />,
    KeyboardAwareScrollView: function MockScroll({ ref, ...props }: Record<string, unknown>) {
      React.useImperativeHandle(ref, () => ({ scrollToEnd: mockScrollToEnd }));
      return <ScrollView {...props} testID="form-scroll" />;
    },
    KeyboardStickyView: (props: Record<string, unknown>) => <View {...props} testID="sticky-footer" />,
  };
});
jest.mock("@/lib/listingsApi", () => ({
  ...jest.requireActual("@/lib/listingsApi"),
  loadBoard: jest.fn(async () => ({ status: "ok", value: { listings: [], total: 0, nextCursor: null } })),
}));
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
  scopedArtworkUrl: jest.fn(async () => "https://storage.example/current.png"),
  listNotifications: jest.fn(async () => []),
}));

const product = { type: "documents", code: "documents", name: "Documents", unit: "page" };

/** An Ask price offer: 12 pages, 8 black-and-white and 4 colour, a minute to answer. */
const askJob = (overrides: { discussion?: string; accept?: string; note?: string; deadlineMs?: number } = {}) =>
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
      windowSeconds: 60, status: overrides.accept ?? "pending",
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

  it("keeps the clock out of the scroll and both actions above the keyboard, with room for the focused price", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm()));
    const view = await render(
      <SafeAreaInsetsContext.Provider value={{ top: 24, right: 0, bottom: 32, left: 0 }}>
        <ExpressOfferScreen />
      </SafeAreaInsetsContext.Provider>,
    );
    await screen.findByTestId("ask-price-group-documents");
    const form = within(screen.getByTestId("form-scroll"));
    expect(screen.getByTestId("ask-price-clock")).toBeTruthy();
    expect(form.queryByTestId("ask-price-clock")).toBeNull();
    await fireEvent.changeText(form.getByLabelText("Documents, Black & white, per page"), "3");
    await fireEvent.changeText(form.getByLabelText("Documents, Colour, per page"), "10");

    const footer = screen.getByTestId("sticky-footer");
    expect(within(footer).getByText("Not now")).toBeTruthy();
    expect(within(footer).getByText("Send prices · ₱64")).toBeTruthy();
    expect(footer.props.offset).toEqual({ closed: 0, opened: 32 });
    await fireEvent(footer, "layout", { nativeEvent: { layout: { height: 112 } } });
    expect(screen.getByTestId("form-scroll").props.bottomOffset).toBe(112 - 32 + spacing.md);
    await view.unmount();
  });

  describe("Send with the keyboard open", () => {
    beforeEach(() => {
      jest.mocked(useKeyboardState).mockReturnValue(true);
      jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
      (api.getOrder as jest.Mock).mockResolvedValue(askJob());
      (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 12500, colourMinor: null })));
    });

    afterEach(() => {
      jest.mocked(useKeyboardState).mockReturnValue(false);
      jest.restoreAllMocks();
    });

    async function typeColour(value: string) {
      const field = await screen.findByLabelText("Documents, Colour, per page");
      await fireEvent(field, "focus");
      await fireEvent.changeText(field, value);
      return field;
    }

    function expectRefusal(message: string) {
      const footer = within(screen.getByTestId("sticky-footer"));
      expect(footer.getByTestId("ask-price-error")).toHaveTextContent(message);
      expect(footer.getByTestId("ask-price-send")).toBeTruthy();
      expect(footer.getByText("Not now")).toBeTruthy();
      expect(screen.getByTestId("ask-price-clock")).toBeTruthy();
      if (Platform.OS === "ios") expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(message);
    }

    it.each([
      ["missing", "", "Enter a price."],
      ["invalid", "0", "Enter a price above ₱0."],
    ])("names the %s price and clears the alert when corrected", async (_, value, reason) => {
      const view = await render(<ExpressOfferScreen />);
      const field = await typeColour(value);
      await fireEvent.press(screen.getByTestId("ask-price-send"));
      expectRefusal(`Colour · ${reason}`);
      expect(KeyboardController.dismiss).not.toHaveBeenCalled();
      expect(api.saveAskPrices).not.toHaveBeenCalled();
      await fireEvent.changeText(field, "60");
      expect(screen.queryByTestId("ask-price-error")).toBeNull();
      await view.unmount();
    });

    it("dismisses the keyboard before scrolling to the unticked note", async () => {
      (api.getOrder as jest.Mock).mockResolvedValue(askJob({ note: "Staple top left" }));
      const view = await render(<ExpressOfferScreen />);
      await typeColour("60");
      await fireEvent.press(screen.getByTestId("ask-price-send"));
      expectRefusal("Tick that you read the notes to send your prices.");
      expect(KeyboardController.dismiss).toHaveBeenCalledTimes(1);
      expect(mockScrollToEnd).toHaveBeenCalledWith({ animated: true });
      expect(api.saveAskPrices).not.toHaveBeenCalled();
      jest.mocked(useKeyboardState).mockReturnValue(false);
      await fireEvent.press(screen.getByText("I've read the notes"));
      expect(screen.queryByTestId("ask-price-error")).toBeNull();
      await view.unmount();
    });

    it.each([
      ["server", new api.ApiError(500, { error: "unavailable" }), "GRIDGO could not take these prices. Check them and try again."],
      ["network", new TypeError("Network request failed"), "Cannot reach GRIDGO to send your prices. Check this device's connection, then try again."],
    ] as const)("announces a %s failure above the actions and clears it on edit", async (_, error, message) => {
      (api.saveAskPrices as jest.Mock).mockRejectedValue(error);
      const view = await render(<ExpressOfferScreen />);
      const field = await typeColour("60");
      await fireEvent.press(screen.getByTestId("ask-price-send"));
      await waitFor(() => expectRefusal(message));
      expect(KeyboardController.dismiss).not.toHaveBeenCalled();
      await fireEvent(screen.getByTestId("sticky-footer"), "layout", { nativeEvent: { layout: { height: 172 } } });
      expect(screen.getByTestId("form-scroll").props.bottomOffset).toBe(172 + spacing.md);
      await fireEvent.changeText(field, "61");
      expect(screen.queryByTestId("ask-price-error")).toBeNull();
      await view.unmount();
    });

    it("fits the entire five-digit preview on the Send prices button", async () => {
      const view = await render(<ExpressOfferScreen />);
      await typeColour("2850");
      const send = screen.getByTestId("ask-price-send");
      expect(send).toHaveProp("accessibilityLabel", "Send prices · ₱12,400");
      const label = within(send).getByText("Send prices · ₱12,400");
      expect(label).toHaveProp("numberOfLines", 1);
      expect(label).toHaveProp("adjustsFontSizeToFit", true);
      await view.unmount();
    });
  });

  it("withdraws the clock, fields and submit actions when the minute ends while typing", async () => {
    jest.useFakeTimers();
    try {
      (api.getOrder as jest.Mock).mockResolvedValue(askJob());
      (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm()));
      const view = await render(<ExpressOfferScreen />);
      const field = await screen.findByLabelText("Documents, Colour, per page");
      jest.mocked(useKeyboardState).mockReturnValue(true);
      await fireEvent(field, "focus");
      await fireEvent.changeText(field, "10");
      await act(async () => { jest.advanceTimersByTime(35_000); });
      expect(screen.getByTestId("ask-price-timer-hurry")).toBeTruthy();
      expect(KeyboardController.dismiss).not.toHaveBeenCalled();
      expect(within(screen.getByTestId("form-scroll")).queryByTestId("ask-price-clock")).toBeNull();
      await act(async () => { jest.advanceTimersByTime(10_000); });
      expect(KeyboardController.dismiss).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId("ask-price-clock")).toBeNull();
      expect(screen.queryByTestId("ask-price-send")).toBeNull();
      expect(screen.queryByText("Not now")).toBeNull();
      expect(screen.getByDisplayValue("10")).toBeTruthy();
      jest.mocked(useKeyboardState).mockReturnValue(false);
      await view.rerender(<ExpressOfferScreen />);
      expect(screen.getByText("Time's up")).toBeTruthy();
      expect(screen.queryByTestId("ask-price-group-documents")).toBeNull();
      expect(api.saveAskPrices).not.toHaveBeenCalled();
      expect(api.askPriceNotNow).not.toHaveBeenCalled();
      await view.unmount();
    } finally {
      jest.mocked(useKeyboardState).mockReturnValue(false);
      jest.useRealTimers();
    }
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
    // The rates are recapped, but this client will not get the quote: no earning for this job.
    expect(screen.getByTestId("ask-price-recap")).toHaveTextContent(/Colour · ₱5 per page/);
    expect(screen.queryByText(/You earn/)).toBeNull();
    expect(screen.queryByText("₱36")).toBeNull();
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
    await fireEvent.press(await screen.findByText("Not now"));
    expect(api.askPriceNotNow).toHaveBeenCalledWith("ord_ask");
    expect(await screen.findByText("Not this time")).toBeTruthy();
    await view.unmount();
  });

  it("says time is up only when GRIDGO says the minute ended", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 200, colourMinor: 500 })));
    (api.saveAskPrices as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "shop_acceptance_expired" }));
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Send prices · ₱36"));
    expect(await screen.findByText("Time's up")).toBeTruthy();
    expect(screen.queryByTestId("ask-price-send")).toBeNull();
    await view.unmount();
  });

  it("a request closed for another reason reads as closed, not as a timeout", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 200, colourMinor: 500 })));
    (api.saveAskPrices as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "express_ask_price_closed" }));
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Send prices · ₱36"));
    expect(await screen.findByText("This request is closed. The client will choose another shop.")).toBeTruthy();
    expect(screen.queryByText("Time's up")).toBeNull();
    expect(screen.queryByTestId("ask-price-send")).toBeNull();
    // Missed is missed: setting prices is still the way to the next one.
    expect(screen.getByTestId("ask-price-set-prices")).toBeTruthy();
    await view.unmount();
  });

  it("keeps what the shop typed and refuses fractions, negatives and bad text without changing them", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: null, colourMinor: 500 })));
    const view = await render(<ExpressOfferScreen />);
    const bw = await screen.findByLabelText("Documents, Black & white, per page");
    await fireEvent.changeText(bw, "5.50");
    expect(screen.getByDisplayValue("5.50")).toBeTruthy();
    expect(screen.getByText("Use whole pesos, like 5.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Send prices"));
    expect(api.saveAskPrices).not.toHaveBeenCalled();
    await fireEvent.changeText(bw, "-5");
    expect(screen.getByDisplayValue("-5")).toBeTruthy();
    expect(screen.getByText("Enter a price above ₱0.")).toBeTruthy();
    await fireEvent.changeText(bw, "5a");
    expect(screen.getByDisplayValue("5a")).toBeTruthy();
    expect(screen.getByText("Enter the price in pesos, like 5.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Send prices"));
    expect(api.saveAskPrices).not.toHaveBeenCalled();
    await fireEvent.changeText(bw, "12345678");
    expect(screen.getByDisplayValue("12345678")).toBeTruthy();
    expect(screen.getByTestId("ask-price-line-documents-bwMinor")).toHaveTextContent("₱12,345,678 × 8 pages = ₱98,765,424");
    await view.unmount();
  });

  it("₱5.00 is ₱5 and sends 500", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: null, colourMinor: 500 })));
    (api.saveAskPrices as jest.Mock).mockResolvedValue({ listingStatus: "live" });
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.changeText(await screen.findByLabelText("Documents, Black & white, per page"), "5.00");
    expect(screen.getByDisplayValue("5.00")).toBeTruthy();
    await fireEvent.press(screen.getByText("Send prices · ₱60"));
    expect(api.saveAskPrices).toHaveBeenCalledWith("ord_ask", { pricesMinor: { documents: { bwMinor: 500, colourMinor: 500 } } });
    await view.unmount();
  });

  it("two presses before GRIDGO answers send one request", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 200, colourMinor: 500 })));
    let answer: (value: unknown) => void = () => undefined;
    (api.saveAskPrices as jest.Mock).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const view = await render(<ExpressOfferScreen />);
    const send = await screen.findByTestId("ask-price-send");
    // Two taps in the same frame: both reach the handler before React re-renders.
    const click = send.props.onClick as (event: unknown) => void;
    const tap = { nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined };
    await act(async () => {
      click(tap);
      click(tap);
    });
    await fireEvent.press(screen.getByText("Not now"));
    expect(api.saveAskPrices).toHaveBeenCalledTimes(1);
    expect(api.askPriceNotNow).not.toHaveBeenCalled();
    await act(async () => answer({ listingStatus: "live" }));
    expect(await screen.findByText("Prices sent")).toBeTruthy();
    await view.unmount();
  });

  it("a save whose answer is lost asks GRIDGO before offering Send again", async () => {
    (api.getOrder as jest.Mock).mockResolvedValueOnce(askJob()).mockResolvedValue(askJob({ discussion: "price_sent", accept: "discussing" }));
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 200, colourMinor: 500 })));
    (api.saveAskPrices as jest.Mock).mockRejectedValue(new TypeError("Network request failed"));
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Send prices · ₱36"));
    expect(await screen.findByText("Prices sent")).toBeTruthy();
    expect(screen.queryByTestId("ask-price-send")).toBeNull();
    expect(api.saveAskPrices).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it("names the fix for a total under the delivery minimum and keeps the form", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 200, colourMinor: 500 })));
    (api.saveAskPrices as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "express_delivery_minimum_not_met" }));
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Send prices · ₱36"));
    expect(await screen.findByText("This total is below the delivery minimum. Raise your prices, then send again.")).toBeTruthy();
    expect(screen.getByDisplayValue("2")).toBeTruthy();
    expect(screen.getByTestId("ask-price-send")).toBeTruthy();
    (api.saveAskPrices as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "express_price_unpayable" }));
    await fireEvent.press(screen.getByText("Send prices · ₱36"));
    expect(await screen.findByText("The client can't pay a total this high. Lower your prices, then send again.")).toBeTruthy();
    await view.unmount();
  });

  it("a pasted 5,50 stays as typed, is refused, and sends nothing", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: null, colourMinor: 500 })));
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.changeText(await screen.findByLabelText("Documents, Black & white, per page"), "5,50");
    expect(screen.getByDisplayValue("5,50")).toBeTruthy();
    expect(screen.getByText("Enter the price in pesos, like 5.")).toBeTruthy();
    expect(screen.getByTestId("ask-price-earn-amount")).toHaveTextContent("₱20");
    await fireEvent.press(screen.getByText("Send prices"));
    expect(api.saveAskPrices).not.toHaveBeenCalled();
    await view.unmount();
  });

  it("keeps Time's up when the job then leaves the shop", async () => {
    (api.getOrder as jest.Mock)
      .mockResolvedValueOnce(askJob())
      .mockRejectedValue(new api.ApiError(403, { error: "forbidden" }));
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 200, colourMinor: 500 })));
    (api.saveAskPrices as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "shop_acceptance_expired" }));
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Send prices · ₱36"));
    await waitFor(() => expect(api.getOrder).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Time's up")).toBeTruthy();
    expect(screen.queryByText("No longer open")).toBeNull();
    await view.unmount();
  });

  it("after a lost answer and a failed check, offers only Check again until GRIDGO answers", async () => {
    (api.getOrder as jest.Mock)
      .mockResolvedValueOnce(askJob())
      .mockRejectedValueOnce(new TypeError("Network request failed"))
      .mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 200, colourMinor: 500 })));
    (api.saveAskPrices as jest.Mock).mockRejectedValue(new TypeError("Network request failed"));
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Send prices · ₱36"));
    expect(await screen.findByTestId("ask-price-unconfirmed")).toBeTruthy();
    expect(screen.queryByTestId("ask-price-send")).toBeNull();
    expect(screen.queryByText("Not now")).toBeNull();
    await fireEvent.press(screen.getByTestId("ask-price-check-again"));
    // GRIDGO says the request is still open: only now is Send offered again.
    expect(await screen.findByTestId("ask-price-send")).toBeTruthy();
    expect(screen.queryByTestId("ask-price-unconfirmed")).toBeNull();
    expect(api.saveAskPrices).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it("a lost Not now waits for GRIDGO too", async () => {
    (api.getOrder as jest.Mock)
      .mockResolvedValueOnce(askJob())
      .mockRejectedValue(new TypeError("Network request failed"));
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 200, colourMinor: 500 })));
    (api.askPriceNotNow as jest.Mock).mockRejectedValue(new TypeError("Network request failed"));
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Not now"));
    expect(await screen.findByTestId("ask-price-unconfirmed")).toBeTruthy();
    expect(screen.queryByText("Not now")).toBeNull();
    expect(screen.queryByTestId("ask-price-send")).toBeNull();
    await view.unmount();
  });

  it("puts the job's own pages first and says when a price is only for the listing", async () => {
    const form = askForm();
    form.priceGroups[0].fields = [
      { key: "colourMinor", label: "Colour", unit: "page" },
      { key: "bwMinor", label: "Black & white", unit: "page" },
    ];
    form.priceGroups[0].unitCounts = { bwMinor: 8, colourMinor: 0 };
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(form));
    const view = await render(<ExpressOfferScreen />);
    await screen.findByTestId("ask-price-group-documents");
    const labels = screen.getAllByText(/\(per page\)$/).map((node) => node.props.children);
    expect(labels).toEqual(["Black & white (per page)", "Colour (per page)"]);
    expect(screen.getByTestId("ask-price-line-documents-colourMinor")).toHaveTextContent("Not in this job · for your listing");
    await fireEvent.changeText(screen.getByLabelText("Documents, Colour, per page"), "7");
    expect(screen.getByTestId("ask-price-line-documents-colourMinor")).toHaveTextContent("Not in this job · for your listing");
    expect(screen.queryByText(/× 0 pages/)).toBeNull();
    // No "0" that reads as a price already entered.
    expect(screen.queryByPlaceholderText("0")).toBeNull();
    await view.unmount();
  });

  it("turns the clock to the warning style in the last 15 seconds", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob({ deadlineMs: 12_000 }));
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(
      parseAskPriceForm({ ...askForm(), acceptBy: new Date(Date.now() + 12_000).toISOString() }),
    );
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("ask-price-timer-hurry")).toBeTruthy();
    expect(screen.getByText("Hurry · set your prices within")).toBeTruthy();
    expect(screen.queryByTestId("ask-price-timer")).toBeNull();
    await view.unmount();
  });

  it("after Not now, Set prices leads to the Documents prices and To do is a plain link", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm()));
    (api.askPriceNotNow as jest.Mock).mockResolvedValue({});
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Not now"));
    expect(await screen.findByText("Not this time")).toBeTruthy();
    expect(screen.getByText("The client will choose another shop. Set your prices so clients can order from you.")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("ask-price-set-prices"));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: "/shop/add", params: { express: "documents" } }));
    expect(screen.getByTestId("ask-price-done")).toHaveTextContent("Back to To do");
    await view.unmount();
  });

  it("Set prices opens the Documents listing that already has Express settings", async () => {
    (loadBoard as jest.Mock).mockResolvedValueOnce({
      status: "ok",
      value: { listings: [{ id: "item_docs", express: false, subcategoryCode: "document_printing", pricingUnit: "per_page" }], total: 1, nextCursor: null },
    });
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm()));
    (api.askPriceNotNow as jest.Mock).mockResolvedValue({});
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Not now"));
    await fireEvent.press(await screen.findByTestId("ask-price-set-prices"));
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith({ pathname: "/shop/[id]", params: { id: "item_docs", full: "1", focus: "express" } }),
    );
    await view.unmount();
  });

  it("a missed Plans request never sends the owner to set up Documents", async () => {
    const plans = { type: "plans", code: "plans", name: "Plans", unit: "sheet" };
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(
      parseAskPriceForm({
        ...askForm(),
        product: plans,
        priceGroups: [
          {
            key: "whiteprint:20x30:bw", product: plans, paper: "20x30", planType: "whiteprint", ink: "bw",
            fields: [{ key: "sheetMinor", label: "Whiteprint", unit: "sheet" }],
            unitCounts: { sheetMinor: 3 }, valuesMinor: { sheetMinor: null },
          },
        ],
      }),
    );
    (api.askPriceNotNow as jest.Mock).mockResolvedValue({});
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Not now"));
    expect(await screen.findByText("Not this time")).toBeTruthy();
    expect(screen.queryByTestId("ask-price-set-prices")).toBeNull();
    await fireEvent.press(screen.getByTestId("ask-price-done"));
    expect(router.replace).not.toHaveBeenCalledWith({ pathname: "/shop/add", params: { express: "documents" } });
    await view.unmount();
  });

  it("Prices sent recaps the rates and what the shop earns", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 300, colourMinor: 1000 })));
    (api.saveAskPrices as jest.Mock).mockResolvedValue({ listingStatus: "live" });
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Send prices · ₱64"));
    const recap = await screen.findByTestId("ask-price-recap");
    expect(recap).toHaveTextContent(/Black & white · ₱3 per page/);
    expect(recap).toHaveTextContent(/Colour · ₱10 per page/);
    expect(recap).toHaveTextContent(/You earn if the client agrees₱64/);
    expect(screen.queryByTestId("ask-price-set-prices")).toBeNull();
    await view.unmount();
  });

  it("lets the Prices sent earnings label wrap beside large amounts at large text sizes", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 6000, colourMinor: 19200 })));
    (api.saveAskPrices as jest.Mock).mockResolvedValue({ listingStatus: "live" });
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByText("Send prices · ₱1,248"));
    const recap = await screen.findByTestId("ask-price-recap");
    const label = within(recap).getByText("You earn if the client agrees");
    const amount = within(recap).getByText("₱1,248");
    const row = label.parent;
    expect(String(label.props.className ?? "")).toContain("min-w-0");
    expect(String(label.props.className ?? "")).toContain("flex-1");
    expect(String(amount.props.className ?? "")).toContain("shrink-0");
    expect(String(row?.props.className ?? "")).toContain("gap-3");
    await view.unmount();
  });

  it("a resent Ask price request shows the changed file beside the prices, from the live read only", async () => {
    const resent = askJob() as api.Order & { expressOrder: Record<string, unknown> };
    resent.expressOrder.fileReplacementResend = true;
    resent.expressOrder.artworkReads = [
      {
        fileId: "f1",
        previewPath: "/orders/ord_ask/express/artwork/f1/preview",
        downloadPath: "/orders/ord_ask/express/artwork/f1/download",
      },
    ];
    setLiveOwner(null);
    setLiveOwner("supplier");
    (api.getOrder as jest.Mock).mockResolvedValue(resent);
    (api.getAskPriceForm as jest.Mock).mockResolvedValue(parseAskPriceForm(askForm({ bwMinor: 200, colourMinor: 500 })));
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByText("File changed · set your prices")).toBeTruthy();
    expect(screen.getByTestId("resent-offer-line")).toHaveTextContent("The client changed the file before paying. Set your prices for this file.");
    expect(await screen.findByLabelText("Print file, page 1")).toBeTruthy();
    expect(api.scopedArtworkUrl).toHaveBeenCalledWith(
      expect.objectContaining({ fileId: "f1", previewPath: "/orders/ord_ask/express/artwork/f1/preview" }),
      "preview",
    );
    // Pricing stays on the same screen as the preview.
    expect(screen.getByTestId("ask-price-send")).toBeTruthy();
    expect(screen.getByLabelText("Documents, Black & white, per page")).toBeTruthy();
    // GRIDGO withdraws the job: the preview goes with the authorized read.
    (api.getOrder as jest.Mock).mockRejectedValue(new api.ApiError(403, { error: "forbidden" }));
    await act(async () => {
      invalidate("orders");
    });
    await waitFor(() => expect(screen.queryByLabelText("Print file, page 1")).toBeNull());
    expect(screen.queryByTestId("resent-offer-line")).toBeNull();
    expect(screen.getByText("No longer open")).toBeTruthy();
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

describe("Ask price outside the form", () => {
  it("the accept step (job details, a lock-screen Accept) hands an Ask price job to the timed form", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(askJob());
    const view = await render(<AcceptJobScreen />);
    await waitFor(() => expect(mockRedirect).toHaveBeenCalledWith({ pathname: "/express-offer", params: { orderId: "ord_ask" } }));
    expect(api.acceptExpress).not.toHaveBeenCalled();
    await view.unmount();
  });

  it("the chat card after a live save shows the shop's printing price with nothing struck through", async () => {
    const offer = parsePriceOffer({
      id: "pof_1", source: "ask_price", oldPrice: null, reason: null, note: null, sentAt: "2026-12-05T10:00:00Z",
      newPrice: { printingMinor: 6000, perUnitMinor: 1500, gridgoFeeMinor: 1200 },
    });
    const view = await render(
      <PriceOfferCard offer={offer!} product={{ unit: "page", unitCount: 4 }} shopName="Sample Print Hub" status="price_sent" />,
    );
    expect(screen.getByText("PRICE FROM SAMPLE PRINT HUB")).toBeTruthy();
    expect(screen.getByTestId("price-offer-new")).toHaveTextContent("₱60.00");
    expect(screen.queryByLabelText(/^was /)).toBeNull();
    expect(screen.queryByText(/per page$/)).toBeNull();
    expect(screen.getByTestId("price-offer-status")).toHaveTextContent("Sent. Waiting for the client to agree.");
    await view.unmount();
  });
});
