import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import SendPriceSheet from "@/app/express-price";
import * as api from "@/lib/api";
import { resetServerClock } from "@/lib/serverClock";
import { usePriceLock } from "@/store/priceLock";
import { useSession } from "@/store/session";
import { askConfirm } from "@/store/sheets";

/**
 * Lowering the price from the existing price form (report 7E79F1DC,
 * gridgo-api docs/EXPRESS_API.md "Lowering the price"): only with GRIDGO's
 * switch on, applied at once, repeatable until the client starts paying.
 */

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => ({ orderId: "ord_x" }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(effect, []);
  },
}));
jest.mock("react-native-keyboard-controller", () => {
  const { View } = require("react-native");
  return { KeyboardAvoidingView: (props: Record<string, unknown>) => <View {...props} /> };
});
jest.mock("@/store/sheets", () => ({ ...jest.requireActual("@/store/sheets"), askConfirm: jest.fn() }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getOrder: jest.fn(),
  sendPriceOffer: jest.fn(),
  getSettings: jest.fn(),
}));

const later = (ms: number) => new Date(Date.now() + ms).toISOString();
const product = { type: "documents", code: "documents", unit: "page", unitCount: 12, requiresManualSelection: false };

/** 12 pages at ₱3 a page, accepted, in the unpaid Pay window. */
const unpaid = (express: Record<string, unknown> = {}, overrides: Record<string, unknown> = {}) =>
  ({
    id: "ord_x", title: "Express print", state: "awaiting_initial_payment", timeline: [],
    clientId: "c", supplierId: "shop", riderId: null, productId: "p", quantity: 1, size: "", material: "",
    deadline: null, address: "", zone: "", totalMinor: 4350, deliveryFeeMinor: 0, paymentMethod: null,
    paymentStatus: "unpaid", promisedDate: null, artworkName: null,
    createdAt: "2026-12-03T00:00:00Z", updatedAt: "2026-12-03T00:00:00Z",
    supplierPriceMinor: 3600, orderType: "express", fulfillmentMode: "pickup",
    shopAcceptance: { status: "accepted", deadlineAt: later(-60_000), windowSeconds: 60 },
    payments: { initial: { amountMinor: 4350, method: null, status: "not_submitted", submittedAt: null, confirmedAt: null, confirmationSource: null } },
    productionItems: [],
    expressOrder: {
      status: "accepted", acceptFlow: 2, request: { attempt: 1 }, product, payBy: later(4 * 60_000),
      printSettings: [{ fileId: "f1", pages: { total: 12, range: null, printed: 12 }, copies: 1, colour: "colour", paper: "a4", sides: "one", layout: "fit_to_paper", note: "" }],
      ...express,
    },
    ...overrides,
  }) as unknown as api.Order;

/** Inside the five minutes, before the one card. */
const discussing = (status = "discussing") =>
  unpaid(
    {
      status: "sending",
      payBy: null,
      priceDiscussion: {
        status, startedAt: later(-60_000), deadlineAt: later(4 * 60_000), listedPrintingMinor: 3600, product,
        offer: status === "price_sent"
          ? { id: "card", sentAt: later(-1000), reason: "other", note: null, oldPrice: { printingMinor: 3600, perUnitMinor: 300, gridgoFeeMinor: 750 }, newPrice: { printingMinor: 5400, perUnitMinor: 450, gridgoFeeMinor: 1100 } }
          : null,
        resolvedAt: null, choiceDeadlineAt: null, destination: null,
      },
    },
    { state: "supplier_assigned", shopAcceptance: { status: "discussing", deadlineAt: null, windowSeconds: 60 } },
  );

const owner = { id: "u1", email: "o@example.test", name: "Dana", role: "supplier", supplierName: "Sample Print Hub" } as api.User;
const switchOn = () => (api.getSettings as jest.Mock).mockResolvedValue({ expressPriceLoweringEnabled: true });

beforeEach(() => {
  jest.clearAllMocks();
  useSession.setState({ user: owner });
  usePriceLock.setState({ locked: {} });
  resetServerClock();
  switchOn();
  (askConfirm as jest.Mock).mockResolvedValue(true);
});

const priceField = () => screen.findByLabelText("New printing price (you get)");

describe("in the unpaid Pay window, with the switch on", () => {
  it.each([undefined, "fixed"])("sends a lower price without a reason (mode %s)", async (priceMode) => {
    (api.getOrder as jest.Mock).mockResolvedValue(unpaid({ priceMode }));
    (api.sendPriceOffer as jest.Mock).mockResolvedValue(undefined);
    const view = await render(<SendPriceSheet />);
    await waitFor(() => expect(screen.getByText("Your price now: ₱36.00 · ₱3.00 per page · 12 pages")).toBeTruthy());
    await fireEvent.changeText(await priceField(), "24");
    expect(screen.getByTestId("express-price-change")).toHaveTextContent("₱2.00 per page · −₱12.00 from your current price");
    expect(screen.getByText(/A lower price applies at once/)).toBeTruthy();
    await fireEvent.press(screen.getByText("Lower the price · ₱24.00"));
    await waitFor(() => expect(api.sendPriceOffer).toHaveBeenCalledWith("ord_x", { printingMinor: 2400 }));
    expect(askConfirm).toHaveBeenCalledWith({
      question: "Lower your price from ₱36.00 to ₱24.00?",
      consequence: "The client pays the new total. It applies at once, and you can't raise the price again.",
      confirmLabel: "Lower to ₱24.00",
      cancelLabel: "Keep my price",
    });
    expect(router.back).toHaveBeenCalled();
    await view.unmount();
  });

  it("refuses a price at or above the one in force", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(unpaid());
    const view = await render(<SendPriceSheet />);
    await waitFor(() => expect(screen.getByText("Your price now: ₱36.00 · ₱3.00 per page · 12 pages")).toBeTruthy());
    await fireEvent.changeText(await priceField(), "36");
    expect(screen.getByTestId("express-price-error")).toHaveTextContent("Make it lower than your current price of ₱36.00.");
    await fireEvent.press(screen.getByTestId("express-price-send"));
    expect(api.sendPriceOffer).not.toHaveBeenCalled();
    await view.unmount();
  });

  it("lowers again from the latest lower price", async () => {
    const changes = [{ id: "m1", at: later(-5000), direction: "lowered", oldPrintingMinor: 3600, newPrintingMinor: 3000 }];
    (api.getOrder as jest.Mock).mockResolvedValue(unpaid({ priceChanges: changes }, { supplierPriceMinor: 3000 }));
    (api.sendPriceOffer as jest.Mock).mockResolvedValue(undefined);
    const view = await render(<SendPriceSheet />);
    await waitFor(() => expect(screen.getByText("Your price now: ₱30.00 · ₱2.50 per page · 12 pages")).toBeTruthy());
    await fireEvent.changeText(await priceField(), "30");
    expect(screen.getByTestId("express-price-error")).toHaveTextContent("Make it lower than your current price of ₱30.00.");
    await fireEvent.changeText(await priceField(), "27.50");
    await fireEvent.press(screen.getByText("Lower the price · ₱27.50"));
    await waitFor(() => expect(api.sendPriceOffer).toHaveBeenCalledWith("ord_x", { printingMinor: 2750 }));
    await view.unmount();
  });

  it("a voucher refusal at one price leaves the form open for another", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(unpaid());
    const words = "This order uses a voucher, so its price cannot be lowered.";
    (api.sendPriceOffer as jest.Mock).mockRejectedValueOnce(new api.ApiError(409, { error: "express_price_lower_voucher", message: words }));
    (api.sendPriceOffer as jest.Mock).mockResolvedValueOnce(undefined);
    const view = await render(<SendPriceSheet />);
    await waitFor(() => expect(screen.getByText("Your price now: ₱36.00 · ₱3.00 per page · 12 pages")).toBeTruthy());
    await fireEvent.changeText(await priceField(), "10");
    await fireEvent.press(screen.getByText("Lower the price · ₱10.00"));
    expect(await screen.findByText(words)).toBeTruthy();
    expect(usePriceLock.getState().locked.ord_x).toBeUndefined();
    await fireEvent.changeText(await priceField(), "30");
    await fireEvent.press(screen.getByText("Lower the price · ₱30.00"));
    await waitFor(() => expect(api.sendPriceOffer).toHaveBeenLastCalledWith("ord_x", { printingMinor: 3000 }));
    await view.unmount();
  });

  it.each([
    ["express_price_payment_started", undefined, "The client has started paying. The price is locked now."],
    ["shop_owner_required", undefined, "Only the shop Owner can change the price."],
  ])("says %s in plain words and offers no change on the job again", async (code, message, words) => {
    (api.getOrder as jest.Mock).mockResolvedValue(unpaid());
    const status = code === "shop_owner_required" ? 403 : 409;
    (api.sendPriceOffer as jest.Mock).mockRejectedValue(new api.ApiError(status, { error: code, ...(message ? { message } : {}) }));
    const view = await render(<SendPriceSheet />);
    await waitFor(() => expect(screen.getByText("Your price now: ₱36.00 · ₱3.00 per page · 12 pages")).toBeTruthy());
    await fireEvent.changeText(await priceField(), "24");
    await fireEvent.press(screen.getByText("Lower the price · ₱24.00"));
    expect(await screen.findByTestId("express-price-closed")).toHaveTextContent(words);
    expect(screen.queryByTestId("express-price-send")).toBeNull();
    expect(usePriceLock.getState().locked.ord_x).toBe(words);
    await view.unmount();
  });

  it("offers no change once the client has sent a receipt", async () => {
    const receipt = { initial: { amountMinor: 4350, method: "qr_ph", status: "pending_confirmation", submittedAt: later(-1000), confirmedAt: null, confirmationSource: null } };
    (api.getOrder as jest.Mock).mockResolvedValue(unpaid({}, { payments: receipt }));
    const view = await render(<SendPriceSheet />);
    expect(await screen.findByTestId("express-price-closed")).toHaveTextContent("The price can't change now.");
    expect(screen.queryByTestId("express-price-send")).toBeNull();
    await view.unmount();
  });
});

describe("inside the five minutes, with the switch on", () => {
  it("before the card: a lower price goes out at once and needs no reason", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(discussing());
    (api.sendPriceOffer as jest.Mock).mockResolvedValue(undefined);
    const view = await render(<SendPriceSheet />);
    expect(await screen.findByText("Send agreed price")).toBeTruthy();
    await waitFor(() => expect(api.getSettings).toHaveBeenCalled());
    await fireEvent.changeText(await priceField(), "24");
    await waitFor(() => expect(screen.getByText("Lower the price · ₱24.00")).toBeTruthy());
    expect(screen.getByTestId("express-price-change")).toHaveTextContent("₱2.00 per page · −₱12.00 from your listed price");
    await fireEvent.press(screen.getByText("Lower the price · ₱24.00"));
    await waitFor(() => expect(api.sendPriceOffer).toHaveBeenCalledWith("ord_x", { printingMinor: 2400 }));
    await view.unmount();
  });

  it("a typo below the listed price is asked about first, says it accepts the job, and nothing is sent until confirmed", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(discussing());
    (askConfirm as jest.Mock).mockResolvedValueOnce(false);
    const view = await render(<SendPriceSheet />);
    await waitFor(() => expect(api.getSettings).toHaveBeenCalled());
    await fireEvent.changeText(await priceField(), "5.4");
    await waitFor(() => expect(screen.getByText("Lower the price · ₱5.40")).toBeTruthy());
    await fireEvent.press(screen.getByText("Lower the price · ₱5.40"));
    await waitFor(() => expect(askConfirm).toHaveBeenCalledWith({
      question: "Lower your price from ₱36.00 to ₱5.40?",
      consequence: "This also accepts the job at ₱5.40. It applies at once, and you can't raise the price again.",
      confirmLabel: "Lower to ₱5.40",
      cancelLabel: "Keep my price",
    }));
    expect(api.sendPriceOffer).not.toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
    // Still on the form, and the price can be fixed.
    await fireEvent.changeText(await priceField(), "54");
    expect(screen.getByText("Send to client · ₱54.00")).toBeTruthy();
    await view.unmount();
  });

  it("a higher price is still the card, exactly as before: reason required", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(discussing());
    (api.sendPriceOffer as jest.Mock).mockResolvedValue(undefined);
    const view = await render(<SendPriceSheet />);
    await waitFor(() => expect(api.getSettings).toHaveBeenCalled());
    await fireEvent.changeText(await priceField(), "54");
    expect(screen.getByTestId("express-price-change")).toHaveTextContent("₱4.50 per page · +₱18.00 from your listed price");
    await fireEvent.press(screen.getByText("Send to client · ₱54.00"));
    expect(api.sendPriceOffer).not.toHaveBeenCalled();
    expect(screen.getByText("Pick why the price is higher.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Special paper"));
    await fireEvent.press(screen.getByText("Send to client · ₱54.00"));
    await waitFor(() => expect(api.sendPriceOffer).toHaveBeenCalledWith("ord_x", { printingMinor: 5400, reason: "special_paper" }));
    await view.unmount();
  });

  it("after the one card: a lower price only", async () => {
    (api.getOrder as jest.Mock).mockResolvedValue(discussing("price_sent"));
    const view = await render(<SendPriceSheet />);
    await waitFor(() => expect(screen.getByText("Your price now: ₱36.00 · ₱3.00 per page · 12 pages")).toBeTruthy());
    await fireEvent.changeText(await priceField(), "54");
    expect(screen.getByTestId("express-price-error")).toHaveTextContent("Make it lower than your current price of ₱36.00.");
    await view.unmount();
  });
});

describe("with the switch off, or an older GRIDGO", () => {
  it.each([[{ expressPriceLoweringEnabled: false }], [{}]])("the form only goes up, and the Pay window offers nothing (%j)", async (settings) => {
    (api.getSettings as jest.Mock).mockResolvedValue(settings);
    (api.getOrder as jest.Mock).mockResolvedValue(discussing());
    const view = await render(<SendPriceSheet />);
    await waitFor(() => expect(api.getSettings).toHaveBeenCalled());
    await fireEvent.changeText(await priceField(), "24");
    expect(screen.getByTestId("express-price-error")).toHaveTextContent("Make it higher than your listed price of ₱36.00.");
    await view.unmount();

    (api.getOrder as jest.Mock).mockResolvedValue(unpaid({ priceMode: "fixed" }));
    const pay = await render(<SendPriceSheet />);
    expect(await screen.findByTestId("express-price-closed")).toBeTruthy();
    expect(screen.queryByTestId("express-price-send")).toBeNull();
    expect(screen.getByText("Listed price")).toBeTruthy();
    await pay.unmount();
  });

  it("Staff never read the switch and are never offered a lower price", async () => {
    useSession.setState({ user: { ...owner, name: "Jo", shopRole: "staff", shopStatus: "active", shopId: "shop" } as api.User });
    (api.getOrder as jest.Mock).mockResolvedValue(unpaid());
    const view = await render(<SendPriceSheet />);
    expect(await screen.findByTestId("express-price-closed")).toBeTruthy();
    expect(api.getSettings).not.toHaveBeenCalled();
    await view.unmount();
  });
});
