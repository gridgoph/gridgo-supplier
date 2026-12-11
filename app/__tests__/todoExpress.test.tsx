import { fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), navigate: jest.fn() },
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = require("react");
    useEffect(callback, [callback]);
  },
}));

jest.mock("@clerk/expo", () => ({ useUser: () => ({ user: null }) }));

jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children: React.ReactNode }) => <View>{children}</View>,
  };
});

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  listJobs: jest.fn(async () => []),
  listNotifications: jest.fn(async () => []),
  getSupplierReadiness: jest.fn(async () => ({ readyForApproval: false, missing: [] })),
  acceptExpress: jest.fn(),
  transitionOrder: jest.fn(),
  getExpressSettings: jest.fn(async () => ({ expressEnabled: true, askPrice: { noPricesYet: false, products: [] } })),
  getSettings: jest.fn(async () => ({ expressAskPriceVisible: true })),
}));

jest.mock("@/lib/listingsApi", () => ({
  ...jest.requireActual("@/lib/listingsApi"),
  loadBoard: jest.fn(async () => ({ status: "not_open_yet" })),
}));

jest.mock("@/hooks/useBoard", () => ({
  ...jest.requireActual("@/hooks/useBoard"),
  loadServiceLines: jest.fn(async () => []),
}));

import HomeScreen from "@/app/(tabs)/home";
import { useTour } from "@/store/tour";
import { router } from "expo-router";
import { acceptExpress, getExpressSettings, getSettings, getSupplierReadiness, listJobs, transitionOrder, type Order, type User } from "@/lib/api";
import { useSession } from "@/store/session";

const owner: User = { id: "u1", email: "shop@example.com", name: "Owner", role: "supplier", supplierName: "Shop", verificationStatus: "approved" };
const staff: User = { ...owner, id: "u2", shopRole: "staff" };

const print = { fileId: "f", pages: { total: 24, range: null, printed: 24 }, copies: 1, colour: "bw", paper: "a4", sides: "one", layout: "fit_to_paper", note: "" };

function express(overrides: Record<string, unknown> = {}): Order {
  const now = Date.now();
  return {
    id: "ord_3ff0128e105a",
    title: "Express documents",
    state: "supplier_assigned",
    orderType: "express",
    fulfillmentMode: "pickup",
    supplierPriceMinor: 7200,
    paymentMethod: "qr_manual",
    payments: { initial: { method: "qr_manual", status: "confirmed" } },
    expressOrder: { status: "sending", printSettings: [print], events: [] },
    shopAcceptance: { assignedAt: new Date(now - 60_000).toISOString(), deadlineAt: new Date(now + 4 * 60_000).toISOString(), workingMinutes: 5, status: "pending" },
    timeline: [],
    ...overrides,
  } as unknown as Order;
}

function signIn(user: User) {
  useSession.setState({ user, loading: false, error: null, authSource: "clerk", identity: { kind: "supplier" } });
}

beforeEach(() => jest.clearAllMocks());
afterEach(() => useSession.setState({ user: null, loading: false, error: null, authSource: "none", identity: { kind: "signed_out" } }));

it("puts the Express offer on top with pages, how the client paid and what the shop earns", async () => {
  signIn(owner);
  (listJobs as jest.Mock).mockResolvedValue([express()]);
  const view = await render(<HomeScreen />);
  expect(await screen.findByTestId("express-offer-card")).toBeTruthy();
  expect(screen.getByText("24 pages · B&W")).toBeTruthy();
  expect(screen.getByText(/Paid in app/)).toBeTruthy();
  expect(screen.getByTestId("express-card-earn")).toBeTruthy();
  expect(screen.getByText("Can't do it")).toBeTruthy();
  await view.unmount();
});

it("accepts from the card in one tap", async () => {
  signIn(owner);
  (listJobs as jest.Mock).mockResolvedValue([express()]);
  (acceptExpress as jest.Mock).mockResolvedValue(undefined);
  const view = await render(<HomeScreen />);
  await fireEvent.press(await screen.findByTestId("express-card-accept"));
  expect(acceptExpress).toHaveBeenCalledWith("ord_3ff0128e105a", false);
  await view.unmount();
});

it("keeps an accepted Express job awaiting payment on Home with Open chat and Details, never Print", async () => {
  signIn(owner);
  const awaiting = express({
    state: "awaiting_initial_payment",
    shopAcceptance: { status: "accepted" },
    payments: { initial: { method: "qr_manual", status: "not_submitted" } },
    clientShopChat: { status: "open", closesAt: null },
    expressOrder: { status: "accepted", acceptFlow: 2, printSettings: [print], events: [] },
  });
  (listJobs as jest.Mock).mockResolvedValue([awaiting]);
  const view = await render(<HomeScreen />);
  expect(await screen.findByTestId("express-awaiting-payment-card")).toBeTruthy();
  expect(screen.getByText("Waiting for payment")).toBeTruthy();
  expect(screen.getByText("Waiting for the client to pay. Do not start printing yet.")).toBeTruthy();
  expect(screen.queryByText("Print")).toBeNull();
  expect(screen.queryByTestId("express-card-ready")).toBeNull();
  await fireEvent.press(screen.getByTestId("express-card-open-chat"));
  expect(router.push).toHaveBeenCalledWith({ pathname: "/job/[id]/client-messages", params: { id: awaiting.id } });
  await fireEvent.press(screen.getByText("Details"));
  expect(router.push).toHaveBeenCalledWith({ pathname: "/job/[id]", params: { id: awaiting.id } });
  await view.unmount();
});

it("keeps the hero card and yellow primary action for real work while an Express job awaits payment", async () => {
  signIn(owner);
  const awaiting = express({
    state: "awaiting_initial_payment",
    shopAcceptance: { status: "accepted" },
    payments: { initial: { method: "qr_manual", status: "not_submitted" } },
    clientShopChat: { status: "open", closesAt: null },
    expressOrder: { status: "accepted", acceptFlow: 2, printSettings: [print], events: [] },
  });
  const regular = {
    id: "ord_regular_1",
    title: "A5 Flyers (500 pcs)",
    state: "payment_authorized",
    fulfillmentMode: "delivery",
    supplierPriceMinor: 45000,
    payments: { initial: { method: "qr_manual", status: "confirmed" } },
    readyBy: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
    timeline: [],
  } as unknown as Order;
  (listJobs as jest.Mock).mockResolvedValue([awaiting, regular]);
  const view = await render(<HomeScreen />);
  expect(await screen.findByTestId("express-awaiting-payment-card")).toBeTruthy();
  expect(screen.getByText("NEEDS YOU NEXT")).toBeTruthy();
  expect(screen.getByText("A5 Flyers (500 pcs)")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: "Start production" }));
  expect(router.push).toHaveBeenCalledWith({
    pathname: "/job/[id]/advance",
    params: { id: "ord_regular_1", action: "start_production" },
  });
  await view.unmount();
});

it("shows Checking payment while GRIDGO reviews an Express payment receipt", async () => {
  signIn(owner);
  const reviewing = express({
    state: "initial_payment_review",
    shopAcceptance: { status: "accepted" },
    payments: { initial: { method: "qr_manual", status: "pending_confirmation" } },
    clientShopChat: { status: "open", closesAt: null },
    expressOrder: { status: "accepted", acceptFlow: 2, printSettings: [print], events: [] },
  });
  (listJobs as jest.Mock).mockResolvedValue([reviewing]);
  const view = await render(<HomeScreen />);
  expect(await screen.findByTestId("express-awaiting-payment-card")).toBeTruthy();
  expect(screen.getByText("Checking payment")).toBeTruthy();
  expect(screen.getByText("GRIDGO is checking the client's payment. Do not start printing yet.")).toBeTruthy();
  expect(screen.queryByText("Print")).toBeNull();
  await view.unmount();
});

it("opens the printing step before offering to mark a paid job ready", async () => {
  signIn(owner);
  const working = express({ state: "payment_authorized", shopAcceptance: null });
  (listJobs as jest.Mock).mockResolvedValue([working]);
  (transitionOrder as jest.Mock).mockImplementation(async (_id: string, state: string) => ({ ...working, state }));
  const view = await render(<HomeScreen />);
  expect(screen.queryByTestId("express-card-ready")).toBeNull();
  // The card opens the Print screen; only that screen's Start printing sends production.
  await fireEvent.press(await screen.findByText("Print"));
  expect(router.push).toHaveBeenCalledWith({ pathname: "/job/[id]/print", params: { id: working.id } });
  expect(transitionOrder).not.toHaveBeenCalled();
  await view.unmount();
});

it("opens the finished-photo step when GRIDGO wants photos before ready", async () => {
  signIn(owner);
  const working = express({ state: "production", shopAcceptance: null });
  (listJobs as jest.Mock).mockResolvedValue([working]);
  const { ApiError } = jest.requireActual("@/lib/api");
  (transitionOrder as jest.Mock)
    .mockRejectedValueOnce(new ApiError(409, { error: "production_finished_required" }));
  const view = await render(<HomeScreen />);
  await fireEvent.press(await screen.findByTestId("express-card-ready"));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: "/job/[id]/finished", params: { id: working.id } }));
  await view.unmount();
});

it("shows Staff the same card with no money on it", async () => {
  signIn(staff);
  (listJobs as jest.Mock).mockResolvedValue([express()]);
  const view = await render(<HomeScreen />);
  expect(await screen.findByTestId("express-offer-card")).toBeTruthy();
  expect(screen.queryByTestId("express-card-earn")).toBeNull();
  expect(screen.queryByTestId("todo-money-line")).toBeNull();
  expect(screen.queryByText(/₱/)).toBeNull();
  await view.unmount();
});

it("tags a group order on the card, and only a group order", async () => {
  signIn(owner);
  (listJobs as jest.Mock).mockResolvedValue([
    express({ groupOrder: { id: "grp_1", memberCount: 4, hostName: "Host H" } }),
  ]);
  const view = await render(<HomeScreen />);
  expect(await screen.findByText("Group order, 4 people")).toBeTruthy();
  await view.unmount();

  (listJobs as jest.Mock).mockResolvedValue([express()]);
  const plain = await render(<HomeScreen />);
  expect(await screen.findByTestId("express-offer-card")).toBeTruthy();
  expect(screen.queryByTestId("group-order-chip")).toBeNull();
  await plain.unmount();
});

it("shows Design link attached on the Express offer card only when a link is present", async () => {
  signIn(owner);
  (listJobs as jest.Mock).mockResolvedValue([
    express({
      productionItems: [
        { id: "l1", itemName: "Documents", artworkLinks: [{ formatCode: "canva_link", url: "https://www.canva.com/design/DAG1/view" }] },
      ],
    }),
  ]);
  const withLink = await render(<HomeScreen />);
  expect(await screen.findByTestId("express-offer-card")).toBeTruthy();
  expect(screen.getByTestId("design-link-chip")).toBeTruthy();
  expect(screen.getByText("Design link attached")).toBeTruthy();
  await withLink.unmount();

  (listJobs as jest.Mock).mockResolvedValue([express()]);
  const withoutLink = await render(<HomeScreen />);
  expect(await screen.findByTestId("express-offer-card")).toBeTruthy();
  expect(screen.queryByTestId("design-link-chip")).toBeNull();
  expect(screen.queryByText("Design link attached")).toBeNull();
  await withoutLink.unmount();
});

/** Report 83C6494A: the client tapped I'm on my way, so their order comes up as a card. */
it("cards a client on the way with the walk, the cash to collect and Hand over", async () => {
  signIn(staff);
  const coming = express({
    state: "ready_for_dispatch",
    shopAcceptance: null,
    paymentMethod: null,
    payments: {},
    expressOrder: {
      status: "ready",
      printSettings: [print],
      events: [],
      pickupHandover: "on_my_way_pin",
      onMyWay: { at: new Date().toISOString(), walkMinutes: 6, clientLabel: "Mara L." },
      pickupPinIssued: true,
      counterCollection: { amountMinor: 4350 },
    },
  });
  (listJobs as jest.Mock).mockResolvedValue([coming]);
  const view = await render(<HomeScreen />);
  expect(await screen.findByTestId("express-coming-card")).toBeTruthy();
  expect(screen.getByText("Mara L. is on the way")).toBeTruthy();
  // Counter Staff see the cash to take: the client's price, never the shop's earnings.
  expect(screen.getByText("~6 min · 24 pages · A4 · B&W · collect ₱43.50 cash")).toBeTruthy();
  await fireEvent.press(screen.getByTestId("express-card-hand-over"));
  expect(router.push).toHaveBeenCalledWith({ pathname: "/job/[id]/counter-code", params: { id: coming.id } });
  await view.unmount();
});

describe("Ask price (gridgo-api#530)", () => {
  const asking = () =>
    express({
      supplierPriceMinor: null,
      expressOrder: { status: "sending", askPrice: true, printSettings: [print], events: [], priceDiscussion: { status: "awaiting_prices" } },
    });

  it("asks the Owner to set prices instead of Accept, with no amount on the card", async () => {
    signIn(owner);
    (listJobs as jest.Mock).mockResolvedValue([asking()]);
    const view = await render(<HomeScreen />);
    await fireEvent.press(await screen.findByTestId("express-card-set-prices"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/express-offer", params: { orderId: "ord_3ff0128e105a" } });
    expect(screen.queryByTestId("express-card-accept")).toBeNull();
    expect(screen.queryByTestId("express-card-earn")).toBeNull();
    await view.unmount();
  });

  it("tells Staff only the Owner can set prices", async () => {
    signIn(staff);
    (listJobs as jest.Mock).mockResolvedValue([asking()]);
    const view = await render(<HomeScreen />);
    expect(await screen.findByText("A client asked your shop. Only the shop owner can set prices.")).toBeTruthy();
    expect(screen.queryByTestId("express-card-set-prices")).toBeNull();
    expect(screen.queryByTestId("express-card-accept")).toBeNull();
    await view.unmount();
  });

  it("invites the Owner to set Documents prices while GRIDGO says there are none", async () => {
    signIn(owner);
    (getExpressSettings as jest.Mock).mockResolvedValueOnce({ expressEnabled: true, askPrice: { noPricesYet: true, products: [] } });
    const view = await render(<HomeScreen />);
    expect(await screen.findByTestId("ask-price-banner")).toBeTruthy();
    expect(screen.getByText("Set your Documents prices")).toBeTruthy();
    await fireEvent.press(screen.getByText("Set prices"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/shop/add", params: { express: "documents" } });
    await view.unmount();
  });

  it("stays inert while GRIDGO's Ask price switch is off", async () => {
    signIn(owner);
    (getSettings as jest.Mock).mockResolvedValueOnce({ expressAskPriceVisible: false });
    (getExpressSettings as jest.Mock).mockResolvedValueOnce({ expressEnabled: true, askPrice: { noPricesYet: true, products: [] } });
    const view = await render(<HomeScreen />);
    await waitFor(() => expect(getExpressSettings).toHaveBeenCalled());
    await waitFor(() => expect(getSettings).toHaveBeenCalled());
    expect(screen.queryByTestId("ask-price-banner")).toBeNull();
    expect(screen.queryByText("Set your Documents prices")).toBeNull();
    await view.unmount();
  });

  it("does not read or show the banner for Staff", async () => {
    signIn(staff);
    const view = await render(<HomeScreen />);
    await waitFor(() => expect(listJobs).toHaveBeenCalled());
    expect(getExpressSettings).not.toHaveBeenCalled();
    expect(screen.queryByTestId("ask-price-banner")).toBeNull();
    await view.unmount();
  });

  const sent = (offer: unknown) =>
    express({
      supplierPriceMinor: 0,
      shopAcceptance: { status: "discussing" },
      expressOrder: { status: "sending", askPrice: true, printSettings: [print], events: [], priceDiscussion: { status: "price_sent", offer } },
    });

  it("after prices are sent, the card shows what the shop priced and that the client has not paid yet", async () => {
    signIn(owner);
    (listJobs as jest.Mock).mockResolvedValue([
      sent({ id: "pof_1", source: "ask_price", oldPrice: null, newPrice: { printingMinor: 3600 }, sentAt: "2026-12-05T10:00:00Z" }),
    ]);
    const view = await render(<HomeScreen />);
    expect(await screen.findByTestId("express-card-earn")).toHaveTextContent("You earn₱36.00");
    expect(within(screen.getByTestId("express-offer-card")).queryByText("₱0.00")).toBeNull();
    expect(screen.getByTestId("express-card-meta")).toHaveTextContent(/Client pays after agreeing your price/);
    expect(screen.queryByText(/Paid in app/)).toBeNull();
    await view.unmount();
  });

  it("never shows a zero earning when there is no price yet", async () => {
    signIn(owner);
    (listJobs as jest.Mock).mockResolvedValue([sent(null)]);
    const view = await render(<HomeScreen />);
    expect(await screen.findByTestId("express-card-discussing")).toBeTruthy();
    expect(screen.queryByTestId("express-card-earn")).toBeNull();
    await view.unmount();
  });

  it("with Not ready up, setting prices is the card's first step, not a second card", async () => {
    signIn(owner);
    (getExpressSettings as jest.Mock).mockResolvedValueOnce({ expressEnabled: true, askPrice: { noPricesYet: true, products: [] } });
    (getSupplierReadiness as jest.Mock).mockResolvedValueOnce({
      readyForApproval: true,
      missing: [],
      operational: {
        ready: false,
        missing: [{ code: "no_matchable_listing", message: "No listing is eligible for matching. Complete the steps listed for your listings, or add a listing.", action: "edit_listings" }],
        listings: [],
      },
    });
    const view = await render(<HomeScreen />);
    const notReady = await screen.findByLabelText("Not ready for new work");
    expect(within(notReady).getByTestId("ask-price-banner")).toBeTruthy();
    expect(screen.getAllByTestId("ask-price-banner")).toHaveLength(1);
    expect(screen.getAllByText("Set your Documents prices")).toHaveLength(1);
    expect(screen.queryByText(/students/i)).toBeNull();
    await view.unmount();
  });

  it("keeps the first-run tour off an offer's minute", async () => {
    signIn(owner);
    useTour.setState({ hydrated: true });
    const arrive = jest.spyOn(useTour.getState(), "arrive");
    (listJobs as jest.Mock).mockResolvedValue([asking()]);
    const view = await render(<HomeScreen />);
    await screen.findByTestId("express-card-set-prices");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(arrive).not.toHaveBeenCalledWith(expect.anything(), "home");
    await view.unmount();
    // Control: with no offer on the floor, the tour comes up as before.
    (listJobs as jest.Mock).mockResolvedValue([]);
    const quiet = await render(<HomeScreen />);
    await waitFor(() => expect(arrive).toHaveBeenCalledWith("u1", "home"));
    await quiet.unmount();
    arrive.mockRestore();
  });
});
