import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import HomeScreen from "@/app/(tabs)/home";
import { router } from "expo-router";
import { SAMPLE_ADD_PRODUCTS_PAYLOAD } from "@/lib/__fixtures__/addProducts";
import { ADD_PRODUCTS_COPY } from "@/lib/addProducts";
import { getAddProducts, getExpressSettings, getSettings, listNewOrders, listPrintRequests, ApiError, type User } from "@/lib/api";
import type { Listing } from "@/lib/listings";
import { loadBoard } from "@/lib/listingsApi";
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
  listPrintRequests: jest.fn(),
  listNewOrders: jest.fn(),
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
