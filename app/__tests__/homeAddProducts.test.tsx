import { afterNativePresentation } from "@/store/sheets";
import type { PrintRequest } from "@/lib/printRequests";
import { useToasts } from "@/store/toasts";
import { useExpressAlert } from "@/store/expressAlert";
import { closeSetupNudge, useSetupNudge } from "@/store/setupNudge";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import HomeScreen from "@/app/(tabs)/home";
import { router } from "expo-router";
import { SAMPLE_ADD_PRODUCTS_PAYLOAD } from "@/lib/__fixtures__/addProducts";
import { ADD_PRODUCTS_COPY } from "@/lib/addProducts";
import { getAddProducts, getPaperPrices, getHomePrinter, getExpressSettings, getSettings, getShopSetup, getSupplierReadiness, getPrintRequest, listJobs, listKnocks, listNewOrders, listPrintRequests, ApiError, type User } from "@/lib/api";
import type { Listing } from "@/lib/listings";
import { loadBoard } from "@/lib/listingsApi";
import * as guidedSignup from "@/lib/guidedSignup";
import type { GuidedSignup } from "@/lib/guidedSignup";
import { useTour } from "@/store/tour";
import { useGuidedSignup } from "@/store/guidedSignup";
import { useSession } from "@/store/session";

/** Each focus effect Home holds, with its last cleanup: `refocus` runs them as a new focus would. */
const mockFocused = new Map<() => unknown, unknown>();

jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  useFocusEffect: (callback: () => unknown) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { useEffect } = require("react");
    useEffect(() => {
      mockFocused.set(callback, callback());
      return () => {
        const cleanup = mockFocused.get(callback);
        mockFocused.delete(callback);
        if (typeof cleanup === "function") cleanup();
      };
    }, [callback]);
  },
}));

/** Home comes back into focus: each effect's last run is cleaned up, then it runs again. */
async function refocus() {
  await act(async () => {
    for (const [callback, cleanup] of [...mockFocused]) {
      if (typeof cleanup === "function") cleanup();
      mockFocused.set(callback, callback());
    }
  });
}

/** Home blurs behind a modal sheet: each focus effect runs its cleanup without refocusing. */
async function blur() {
  await act(async () => {
    for (const [callback, cleanup] of [...mockFocused]) {
      if (typeof cleanup === "function") cleanup();
      mockFocused.set(callback, undefined);
    }
  });
}

jest.mock("@clerk/expo", () => ({
  useUser: () => ({ user: null }),
}));

jest.mock("react-native-safe-area-context", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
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
  getSupplierReadiness: jest.fn(async () => ({})),
  getExpressSettings: jest.fn(async () => ({ expressEnabled: true, askPrice: { noPricesYet: false, products: [] } })),
  getSettings: jest.fn(),
  getHomePrinter: jest.fn(async () => null),
  getShopSetup: jest.fn(),
  getPaperPrices: jest.fn(async () => ({ canEdit: false })),
  listPrintRequests: jest.fn(),
  getPrintRequest: jest.fn(),
  listNewOrders: jest.fn(),
  listKnocks: jest.fn(),
  getAddProducts: jest.fn(),
  getDownloadUrl: jest.fn(async () => ({ url: "https://example.test/sample.jpg", expiresInSeconds: 300 })),
}));

jest.mock("@/lib/listingsApi", () => ({
  ...jest.requireActual("@/lib/listingsApi"),
  loadBoard: jest.fn(),
}));

jest.mock("@/hooks/useBoard", () => ({
  ...jest.requireActual("@/hooks/useBoard"),
  loadServiceLines: jest.fn(async () => []),
}));

/** Home's "Change prices or times" (gridgo-supplier#347, CEO answer of 7 December 2026, Q5). */

const owner: User = {
  id: "u1",
  email: "shop@example.com",
  name: "Ben",
  role: "supplier",
  supplierName: "Sample Print Hub",
  verificationStatus: "approved",
};

function listing(id: string, overrides: Partial<Listing> = {}): Listing {
  return {
    id,
    serviceLineId: "svc_1",
    subcategoryCode: "flyers",
    name: "Flyers",
    description: "",
    basePriceMinor: 200,
    pricingUnit: "per_unit",
    packageQty: null,
    measureUnit: null,
    minimumWidthMilli: null,
    minimumHeightMilli: null,
    minimumLengthMilli: null,
    printerMaxWidthFeet: null,
    printLayouts: [],
    minimumOrderQuantity: null,
    priceTiers: [],
    speedTiers: [],
    turnaroundMode: "inherit",
    turnaround: { unit: "days" as const, days: 2 },
    fileFormatMode: "inherit",
    formatCodes: ["pdf"],
    onTheBoard: true,
    sortOrder: 0,
    photos: [{ fileId: `f_${id}`, sortOrder: 0, altText: null }],
    groups: [],
    version: 1,
    updatedAt: null,
    ...overrides,
  };
}

const saved = listing("item_ap", {
  template: {
    templateId: null,
    managed: false,
    shopConfirmed: true,
    needsPrice: false,
    readyTime: "2_3_days",
    unit: null,
    clientTips: [],
    mergedInto: null,
    flaggedOptionKeys: [],
    addProductsServiceId: "ap_flyers",
  },
});
const custom = listing("item_custom");

function board(listings: Listing[], total = listings.length) {
  (loadBoard as jest.Mock).mockResolvedValue({ status: "ok", value: { listings, total, nextCursor: null } });
}

function switchOn(enabled: boolean) {
  (getSettings as jest.Mock).mockResolvedValue({ expressAskPriceVisible: true, addProducts: { shopFlowEnabled: enabled, autoApprove: false } });
}

beforeEach(() => {
  jest.clearAllMocks();
  useSession.setState({ user: owner, loading: false, error: null, authSource: "clerk", identity: { kind: "supplier" } });
});

afterEach(() => {
  useSession.setState({ user: null, loading: false, error: null, authSource: "none", identity: { kind: "signed_out" } });
});

describe("Home's Change prices or times", () => {
  it("takes an Owner with saved services back into Add products, from data Home already reads", async () => {
    switchOn(true);
    board([custom, saved]);
    await render(<HomeScreen />);
    const entry = await screen.findByTestId("home-change-prices");
    expect(screen.getByText("Change prices or times")).toBeTruthy();
    await fireEvent.press(entry);
    expect(router.push).toHaveBeenCalledWith({ pathname: "/shop/add-products", params: { from: "home" } });
    // One settings read, shared with Ask price; no Add products read.
    expect(getSettings).toHaveBeenCalledTimes(1);
    expect(getAddProducts).not.toHaveBeenCalled();
  });

  it("is not drawn, and Home reads nothing more, while the switch is off", async () => {
    switchOn(false);
    board([custom, saved]);
    await render(<HomeScreen />);
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(1));
    await screen.findByTestId("todo-all-jobs");
    expect(screen.queryByTestId("home-change-prices")).toBeNull();
    expect(getAddProducts).not.toHaveBeenCalled();
  });

  it("is not drawn for a shop that never saved through Add products", async () => {
    switchOn(true);
    board([custom]);
    await render(<HomeScreen />);
    await screen.findByTestId("todo-all-jobs");
    await waitFor(() => expect(getSettings).toHaveBeenCalled());
    expect(screen.queryByTestId("home-change-prices")).toBeNull();
    expect(getAddProducts).not.toHaveBeenCalled();
  });

  it("asks GRIDGO once only when the board is longer than the page Home read", async () => {
    switchOn(true);
    board([custom], 30);
    (getAddProducts as jest.Mock).mockResolvedValue({
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
        s.id === "ap_flyers" ? { ...s, addedItemIds: ["item_far"], added: [{ id: "item_far", version: 1, status: "live", holds: [] }] } : s,
      ),
    });
    await render(<HomeScreen />);
    expect(await screen.findByTestId("home-change-prices")).toBeTruthy();
    expect(getAddProducts).toHaveBeenCalledTimes(1);
  });

  it("hides an earlier visit's entry while this focus's settings read is out, and keeps it off once the switch is off", async () => {
    switchOn(true);
    board([custom, saved]);
    await render(<HomeScreen />);
    expect(await screen.findByTestId("home-change-prices")).toBeTruthy();
    // The switch went off while the Owner was elsewhere; the new read has not answered yet.
    let answer: (value: unknown) => void = () => undefined;
    (getSettings as jest.Mock).mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await refocus();
    expect(screen.queryByTestId("home-change-prices")).toBeNull();
    await act(async () => answer({ expressAskPriceVisible: true, addProducts: { shopFlowEnabled: false, autoApprove: false } }));
    expect(screen.queryByTestId("home-change-prices")).toBeNull();
    expect(getAddProducts).not.toHaveBeenCalled();
  });

  it("gives a shop with Operations the entry Review promised, from one settings read once its board shows a saved service", async () => {
    // A shop still with Operations can save a held listing; Review then says "Change prices or times anytime from Home."
    expect(ADD_PRODUCTS_COPY.review.editLater).toContain(ADD_PRODUCTS_COPY.home.entry);
    switchOn(true);
    board([custom, saved]);
    useSession.setState({ user: { ...owner, verificationStatus: "pending" } });
    await render(<HomeScreen />);
    expect(await screen.findByTestId("home-change-prices")).toBeTruthy();
    expect(screen.getByText(ADD_PRODUCTS_COPY.home.entry)).toBeTruthy();
    await fireEvent.press(screen.getByTestId("home-change-prices"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/shop/add-products", params: { from: "home" } });
    expect(getSettings).toHaveBeenCalledTimes(1);
    expect(getExpressSettings).not.toHaveBeenCalled();
    expect(getAddProducts).not.toHaveBeenCalled();
  });

  it("draws nothing for a shop with Operations while the switch is off, after that one read", async () => {
    switchOn(false);
    board([custom, saved]);
    useSession.setState({ user: { ...owner, verificationStatus: "pending" } });
    await render(<HomeScreen />);
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(1));
    await screen.findByText("Sample Print Hub");
    expect(screen.queryByTestId("home-change-prices")).toBeNull();
    expect(getAddProducts).not.toHaveBeenCalled();
  });

  it("finds a pending Owner's saved service beyond the first board page: one settings read, then one catalogue read", async () => {
    // Twenty listings of its own on the page Home reads; the Add products table it just saved is the 21st.
    switchOn(true);
    board(Array.from({ length: 20 }, (_, i) => listing(`item_custom_${i}`)), 21);
    (getAddProducts as jest.Mock).mockResolvedValue({
      ...SAMPLE_ADD_PRODUCTS_PAYLOAD,
      services: SAMPLE_ADD_PRODUCTS_PAYLOAD.services.map((s) =>
        s.id === "ap_flyers" ? { ...s, addedItemIds: ["item_21"], added: [{ id: "item_21", version: 1, status: "held", holds: [] }] } : s,
      ),
    });
    useSession.setState({ user: { ...owner, verificationStatus: "pending" } });
    await render(<HomeScreen />);
    // Review told this shop it can change prices from Home: the entry is there.
    expect(await screen.findByTestId("home-change-prices")).toBeTruthy();
    expect(getSettings).toHaveBeenCalledTimes(1);
    expect(getAddProducts).toHaveBeenCalledTimes(1);
    expect(getExpressSettings).not.toHaveBeenCalled();
  });

  it("makes the one settings read and nothing more for a pending Owner with a long board while the switch is off", async () => {
    switchOn(false);
    board(Array.from({ length: 20 }, (_, i) => listing(`item_custom_${i}`)), 21);
    useSession.setState({ user: { ...owner, verificationStatus: "pending" } });
    await render(<HomeScreen />);
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(1));
    await screen.findByText("Sample Print Hub");
    expect(getAddProducts).not.toHaveBeenCalled();
    expect(screen.queryByTestId("home-change-prices")).toBeNull();
  });

  it.each([true, false])(
    "makes no request at all for a shop with Operations whose board shows no Add products listing (switch on: %s)",
    async (enabled) => {
      switchOn(enabled);
      board([custom]);
      useSession.setState({ user: { ...owner, verificationStatus: "pending" } });
      await render(<HomeScreen />);
      await waitFor(() => expect(loadBoard).toHaveBeenCalled());
      await screen.findByText("Sample Print Hub");
      // As before Add products: a shop with Operations reads no settings on Home.
      expect(getSettings).not.toHaveBeenCalled();
      expect(getAddProducts).not.toHaveBeenCalled();
      expect(screen.queryByTestId("home-change-prices")).toBeNull();
    },
  );

  it("is never drawn for Staff", async () => {
    switchOn(true);
    board([saved]);
    useSession.setState({ user: { ...owner, shopRole: "staff" } as User });
    await render(<HomeScreen />);
    await screen.findByTestId("todo-all-jobs");
    expect(screen.queryByTestId("home-change-prices")).toBeNull();
  });
});

describe("Jobs print request entry", () => {
  it("keeps New orders visible after the last request closes, only during rollout", async () => {
    board([custom]);
    (getSettings as jest.Mock).mockResolvedValue({ oneOrderFlow: { enabled: true } });
    jest.mocked(listNewOrders).mockResolvedValue([]);
    await render(<HomeScreen />);
    expect(await screen.findByText("New orders")).toBeTruthy();
    expect(screen.getByText("No new orders right now.")).toBeTruthy();
    switchOn(false);
    await refocus();
    expect(screen.queryByText("New orders")).toBeNull();
  });

  it("shares the settings read, counts live requests, and hides again on a missing switch", async () => {
    board([custom]);
    (getSettings as jest.Mock).mockResolvedValue({ newOrderFlow: { enabled: true } });
    (listPrintRequests as jest.Mock).mockResolvedValue([{ id: "one", expiresAt: new Date(Date.now() + 60000).toISOString() }]);
    await render(<HomeScreen />);
    await fireEvent.press(await screen.findByText("Print requests · 1"));
    expect(router.push).toHaveBeenCalledWith("/print-requests");
    expect(getSettings).toHaveBeenCalledTimes(1);
    switchOn(false);
    await refocus();
    expect(screen.queryByText(/Print requests/)).toBeNull();
  });

  it("leaves Jobs alone when the server has the switch but lacks the route", async () => {
    board([custom]);
    (getSettings as jest.Mock).mockResolvedValue({ newOrderFlow: { enabled: true } });
    (listPrintRequests as jest.Mock).mockRejectedValue(new ApiError(404, {}));
    await render(<HomeScreen />);
    await waitFor(() => expect(listPrintRequests).toHaveBeenCalled());
    expect(screen.queryByText(/Print requests/)).toBeNull();
    expect(screen.getByTestId("todo-all-jobs")).toBeTruthy();
  });
});

const previewOwner: User = { ...owner, designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } } };
const completeSetup = {
  shopId: owner.id, steps: ["hours", "prices", "payoutQr", "photo"].map(key => ({ key, done: true })),
  completed: 4, total: 4, current: null, currentNumber: null, complete: true,
  snoozedUntil: null, jobWaiting: false, show: false,
};

it("keeps both product paths when the only Express document listing is hidden", async () => {
  board([listing("hidden", {
    subcategoryCode: "document_printing", name: "Document printing", pricingUnit: "per_page",
    express: true, printLayouts: ["fit_to_paper"], onTheBoard: false,
  })]);
  switchOn(false);
  useSession.setState({ user: previewOwner });
  jest.mocked(getShopSetup).mockResolvedValueOnce({ setup: { ...completeSetup, jobWaiting: true } })
    .mockResolvedValue({ setup: completeSetup });
  await render(<HomeScreen />);
  await screen.findByText("Check incoming work");
  expect(screen.queryByRole("button", { name: "Add a product" })).toBeNull();
  await refocus();
  await fireEvent.press(await screen.findByRole("button", { name: "Add a product" }));
  expect(router.push).toHaveBeenLastCalledWith("/preview-products/pick");
  await fireEvent.press(screen.getByTestId("more-orders-add"));
  expect(router.push).toHaveBeenLastCalledWith("/shop/add");
  await act(async () => useSession.setState({ user: owner }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Add a product" })).toBeNull());
  expect(screen.getByTestId("more-orders-add")).toBeTruthy();
});

it("opens the picker directly from empty Jobs only after incoming work clears", async () => {
  board([]);
  switchOn(false);
  useSession.setState({ user: previewOwner });
  jest.mocked(getShopSetup).mockResolvedValueOnce({ setup: { ...completeSetup, jobWaiting: true } })
    .mockResolvedValue({ setup: completeSetup });
  await render(<HomeScreen />);
  await screen.findByText("Check incoming work");
  expect(screen.queryByRole("button", { name: "Add a product" })).toBeNull();
  await refocus();
  await fireEvent.press(await screen.findByRole("button", { name: "Add a product" }));
  expect(router.push).toHaveBeenCalledWith("/preview-products/pick");
  expect(getAddProducts).not.toHaveBeenCalled();
  await act(async () => useExpressAlert.setState({ pending: "offer" }));
  expect(screen.queryByRole("button", { name: "Add a product" })).toBeNull();
  await act(async () => useExpressAlert.getState().reset());
  await act(async () => useSession.setState({ user: owner }));
  await screen.findByText("Nothing to do right now");
  expect(screen.queryByRole("button", { name: "Add a product" })).toBeNull();
  await fireEvent.press(screen.getByText("Put something on the board"));
  expect(router.push).toHaveBeenLastCalledWith("/catalogues");
});

it.each<Partial<User>>([
  { designPreview: undefined }, { shopRole: "staff" }, { shopRole: "manager" },
  { worker: { pinStaffId: "pin", name: "" } }, { shopStatus: "removed" },
])("hides the preview picker on empty Jobs for ineligible accounts %j", async change => {
  board([]);
  switchOn(false);
  useSession.setState({ user: { ...previewOwner, ...change } });
  await render(<HomeScreen />);
  await screen.findByText("Nothing to do right now");
  expect(screen.queryByRole("button", { name: "Add a product" })).toBeNull();
});

function expectNoAllClear() {
  expect(screen.queryByRole("button", { name: "Add a product" })).toBeNull();
  expect(screen.queryByText("All done for now")).toBeNull();
  expect(screen.queryByText("Nothing to do right now")).toBeNull();
}

function requestSummary() {
  return { id: "open", version: 1, summary: "Two pages", date: "2026-12-29", expiresAt: new Date(Date.now() + 60_000).toISOString() };
}

function requestDetail(item: ReturnType<typeof requestSummary>): PrintRequest {
  return {
    deal: {
      id: item.id, version: item.version, supplierId: owner.id, expiresAt: item.expiresAt,
      status: "waiting", priceMode: "negotiable", fileChecked: false, readyAt: null, agreedMinor: null, events: [],
    },
    request: {
      date: item.date, fulfillmentMode: "pickup",
      job: {
        service: { name: "Documents", quantityUnit: "pages", controls: [], rates: [] },
        quantity: 2, specs: {}, files: [], links: [],
      },
    },
  };
}

it("keeps preview setup behind incoming requests and resumes on a clear Jobs focus", async () => {
  board([custom]);
  useTour.setState({ progress: { [owner.id]: { status: "done" } } });
  useSession.setState({ user: { ...owner, designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } } } });
  (getSettings as jest.Mock).mockResolvedValue({ newOrderFlow: { enabled: true } });
  jest.mocked(listPrintRequests).mockResolvedValue([requestSummary()]);
  const setup = {
    shopId: owner.id, steps: ["hours", "prices", "payoutQr", "photo"].map((key, i) => ({ key, done: i !== 1 })),
    completed: 3, total: 4, current: "prices", currentNumber: 2, complete: false,
    snoozedUntil: null, jobWaiting: true, show: false,
  };
  jest.mocked(getShopSetup).mockResolvedValue({ setup });
  await render(<HomeScreen />);
  expect(await screen.findByText("Print requests · 1")).toBeTruthy();
  expect(await screen.findByLabelText("Finish your shop setup. 3 of 4 done")).toBeDisabled();
  expect(router.push).not.toHaveBeenCalledWith("/shop-setup");
  expect(getPrintRequest).not.toHaveBeenCalled();
  jest.mocked(getShopSetup).mockResolvedValue({ setup: { ...setup, jobWaiting: false, show: true } });
  jest.mocked(listPrintRequests).mockResolvedValue([]);
  await refocus();
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/shop-setup"));
  await act(closeSetupNudge);
});

it("includes a failed shop setup read in pull to refresh", async () => {
  board([custom]);
  switchOn(false);
  useSession.setState({ user: { ...owner, designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } } } });
  jest.mocked(getShopSetup).mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ setup: {
    shopId: owner.id, steps: ["hours", "prices", "payoutQr", "photo"].map(key => ({ key, done: true })),
    completed: 4, total: 4, current: null, currentNumber: null, complete: true,
    snoozedUntil: null, jobWaiting: false, show: false,
  } });
  await render(<HomeScreen />);
  await screen.findByText("Retry shop setup");
  const [scroll] = screen.container.queryAll(node => node.props.refreshControl != null);
  await act(async () => { scroll.props.refreshControl.props.onRefresh(); });
  await waitFor(() => expect(getShopSetup).toHaveBeenCalledTimes(2));
  expect(screen.queryByText("Retry shop setup")).toBeNull();
});

it("lets a preview owner retry an unavailable storefront check before showing setup", async () => {
  board([custom]);
  switchOn(false);
  useSession.setState({ user: { ...owner, designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } } } });
  jest.mocked(getHomePrinter).mockRejectedValueOnce(new Error("offline"));
  jest.mocked(getShopSetup).mockResolvedValue({ setup: {
    shopId: owner.id, steps: ["hours", "prices", "payoutQr", "photo"].map((key, i) => ({ key, done: i !== 1 })),
    completed: 3, total: 4, current: "prices", currentNumber: 2, complete: false,
    snoozedUntil: null, jobWaiting: true, show: false,
  } });
  await render(<HomeScreen />);
  await fireEvent.press(await screen.findByText("Retry shop setup"));
  expect(await screen.findByText("3 of 4 done")).toBeTruthy();
  expect(screen.queryByText("Retry shop setup")).toBeNull();
});

it("keeps Check incoming work on a completed checklist while server-only work waits", async () => {
  closeSetupNudge();
  board([custom]);
  switchOn(false);
  useTour.setState({ progress: { [owner.id]: { status: "done" } } });
  useSession.setState({ user: { ...owner, designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } } } });
  const setup = {
    shopId: owner.id, steps: ["hours", "prices", "payoutQr", "photo"].map(key => ({ key, done: true })),
    completed: 4, total: 4, current: null, currentNumber: null, complete: true,
    snoozedUntil: null, jobWaiting: true, show: false,
  };
  jest.mocked(getShopSetup).mockResolvedValue({ setup });
  await render(<HomeScreen />);
  await waitFor(() => expect(getShopSetup).toHaveBeenCalled());
  expect(screen.getByText("Check incoming work")).toBeTruthy();
  expectNoAllClear();
  jest.mocked(getShopSetup).mockRejectedValueOnce(new Error("offline"));
  await refocus();
  await screen.findByText("Retry shop setup");
  expectNoAllClear();
  jest.mocked(getShopSetup).mockResolvedValue({ setup: { ...setup, jobWaiting: false } });
  await refocus();
  expect(await screen.findByText("Nothing to do right now")).toBeTruthy();
});

describe("Home printer setup reminders", () => {
  beforeEach(() => {
    closeSetupNudge();
    board([custom]);
    useTour.setState({ progress: { [owner.id]: { status: "done" } } });
    useSession.setState({ user: { ...owner, designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } } } });
    jest.mocked(getHomePrinter).mockResolvedValue({ homePrinter: { level: "verified", online: true } });
    (getSettings as jest.Mock).mockResolvedValue({ knock: { enabled: true } });
    useSetupNudge.setState({ hydrated: true, snoozed: {}, item: null });
    jest.mocked(getSupplierReadiness).mockResolvedValue({
      operational: { ready: true },
      onboarding: { nextMissing: { code: "shop_hours", message: "Set opening hours" }, remainingCount: 1 },
    });
  });

  afterEach(async () => {
    await act(async () => {
      closeSetupNudge();
      useExpressAlert.getState().reset();
      useToasts.getState().clear();
    });
    jest.mocked(getHomePrinter).mockResolvedValue(null);
    jest.mocked(getSupplierReadiness).mockResolvedValue({});
  });

  async function expectQuiet() {
    await act(afterNativePresentation);
    expect(router.push).not.toHaveBeenCalledWith("/setup-next");
    expect(router.push).not.toHaveBeenCalledWith("/shop-setup");
    expect(useSetupNudge.getState().sheetOpen).toBe(false);
  }

  it("waits through a failed inbox, a pending retry, a waiting Knock and an Express alert", async () => {
    let finish!: (result: Awaited<ReturnType<typeof listKnocks>>) => void;
    jest.mocked(getSettings).mockRejectedValueOnce(new Error("offline"));
    jest.mocked(listKnocks).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await render(<HomeScreen />);
    const retry = await screen.findByText("Retry incoming work");
    await expectQuiet();
    await fireEvent.press(retry);
    await waitFor(() => expect(listKnocks).toHaveBeenCalled());
    await expectQuiet();
    await act(async () => { finish({ count: 1, knocks: [{ id: "pending", status: "waiting" }] }); });
    await screen.findByText("Knocks · 1");
    await expectQuiet();
    await act(async () => { useExpressAlert.setState({ pending: "incoming" }); });
    jest.mocked(listKnocks).mockResolvedValue({ count: 0, knocks: [] });
    await refocus();
    await waitFor(() => expect(screen.queryByText("Knocks · 1")).toBeNull());
    await expectQuiet();
    await act(async () => { useExpressAlert.getState().reset(); });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/setup-next"));
    expect(useSetupNudge.getState().item?.code).toBe("shop_hours");
    await act(closeSetupNudge);
    await refocus();
    await act(afterNativePresentation);
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it("verifies legacy print-request reply turn before opening home printer reminder", async () => {
    const id = "legacy-turn";
    useSession.setState({ user: { ...useSession.getState().user!, id } });
    (getSettings as jest.Mock).mockResolvedValue({ newOrderFlow: { enabled: true } });
    const item = requestSummary();
    jest.mocked(listPrintRequests).mockResolvedValue([item]);
    jest.mocked(getPrintRequest).mockRejectedValueOnce(new Error("offline"));
    await render(<HomeScreen />);
    await waitFor(() => expect(getPrintRequest).toHaveBeenCalledWith(item.id));
    await expectQuiet();
    const detail = requestDetail(item);
    detail.deal.supplierId = id;
    detail.deal.status = "discussing";
    detail.deal.events = [{ id: "offer", kind: "price", status: "open", totalMinor: 1000, readyAt: item.expiresAt }];
    jest.mocked(getPrintRequest).mockResolvedValue(detail);
    await refocus();
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/setup-next"));
  });

  it("keeps the reminder available after a failed Jobs read and a temporary job notice", async () => {
    const id = "job-retry";
    useSession.setState({ user: { ...useSession.getState().user!, id } });
    jest.mocked(listKnocks).mockResolvedValue({ count: 0, knocks: [] });
    jest.mocked(listJobs).mockRejectedValueOnce(new Error("offline"));
    await render(<HomeScreen />);
    await screen.findByText("Your floor is not reachable");
    await expectQuiet();
    await act(async () => {
      useToasts.getState().show({ id: "new", title: "Incoming job", body: "", orderId: "job" });
    });
    await fireEvent.press(screen.getByText("Try again"));
    await screen.findByTestId("todo-all-jobs");
    await expectQuiet();
    await act(async () => { useToasts.getState().dismiss("new"); });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/setup-next"));
  });

  it("keeps the ordinary owner’s next-step reminder independent of preview checks", async () => {
    useSession.setState({ user: { ...owner, id: "ordinary" } });
    jest.mocked(getSettings).mockRejectedValueOnce(new Error("offline"));
    await render(<HomeScreen />);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/setup-next"));
    expect(listKnocks).not.toHaveBeenCalled();
    expect(getShopSetup).not.toHaveBeenCalled();
  });
});

it("keeps the clear floor and setup card visible behind an open setup sheet when Home blurs", async () => {
  await act(async () => { closeSetupNudge(); });
  board([custom]);
  switchOn(false);
  useTour.setState({ progress: { [owner.id]: { status: "done" } } });
  useSession.setState({ user: { ...owner, designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } } } });
  jest.mocked(getShopSetup).mockResolvedValue({ setup: {
    shopId: owner.id, steps: ["hours", "prices", "payoutQr", "photo"].map((key, i) => ({ key, done: i === 0 })),
    completed: 1, total: 4, current: "prices", currentNumber: 2, complete: false,
    snoozedUntil: null, jobWaiting: false, show: true,
  } });
  await render(<HomeScreen />);
  expect(await screen.findByText("Nothing to do right now")).toBeTruthy();
  expect(screen.getByText("Finish your shop setup")).toBeTruthy();
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/shop-setup"));
  await blur();
  expect(screen.getByText("Nothing to do right now")).toBeTruthy();
  expect(screen.getByText("Finish your shop setup")).toBeTruthy();
  expect(screen.queryByText("Check incoming work")).toBeNull();
  expect(screen.queryByText("Checking incoming work…")).toBeNull();
  await act(async () => { closeSetupNudge(); });
});

it("settles Jobs and keeps setup gaps when an unfinished older guided sign-up holds back the checklist", async () => {
  await act(async () => { closeSetupNudge(); });
  board([custom]);
  switchOn(false);
  useTour.setState({ progress: { [owner.id]: { status: "done" } } });
  useSession.setState({ user: { ...owner, designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } } } });
  const unfinished: GuidedSignup = {
    version: 1,
    supplierId: owner.id,
    nextStep: "payout",
    steps: { prints: { groups: ["documents"] } },
  };
  const readShop = jest.spyOn(guidedSignup, "loadShopSignup").mockResolvedValue({
    status: "ok", signup: unfinished, payoutStatus: null,
  });
  const readDraft = jest.spyOn(guidedSignup, "loadGuidedSignup").mockResolvedValue({ status: "not_open_yet" });
  jest.mocked(getSupplierReadiness).mockResolvedValue({
    operational: { ready: true, listings: [] },
    profileCompletion: { complete: false, missing: [{ code: "payout_account", message: "Add your payout account", action: "open_payout_account" }] },
  });
  try {
    await render(<HomeScreen />);
    expect(await screen.findByText("Nothing to do right now")).toBeTruthy();
    expect(screen.getByText("Add your payout account")).toBeTruthy();
    expect(screen.queryByText("Checking incoming work…")).toBeNull();
    expect(getShopSetup).not.toHaveBeenCalled();
  } finally {
    readShop.mockRestore();
    readDraft.mockRestore();
    await act(async () => { useGuidedSignup.getState().reset(); });
    jest.mocked(getSupplierReadiness).mockResolvedValue({});
  }
});

it("shows a tappable Knocks entry on a preview storefront when a Knock is waiting", async () => {
  await act(async () => { closeSetupNudge(); });
  board([custom]);
  useTour.setState({ progress: { [owner.id]: { status: "done" } } });
  useSession.setState({ user: { ...owner, designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } } } });
  (getSettings as jest.Mock).mockResolvedValue({ knock: { enabled: true } });
  jest.mocked(listKnocks).mockResolvedValue({ count: 1, knocks: [{ id: "k1", status: "waiting", expiresAt: new Date(Date.now() + 60_000).toISOString() }] });
  jest.mocked(getShopSetup).mockResolvedValue({ setup: {
    shopId: owner.id, steps: ["hours", "prices", "payoutQr", "photo"].map((key, i) => ({ key, done: i === 0 })),
    completed: 1, total: 4, current: "prices", currentNumber: 2, complete: false,
    snoozedUntil: null, jobWaiting: true, show: false,
  } });
  await render(<HomeScreen />);
  expect(await screen.findByText("Check Knocks")).toBeTruthy();
  const pill = await screen.findByText("Knocks · 1");
  expect(screen.getByLabelText("Finish your shop setup. 1 of 4 done")).toBeDisabled();
  await fireEvent.press(pill);
  expect(router.push).toHaveBeenCalledWith("/knocks");
  expect(router.push).not.toHaveBeenCalledWith("/shop-setup");
});
