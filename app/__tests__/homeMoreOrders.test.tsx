import { fireEvent, render, screen } from "@testing-library/react-native";

jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = require("react");
    useEffect(callback, [callback]);
  },
}));

jest.mock("@clerk/expo", () => ({
  useUser: () => ({ user: null }),
}));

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
  getSupplierReadiness: jest.fn(async () => ({})),
  getExpressSettings: jest.fn(async () => ({ expressEnabled: true, askPrice: { noPricesYet: false, products: [] } })),
  getSettings: jest.fn(async () => ({ expressAskPriceVisible: true })),
  getDownloadUrl: jest.fn(async () => ({
    url: "https://example.test/sample.jpg",
    expiresInSeconds: 300,
  })),
}));

jest.mock("@/lib/listingsApi", () => ({
  ...jest.requireActual("@/lib/listingsApi"),
  loadBoard: jest.fn(),
}));

jest.mock("@/hooks/useBoard", () => ({
  ...jest.requireActual("@/hooks/useBoard"),
  loadServiceLines: jest.fn(async () => []),
}));

import HomeScreen from "@/app/(tabs)/home";
import { router } from "expo-router";
import { getExpressSettings, type User } from "@/lib/api";
import type { Listing } from "@/lib/listings";
import { loadBoard } from "@/lib/listingsApi";
import { expressDocumentsStanding, onlyExpressDocuments } from "@/lib/productNudge";
import { useSession } from "@/store/session";

/** "More orders waiting" (report 32D616D3, gridgo-supplier#312). */

const shop: User = {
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
    subcategoryCode: "document_printing",
    name: "Document printing",
    description: "",
    basePriceMinor: 200,
    pricingUnit: "per_page",
    packageQty: null,
    measureUnit: null,
    minimumWidthMilli: null,
    minimumHeightMilli: null,
    minimumLengthMilli: null,
    printerMaxWidthFeet: null,
    printLayouts: ["fit_to_paper"],
    express: true,
    minimumOrderQuantity: null,
    priceTiers: [],
    speedTiers: [],
    turnaroundMode: "override",
    turnaround: { unit: "days" as const, days: 1 },
    fileFormatMode: "override",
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

const flyers = listing("item_f", { subcategoryCode: "flyers", pricingUnit: "per_unit", express: undefined, name: "Flyers A5" });

function board(listings: Listing[], total = listings.length) {
  (loadBoard as jest.Mock).mockResolvedValue({
    status: "ok",
    value: { listings, total, nextCursor: null },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  useSession.setState({
    user: shop,
    loading: false,
    error: null,
    authSource: "clerk",
    identity: { kind: "supplier" },
  });
});

afterEach(() => {
  useSession.setState({
    user: null,
    loading: false,
    error: null,
    authSource: "none",
    identity: { kind: "signed_out" },
  });
});

describe("onlyExpressDocuments", () => {
  it("is true only when every listing is an Express document", () => {
    expect(onlyExpressDocuments([listing("a")], 1)).toBe(true);
    expect(onlyExpressDocuments([listing("a"), flyers], 2)).toBe(false);
    expect(onlyExpressDocuments([listing("a", { express: false })], 1)).toBe(false);
    expect(onlyExpressDocuments([], 0)).toBe(false);
  });

  it("is never true for a board that did not arrive whole", () => {
    expect(onlyExpressDocuments([listing("a")], 9)).toBe(false);
  });

  it("counts hidden listings: a hidden flyer is still a product the shop made", () => {
    expect(onlyExpressDocuments([listing("a"), { ...flyers, onTheBoard: false }], 2)).toBe(false);
  });
});

describe("expressDocumentsStanding", () => {
  it("says Live for a live Express listing, and the board's own words otherwise", () => {
    expect(expressDocumentsStanding([listing("a")], [], true, null)).toEqual({ label: "Live", live: true });
    expect(
      expressDocumentsStanding([listing("a", { onTheBoard: false })], [], true, null),
    ).toEqual({ label: "Hidden by you", live: false });
  });

  it("does not count a listing with no layouts as live on Express", () => {
    expect(expressDocumentsStanding([listing("a", { printLayouts: [] })], [], true, null)).toBeNull();
  });
});

it("takes the shop from the Express repair prompt straight to the layout choices", async () => {
  board([listing("item_d", { printLayouts: [] })]);
  const view = await render(<HomeScreen />);

  const fix = await screen.findByRole("button", { name: "Choose print layouts for Express" });
  expect(screen.queryByTestId("more-orders-documents-standing")).toBeNull();
  await fireEvent.press(fix);
  expect(router.push).toHaveBeenCalledWith({
    pathname: "/shop/[id]",
    params: { id: "item_d", full: "1", focus: "express" },
  });
  await view.unmount();
});

it("shows when saved layouts still need approval", async () => {
  board([listing("item_d", {
    reviewStatus: "pending",
    expressUnavailableReason: "express_requires_print_layout",
  })]);
  const view = await render(<HomeScreen />);

  expect(await screen.findByText("Express layouts awaiting review")).toBeTruthy();
  expect(screen.queryByTestId("more-orders-documents-standing")).toBeNull();
  expect(screen.queryByRole("button", { name: "Choose print layouts for Express" })).toBeNull();
  await view.unmount();
});

it("shows the nudge without invented numbers to a shop with only Express documents", async () => {
  board([listing("item_d")]);

  const view = await render(<HomeScreen />);

  expect(await screen.findByText("MORE ORDERS WAITING")).toBeTruthy();
  expect(screen.getByText("Students near you look for more than documents")).toBeTruthy();
  expect(
    screen.getByText(
      "Right now you only get Express documents. Add the other things you print so those students can find you.",
    ),
  ).toBeTruthy();
  expect(screen.getByText("Idugang ang imong produkto")).toBeTruthy();
  expect(screen.getByText("WHAT STUDENTS SEE NOW")).toBeTruthy();
  expect(screen.getByTestId("more-orders-documents-standing").props.children).toBe("Live");
  expect(screen.getByText("Not listed")).toBeTruthy();
  // No demand figure: GRIDGO has no count to show.
  expect(screen.queryByText(/times this week/)).toBeNull();
  // It replaces the empty floor and the board strip.
  expect(screen.queryByText("Nothing to do right now")).toBeNull();
  expect(screen.queryByText("YOUR BOARD")).toBeNull();

  await fireEvent.press(screen.getByTestId("more-orders-add"));
  expect(router.push).toHaveBeenCalledWith("/shop/add");
  await view.unmount();
});

it("leaves a shop with other products alone", async () => {
  board([listing("item_d"), flyers]);

  const view = await render(<HomeScreen />);

  expect(await screen.findByText("Nothing to do right now")).toBeTruthy();
  expect(screen.queryByText("MORE ORDERS WAITING")).toBeNull();
  await view.unmount();
});

describe("Set your Documents prices (Ask price, gridgo-api#530)", () => {
  it("opens an existing Documents listing that is off the board at its Express settings", async () => {
    (getExpressSettings as jest.Mock).mockResolvedValueOnce({ expressEnabled: true, askPrice: { noPricesYet: true, products: [] } });
    board([flyers, listing("item_docs", { express: false, onTheBoard: false })]);
    const view = await render(<HomeScreen />);
    await fireEvent.press(await screen.findByText("Set prices"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/shop/[id]", params: { id: "item_docs", full: "1", focus: "express" } });
    await view.unmount();
  });

  it("with no Documents listing, starts the add flow on Documents, worded as setup", async () => {
    (getExpressSettings as jest.Mock).mockResolvedValueOnce({ expressEnabled: true, askPrice: { noPricesYet: true, products: [] } });
    board([flyers]);
    const view = await render(<HomeScreen />);
    expect(await screen.findByText("Set your Documents prices")).toBeTruthy();
    expect(screen.getByText("Add your price per page so clients can order prints from you right away.")).toBeTruthy();
    expect(screen.queryByText(/can already ask/)).toBeNull();
    await fireEvent.press(screen.getByText("Set prices"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/shop/add", params: { express: "documents" } });
    await view.unmount();
  });

  it("does not deep-link a Documents listing priced per pack, whose editor has no Express switch", async () => {
    (getExpressSettings as jest.Mock).mockResolvedValueOnce({ expressEnabled: true, askPrice: { noPricesYet: true, products: [] } });
    board([flyers, listing("item_pack", { express: false, pricingUnit: "per_package", packageQty: 100 })]);
    const view = await render(<HomeScreen />);
    await fireEvent.press(await screen.findByText("Set prices"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/shop/add", params: { express: "documents" } });
    await view.unmount();
  });
});
