import { act, fireEvent, render, screen } from "@testing-library/react-native";

const mockGetTesterProgram = jest.fn().mockResolvedValue({ enrolled: false });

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
  getTesterProgram: () => mockGetTesterProgram(),
  // An API from before operational readiness: Home draws what it always drew.
  getSupplierReadiness: jest.fn(async () => ({ readyForApproval: false, missing: [] })),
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
import { listJobs, listNotifications, getSupplierReadiness, type Order, type User } from "@/lib/api";
import type { Listing } from "@/lib/listings";
import { loadBoard } from "@/lib/listingsApi";
import { TIGHT_DEADLINE_LABEL } from "@/lib/scheduling";
import { useSession } from "@/store/session";
import { loadServiceLines } from "@/hooks/useBoard";
import { useAlertsStore } from "@/store/alerts";
import { usePush } from "@/store/push";
import { usePushPrompt } from "@/store/pushPrompt";

const pendingShop: User = {
  id: "u1",
  email: "shop@example.com",
  name: "Ben",
  role: "supplier",
  supplierName: "PrintRight",
  verificationStatus: "pending",
};

const approvedShop: User = { ...pendingShop, verificationStatus: "approved" };

function listing(id: string, photos: string[]): Listing {
  return {
    id,
    serviceLineId: "svc_1",
    subcategoryCode: "tarpaulins_outdoor_banners",
    name: `Listing ${id}`,
    description: "",
    basePriceMinor: 45000,
    pricingUnit: "per_unit",
    packageQty: null,
    measureUnit: null,
    minimumWidthMilli: null,
    minimumHeightMilli: null,
    minimumLengthMilli: null,
    printerMaxWidthFeet: 5,
    printLayouts: [],
    minimumOrderQuantity: null,
    priceTiers: [],
    speedTiers: [],
    turnaroundMode: "override",
    turnaround: { unit: "days" as const, days: 1 },
    fileFormatMode: "override",
    formatCodes: ["pdf"],
    onTheBoard: true,
    sortOrder: 0,
    photos: photos.map((fileId, sortOrder) => ({ fileId, sortOrder, altText: null })),
    groups: [],
    version: 1,
    updatedAt: null,
  };
}

function signIn(user: User) {
  useSession.setState({
    user,
    loading: false,
    error: null,
    authSource: "clerk",
    identity: { kind: "supplier" },
  });
}

describe("Home for a shop waiting on Operations", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (loadBoard as jest.Mock).mockResolvedValue({ status: "not_open_yet" });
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

  it("tells the truth about the wait instead of a quiet floor", async () => {
    signIn(pendingShop);

    const view = await render(<HomeScreen />);

    expect(screen.getByText("Operations is reviewing your shop")).toBeTruthy();
    expect(screen.getByText("The floor stays empty until they approve.")).toBeTruthy();
    expect(screen.queryByText("Nothing owed today")).toBeNull();
    expect(screen.queryByText(/nothing needs you/i)).toBeNull();
    expect(screen.getByText("Open accreditation")).toBeTruthy();
    await view.unmount();
  });

  /** The inbox is where the approval arrives, so it is reachable while waiting. */
  it("still hands a waiting shop its alerts", async () => {
    signIn(pendingShop);

    const view = await render(<HomeScreen />);

    expect(screen.getByLabelText("Alerts")).toBeTruthy();
    await view.unmount();
  });
});

/**
 * Two corrections meet in this corner.
 *
 * A pill counting today's jobs sat here and read as an inbox. Replacing it with
 * a picture of the shop's board fixed the wrong half — it moved the shortcut
 * into the corner and left the inbox in the tab bar. The captain wants the
 * ordinary shape: a bell you glance at while you work, and a bar spent on the
 * five places a shop stands.
 */
describe("the corner of Home's masthead", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (loadBoard as jest.Mock).mockResolvedValue({
      status: "ok",
      value: {
        listings: [listing("a", ["f1"]), listing("b", ["f2"]), listing("c", [])],
        nextCursor: null,
        total: 3,
      },
    });
    signIn(approvedShop);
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

  it("carries the alerts inbox", async () => {
    const view = await render(<HomeScreen />);

    await fireEvent.press(screen.getByLabelText("Alerts"));

    expect(router.push).toHaveBeenCalledWith("/alerts");
    await view.unmount();
  });

  /** Due and late are said on the obligations below, and again on Schedule. */
  it("counts no jobs up here", async () => {
    const view = await render(<HomeScreen />);

    await screen.findByLabelText("Alerts");
    expect(screen.queryByText("Nothing due today")).toBeNull();
    expect(screen.queryByText(/due today$/)).toBeNull();
    expect(screen.queryByText(/\d+ late/)).toBeNull();
    await view.unmount();
  });

  /** The board is a tab now; the card at the foot opens it, not a corner. */
  it("sends the board card to the Catalogues tab", async () => {
    (loadBoard as jest.Mock).mockResolvedValue({
      status: "ok",
      value: { listings: [], nextCursor: null, total: 0 },
    });

    const view = await render(<HomeScreen />);

    await fireEvent.press(await screen.findByText("Put something on the board"));

    expect(router.push).toHaveBeenCalledWith("/(tabs)/catalogues");
    await view.unmount();
  });
});

/**
 * Home is where every signed-in launch lands, so it carries the way back to
 * phone notifications for a shop that said "Not now" to the explainer — and
 * nothing at all once the phone allows them.
 */
describe("phone notifications on Home", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (loadBoard as jest.Mock).mockResolvedValue({ status: "not_open_yet" });
  });

  afterEach(() => {
    usePush.setState({ supported: true, permission: "unknown", error: null, busy: false });
    useSession.setState({
      user: null,
      loading: false,
      error: null,
      authSource: "none",
      identity: { kind: "signed_out" },
    });
  });

  it.each([
    ["an approved shop", approvedShop],
    ["a shop waiting on Operations", pendingShop],
  ])("offers them to %s whose phone has not allowed them", async (_label, shop) => {
    usePush.setState({ supported: true, permission: "undetermined", error: null, busy: false });
    signIn(shop);

    const view = await render(<HomeScreen />);

    expect(await screen.findByText("Get job offers on this phone")).toBeTruthy();
    expect(screen.getByText("Turn on notifications")).toBeTruthy();
    await view.unmount();
  });

  it.each([
    [approvedShop, "All jobs"],
    [pendingShop, "Open accreditation"],
  ])("keeps the shop's actions on Home without reading the retired check-in program", async (shop, action) => {
    mockGetTesterProgram.mockResolvedValueOnce({
      enrolled: true,
      app: "supplier",
      day: 4,
      streak: 4,
      checkedInToday: true,
      runComplete: false,
      stopped: false,
      manilaDate: "2026-12-02",
      nudge: null,
    });
    signIn(shop);
    const view = await render(<HomeScreen />);

    expect(await screen.findByText(action)).toBeTruthy();
    expect(screen.queryByText(/Day \d+ of 14/)).toBeNull();
    expect(mockGetTesterProgram).not.toHaveBeenCalled();
    await view.unmount();
  });

  it("does not ask again in a card the week after Not now on the explainer (UX review S-07)", async () => {
    usePush.setState({ supported: true, permission: "undetermined", error: null, busy: false });
    usePushPrompt.setState({ lastOfferedAt: Date.now() - 60_000 });
    signIn(approvedShop);

    const view = await render(<HomeScreen />);

    await screen.findByLabelText("Alerts");
    expect(screen.queryByText("Get job offers on this phone")).toBeNull();
    usePushPrompt.setState({ lastOfferedAt: null });
    await view.unmount();
  });

  it("points a blocked phone at its settings", async () => {
    usePush.setState({ supported: true, permission: "blocked", error: null, busy: false });
    signIn(approvedShop);

    const view = await render(<HomeScreen />);

    expect(await screen.findByText("Notifications are off for GRIDGO")).toBeTruthy();
    expect(screen.getByText("Open phone settings")).toBeTruthy();
    await view.unmount();
  });

  it("holds the blocked phone's settings card back too, the week after Not now (UX review S-07)", async () => {
    usePush.setState({ supported: true, permission: "blocked", error: null, busy: false });
    usePushPrompt.setState({ lastOfferedAt: Date.now() - 60_000 });
    signIn(approvedShop);

    const view = await render(<HomeScreen />);

    await screen.findByLabelText("Alerts");
    expect(screen.queryByText("Notifications are off for GRIDGO")).toBeNull();
    usePushPrompt.setState({ lastOfferedAt: null });
    await view.unmount();
  });

  it("draws nothing once the phone allows them", async () => {
    usePush.setState({ supported: true, permission: "granted", error: null, busy: false });
    signIn(approvedShop);

    const view = await render(<HomeScreen />);

    await screen.findByLabelText("Alerts");
    expect(screen.queryByText("Get job offers on this phone")).toBeNull();
    expect(screen.queryByText("Turn on notifications")).toBeNull();
    await view.unmount();
  });
});

/**
 * A Tight offer is time-boxed, and Tight is why the shop may decline it, so
 * "Needs you next" carries the same badge as the job screen. Any other offer
 * reads as it always did.
 */
describe("a Tight offer on Home", () => {
  const offer: Order = {
    id: "ord_1", title: "Tarpaulin 3x5", state: "supplier_assigned", timeline: [],
    clientId: "client_1", supplierId: "shop", riderId: null, productId: "product_1",
    quantity: 1, size: "3x5", material: "Vinyl", deadline: null,
    address: "Davao City", zone: "Davao", totalMinor: 100000, deliveryFeeMinor: 0,
    paymentMethod: null, paymentStatus: "paid", promisedDate: null, artworkName: null,
    createdAt: "2026-09-01T00:00:00Z", updatedAt: "2026-09-01T00:00:00Z",
    supplierPriceMinor: 100000, payoutMilestones: [], readyBy: "2026-10-23T07:00:00.000Z",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (loadBoard as jest.Mock).mockResolvedValue({ status: "not_open_yet" });
    signIn(approvedShop);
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

  it("shows the Tight deadline badge on Needs you next", async () => {
    (listJobs as jest.Mock).mockResolvedValue([
      { ...offer, scheduling: { status: "tight", sameDay: false, tightDeadline: true, label: "Tight deadline" } },
    ]);

    const view = await render(<HomeScreen />);

    expect(await screen.findByText("NEEDS YOU NEXT")).toBeTruthy();
    expect(screen.getByText(TIGHT_DEADLINE_LABEL)).toBeTruthy();
    expect(screen.getByText("Accept job")).toBeTruthy();
    await view.unmount();
  });

  it("tags a group order on Needs you next", async () => {
    (listJobs as jest.Mock).mockResolvedValue([
      { ...offer, groupOrder: { id: "grp", memberCount: 3, hostName: "Host" } },
    ]);
    const view = await render(<HomeScreen />);
    expect(await screen.findByText("NEEDS YOU NEXT")).toBeTruthy();
    expect(screen.getByText("Group order, 3 people")).toBeTruthy();
    await view.unmount();
  });

  it("draws no badge for an offer that is not Tight", async () => {
    (listJobs as jest.Mock).mockResolvedValue([
      { ...offer, scheduling: { status: "secured", sameDay: false, tightDeadline: false, label: null } },
    ]);

    const view = await render(<HomeScreen />);

    expect(await screen.findByText("NEEDS YOU NEXT")).toBeTruthy();
    expect(screen.getByText("Accept job")).toBeTruthy();
    expect(screen.queryByText(TIGHT_DEADLINE_LABEL)).toBeNull();
    expect(screen.queryByTestId("scheduling-notice")).toBeNull();
    await view.unmount();
  });
});


describe("Home renders the floor independently of optional reads", () => {
  const offer = {
    id: "fast-job", title: "Fast job", state: "supplier_assigned", timeline: [],
    clientId: "client_1", supplierId: "shop", riderId: null, productId: "product_1",
    quantity: 1, size: "3x5", material: "Vinyl", deadline: null,
    address: "Davao City", zone: "Davao", totalMinor: 100000, deliveryFeeMinor: 0,
    paymentMethod: null, paymentStatus: "paid", promisedDate: null, artworkName: null,
    createdAt: "2026-09-01T00:00:00Z", updatedAt: "2026-09-01T00:00:00Z",
    payoutMilestones: [], supplierPriceMinor: 100000,
  } satisfies Order;
  const optionalReads = [
    ["board", loadBoard],
    ["service lines", loadServiceLines],
    ["readiness", getSupplierReadiness],
    ["alerts", listNotifications],
  ] as const;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    signIn(approvedShop);
    (listJobs as jest.Mock).mockImplementation(() => new Promise((resolve) => {
      setTimeout(() => resolve([offer]), 20);
    }));
    (loadBoard as jest.Mock).mockResolvedValue({ status: "ok", value: { listings: [], total: 0, nextCursor: null } });
    (loadServiceLines as jest.Mock).mockResolvedValue([]);
    (getSupplierReadiness as jest.Mock).mockResolvedValue({ operational: { ready: true, missing: [], listings: [] } });
    (listNotifications as jest.Mock).mockResolvedValue([]);
  });

  afterEach(() => {
    jest.useRealTimers();
    useSession.setState({ user: null, identity: { kind: "signed_out" }, authSource: "none" });
    useAlertsStore.setState({ unreadCount: 0, inbox: [] });
  });

  async function jobsArrive() {
    await act(async () => { await jest.advanceTimersByTimeAsync(20); });
    expect(screen.queryByLabelText("Loading your floor")).toBeNull();
    expect(screen.getByText("Fast job")).toBeTruthy();
    expect(screen.getByText("Accept job")).toBeTruthy();
    expect(screen.getByText("Earned so far")).toBeTruthy();
    expect(screen.queryByText("Your floor is not reachable")).toBeNull();
  }

  it("keeps the all-fast result", async () => {
    const view = await render(<HomeScreen />);
    await jobsArrive();
    expect(screen.getByText("Put something on the board")).toBeTruthy();
    await view.unmount();
  });

  it.each(optionalReads)("shows jobs at 20 ms while %s takes 800 ms", async (_name, read) => {
    const result = await (read as jest.Mock)();
    (read as jest.Mock).mockImplementation(() => new Promise((resolve) => {
      setTimeout(() => resolve(result), 800);
    }));
    const view = await render(<HomeScreen />);
    await jobsArrive();
    await act(async () => { await jest.advanceTimersByTimeAsync(780); });
    expect(screen.getByText("Fast job")).toBeTruthy();
    expect(screen.getByText("Put something on the board")).toBeTruthy();
    await view.unmount();
  });

  it("ignores an older optional result after a newer retry", async () => {
    (listJobs as jest.Mock).mockImplementationOnce(() => new Promise((_resolve, reject) => {
      setTimeout(() => reject(new Error("Jobs unavailable")), 20);
    }));
    (loadBoard as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => {
      setTimeout(() => resolve({ status: "ok", value: { listings: [], total: 0, nextCursor: null } }), 800);
    })).mockResolvedValue({ status: "not_open_yet" });
    const view = await render(<HomeScreen />);
    await act(async () => { await jest.advanceTimersByTimeAsync(20); });
    await fireEvent.press(screen.getByText("Try again"));
    await jobsArrive();
    await act(async () => { await jest.advanceTimersByTimeAsync(780); });
    expect(screen.getByText("Fast job")).toBeTruthy();
    expect(screen.queryByText("Put something on the board")).toBeNull();
    await view.unmount();
  });

  it("still shows a primary jobs failure without waiting for diagnostics", async () => {
    (listJobs as jest.Mock).mockImplementation(() => new Promise((_resolve, reject) => {
      setTimeout(() => reject(new Error("Jobs unavailable")), 20);
    }));
    (loadBoard as jest.Mock).mockImplementation(() => new Promise((resolve) => {
      setTimeout(() => resolve({ status: "not_open_yet" }), 800);
    }));
    const view = await render(<HomeScreen />);
    await act(async () => { await jest.advanceTimersByTimeAsync(20); });
    expect(screen.getByText("Your floor is not reachable")).toBeTruthy();
    expect(screen.queryByLabelText("Loading your floor")).toBeNull();
    await act(async () => { await jest.advanceTimersByTimeAsync(780); });
    await view.unmount();
  });

  it.each(optionalReads)("keeps successful jobs when %s fails", async (_name, read) => {
    (read as jest.Mock).mockRejectedValue(new Error("Optional read unavailable"));
    const view = await render(<HomeScreen />);
    await jobsArrive();
    expect(screen.queryByText(/Last refresh did not reach GRIDGO/)).toBeNull();
    await view.unmount();
  });
});
