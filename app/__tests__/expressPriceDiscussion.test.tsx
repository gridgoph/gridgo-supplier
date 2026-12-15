import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import ExpressOfferScreen from "@/app/express-offer";
import SendPriceSheet from "@/app/express-price";
import * as api from "@/lib/api";
import { resetServerClock } from "@/lib/serverClock";
import { useSession } from "@/store/session";
import { useToasts } from "@/store/toasts";

/**
 * Discuss price on a new Express order (report 14BC3220, gridgo-api
 * docs/EXPRESS_API.md "Price discussion"): the button and tip, the paused
 * clock while discussing, the agreed-price sheet, and both results.
 */

/** Coming back to a screen: every focus effect runs again, as it does when the chat is closed. */
const mockFocus = { listeners: new Set<() => void>() };
async function refocus() {
  await act(async () => {
    mockFocus.listeners.forEach((listener) => listener());
  });
}

jest.mock("expo-router", () => {
  const React = jest.requireActual("react");
  return {
    router: { back: jest.fn(), navigate: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
    useLocalSearchParams: () => ({ orderId: "ord_x", id: "ord_x" }),
    useFocusEffect: (callback: () => void | (() => void)) => {
      const [focus, setFocus] = React.useState(0);
      React.useEffect(() => {
        const again = () => setFocus((n: number) => n + 1);
        mockFocus.listeners.add(again);
        return () => {
          mockFocus.listeners.delete(again);
        };
      }, []);
      // eslint-disable-next-line react-hooks/exhaustive-deps
      React.useEffect(callback, [callback, focus]);
    },
  };
});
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
  getSettings: jest.fn(),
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
const offer = (overrides: { status?: string; state?: string; priceMode?: string; discussion?: Record<string, unknown> | null; note?: string } = {}) => {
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
      priceMode: overrides.priceMode,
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
  // An older GRIDGO with no lowering switch: every test here is the card exactly as before.
  (api.getSettings as jest.Mock).mockResolvedValue({});
  useSession.setState({ user: owner });
  useToasts.getState().clear();
  resetServerClock();
});

describe("New Express order", () => {
  it("keeps the countdown, ordinary chat and listed acceptance on fixed offers", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(offer({ priceMode: "fixed" }));
    await render(<ExpressOfferScreen />);
    expect(await screen.findByText("Your listed price")).toBeTruthy();
    expect(screen.getByTestId("express-alert-clock")).toHaveTextContent(/0:4\d/);
    expect(screen.getByTestId("express-alert-decline")).toBeTruthy();
    expect(screen.queryByTestId("express-alert-discuss")).toBeNull();
    expect(screen.queryByTestId("express-alert-discuss-tip")).toBeNull();
    expect(screen.queryByTestId("express-alert-extras")).toBeNull();
    await fireEvent.press(screen.getByTestId("express-alert-chat"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/job/[id]/client-messages", params: { id: "ord_x" } });
    expect(screen.getByText("Accept · ₱36")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("express-alert-accept"));
    expect(api.acceptExpress).toHaveBeenCalledWith("ord_x", false);
    expect(api.startPriceDiscussion).not.toHaveBeenCalled();
  });

  it("keeps discussion and extras when GRIDGO marks a job at or above its limit", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(offer({ priceMode: "discussion" }));
    await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("express-alert-discuss")).toBeTruthy();
    expect(screen.getByTestId("express-alert-add-extra")).toBeTruthy();
  });

  it("offers Discuss price beside Decline, above Accept, with the tip and the price per page", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(offer());
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("express-alert-discuss")).toBeTruthy();
    expect(screen.getByTestId("express-alert-discuss")).toHaveTextContent("Discuss price");
    expect(screen.getByTestId("express-alert-decline")).toBeTruthy();
    expect(screen.getByText("Accept · ₱36.00")).toBeTruthy();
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

  it("on GRIDGO's clock: a phone running fast still offers Discuss price inside the server's minute", async () => {
    // The phone thinks the minute ended 10 seconds ago; GRIDGO's clock is a minute behind it.
    const late = offer();
    (late.shopAcceptance as { deadlineAt: string }).deadlineAt = new Date(Date.now() - 10_000).toISOString();
    resetServerClock(-60_000);
    (api.getOrder as jest.Mock).mockResolvedValue(late);
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("express-alert-discuss")).toBeTruthy();
    expect(screen.getByTestId("express-alert-clock").props.children).toMatch(/^0:(49|50)$/);
    await view.unmount();
  });

  it("back from the chat: reads the job again and holds every action until GRIDGO answers", async () => {
    let answer: (order: api.Order) => void = () => undefined;
    (api.getOrder as jest.Mock)
      .mockResolvedValueOnce(offer({ status: "discussing", discussion: listedDiscussion({ status: "price_sent" }) }))
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("express-alert-discussing")).toBeTruthy();
    expect(screen.getByTestId("express-alert-decline")).toBeTruthy();

    // The client agreed while the shop was in the chat.
    await refocus();
    expect(api.getOrder).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("express-alert-confirming")).toBeTruthy();
    expect(screen.queryByTestId("express-alert-decline")).toBeNull();
    expect(screen.queryByTestId("express-alert-discussing")).toBeNull();

    await act(async () =>
      answer(offer({ state: "awaiting_initial_payment", status: "accepted", discussion: listedDiscussion({ status: "agreed" }) })),
    );
    expect(await screen.findByText("Client agreed.")).toBeTruthy();
    expect(screen.queryByTestId("express-alert-confirming")).toBeNull();
    expect(screen.queryByTestId("express-alert-decline")).toBeNull();
    await view.unmount();
  });

  it("back from the chat with no connection: keeps every action held, offers to try again, then says what happened", async () => {
    (api.getOrder as jest.Mock)
      .mockResolvedValueOnce(offer({ status: "discussing", discussion: listedDiscussion({ status: "price_sent" }) }))
      .mockRejectedValueOnce(new TypeError("Network request failed"))
      .mockResolvedValue(offer({ state: "awaiting_initial_payment", status: "accepted", discussion: listedDiscussion({ status: "agreed" }) }));
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("express-alert-discussing")).toBeTruthy();

    // The client agreed in the chat; the read on the way back does not get through.
    await refocus();
    expect(await screen.findByTestId("express-alert-check-failed")).toBeTruthy();
    expect(screen.queryByTestId("express-alert-decline")).toBeNull();
    expect(screen.queryByTestId("express-alert-discussing")).toBeNull();
    expect(screen.queryByTestId("express-alert-discussion-clock")).toBeNull();
    expect(screen.queryByTestId("express-alert-discuss")).toBeNull();

    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Client agreed.")).toBeTruthy();
    expect(screen.queryByTestId("express-alert-check-failed")).toBeNull();
    expect(screen.queryByTestId("express-alert-decline")).toBeNull();
    await view.unmount();
  });

  it("back from the chat after no deal: never the stale offer, and no next shop until GRIDGO names one", async () => {
    (api.getOrder as jest.Mock)
      .mockResolvedValueOnce(offer({ status: "discussing", discussion: listedDiscussion({ status: "price_sent" }) }))
      .mockRejectedValue(new api.ApiError(403, { error: "forbidden" }));
    (api.getPriceDiscussion as jest.Mock).mockResolvedValue(listedDiscussion({ status: "disagreed", destination: null }));
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByTestId("express-alert-discussing")).toBeTruthy();
    await refocus();
    expect(await screen.findByText("No deal.")).toBeTruthy();
    expect(screen.queryByText("It went to another shop.")).toBeNull();
    expect(screen.queryByTestId("express-alert-discussing")).toBeNull();
    expect(screen.queryByTestId("express-alert-decline")).toBeNull();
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
  it("says the result even though the job is already another shop's — and no next shop when the client took the map", async () => {
    (api.getOrder as jest.Mock).mockRejectedValue(new api.ApiError(403, { error: "forbidden" }));
    (api.getPriceDiscussion as jest.Mock).mockResolvedValue({
      ...listedDiscussion({ status: "timed_out" }),
      product: { unit: "page", unitCount: 12 },
      destination: "map",
    });
    const view = await render(<ExpressOfferScreen />);
    expect(await screen.findByText("No deal.")).toBeTruthy();
    expect(screen.queryByText("It went to another shop.")).toBeNull();
    expect(screen.queryByText(/not allowed|not open to your shop/)).toBeNull();
    expect(screen.getByText("Back to To do")).toBeTruthy();
    await view.unmount();
  });
});

describe("Decline", () => {
  it("says the next shop only when GRIDGO's answer shows the job with another shop", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(offer({ status: "discussing", discussion: listedDiscussion() }));
    (api.declineExpress as jest.Mock).mockResolvedValue({ expressOrder: { currentSupplierId: null, repickRequired: true } });
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByTestId("express-alert-decline"));
    expect(useToasts.getState().toasts[0]).toMatchObject({ title: "Declined", body: "" });
    await view.unmount();
  });

  it("and says it when GRIDGO moved it on", async () => {
    const moving = offer();
    (moving.expressOrder as { currentSupplierId?: string }).currentSupplierId = "shop";
    (api.getOrder as jest.Mock).mockResolvedValue(moving);
    (api.declineExpress as jest.Mock).mockResolvedValue({ expressOrder: { currentSupplierId: "shop_2", repickRequired: false } });
    const view = await render(<ExpressOfferScreen />);
    await fireEvent.press(await screen.findByTestId("express-alert-decline"));
    expect(useToasts.getState().toasts[0]).toMatchObject({ title: "Declined", body: "It went to the next shop." });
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

  it("shows the client's notes, then asks for the tick that they were read", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(offer({ status: "discussing", discussion: listedDiscussion(), note: "Staple it" }));
    (api.sendPriceOffer as jest.Mock).mockResolvedValue(undefined);
    const view = await render(<SendPriceSheet />);
    expect(await screen.findByText(/Staple it/)).toBeTruthy();
    await fireEvent.changeText(await screen.findByLabelText("New printing price (you get)"), "54");
    await fireEvent.press(screen.getByText("Special paper"));
    await fireEvent.press(screen.getByTestId("express-price-send"));
    expect(api.sendPriceOffer).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("I've read the client's notes"));
    await fireEvent.press(screen.getByTestId("express-price-send"));
    expect(api.sendPriceOffer).toHaveBeenCalledWith("ord_x", { printingMinor: 5400, reason: "special_paper", specialInstructionsRead: true });
    await view.unmount();
  });

  it("takes Send away at the deadline with nobody touching it, and reads the job again", async () => {
    const soon = offer({ status: "discussing", discussion: listedDiscussion({ deadlineAt: new Date(Date.now() + 1200).toISOString() }) });
    (api.getOrder as jest.Mock).mockResolvedValue(soon);
    const view = await render(<SendPriceSheet />);
    expect(await screen.findByTestId("express-price-send")).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("express-price-send")).toBeNull(), { timeout: 3000 });
    expect(screen.getByText("Time is up. The five minutes are over.")).toBeTruthy();
    await waitFor(() => expect((api.getOrder as jest.Mock).mock.calls.length).toBeGreaterThan(1));
    await view.unmount();
  });

  it("in a browser, where GRIDGO's time cannot be read, a fast phone clock closes nothing: GRIDGO refuses a late card", async () => {
    resetServerClock(0, false);
    // On this phone's clock the five minutes ended a minute ago; GRIDGO still says discussing.
    (api.getOrder as jest.Mock).mockResolvedValue(
      offer({ status: "discussing", discussion: listedDiscussion({ deadlineAt: new Date(Date.now() - 60_000).toISOString() }) }),
    );
    (api.sendPriceOffer as jest.Mock).mockRejectedValueOnce(new api.ApiError(409, { error: "express_price_discussion_expired" }));
    const view = await render(<SendPriceSheet />);
    expect(await screen.findByTestId("express-price-send")).toBeTruthy();
    expect(screen.queryByText(/Time is up/)).toBeNull();
    expect(screen.getByTestId("express-price-clock-time")).toHaveTextContent("Checking…");
    await fireEvent.changeText(screen.getByLabelText("New printing price (you get)"), "54");
    await fireEvent.press(screen.getByText("Other"));
    const reads = (api.getOrder as jest.Mock).mock.calls.length;
    await fireEvent.press(screen.getByTestId("express-price-send"));
    expect(await screen.findByText("Time is up. The 5 minutes are over, so the price can't change now.")).toBeTruthy();
    await waitFor(() => expect((api.getOrder as jest.Mock).mock.calls.length).toBeGreaterThan(reads));
    await view.unmount();
  });

  it("on a phone, where GRIDGO's time is known, the same deadline closes the sheet", async () => {
    resetServerClock(0, true);
    (api.getOrder as jest.Mock).mockResolvedValue(
      offer({ status: "discussing", discussion: listedDiscussion({ deadlineAt: new Date(Date.now() - 60_000).toISOString() }) }),
    );
    const view = await render(<SendPriceSheet />);
    expect(await screen.findByText("Time is up. The five minutes are over.")).toBeTruthy();
    expect(screen.queryByTestId("express-price-send")).toBeNull();
    await view.unmount();
  });

  it("keeps 'Discussing price' and the countdown in the native sheet itself", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(discussing());
    const view = await render(<SendPriceSheet />);
    expect(await screen.findByTestId("sheet-peek-inside")).toBeTruthy();
    expect(screen.getByTestId("sheet-peek-inside")).toHaveTextContent(/^Discussing price\d:\d\d$/);
    expect(screen.queryByTestId("sheet-scrim")).toBeNull();
    await view.unmount();
  });

  it("offers no Send while the deadline cannot be read", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(offer({ status: "discussing", discussion: listedDiscussion({ deadlineAt: null }) }));
    const view = await render(<SendPriceSheet />);
    expect(await screen.findByTestId("express-price-closed")).toBeTruthy();
    expect(screen.queryByTestId("express-price-send")).toBeNull();
    await view.unmount();
  });

  it("names a money refusal and a discount that needs a new quote, instead of blaming the connection", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(discussing());
    (api.sendPriceOffer as jest.Mock)
      .mockRejectedValueOnce(new api.ApiError(400, { error: "invalid_money" }))
      .mockRejectedValueOnce(new api.ApiError(409, { error: "express_extra_discount_requote_required" }));
    const view = await render(<SendPriceSheet />);
    await fireEvent.changeText(await screen.findByLabelText("New printing price (you get)"), "54");
    await fireEvent.press(screen.getByText("Other"));
    await fireEvent.press(screen.getByTestId("express-price-send"));
    expect(await screen.findByText("Enter the price in pesos and centavos, like 54.00.")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("express-price-send"));
    expect(
      await screen.findByText("The client's discount would not cover this price. Ask them to send the order again, or decline."),
    ).toBeTruthy();
    expect(screen.queryByText(/connection/)).toBeNull();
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
