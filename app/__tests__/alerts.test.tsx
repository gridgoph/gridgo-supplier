import { invalidate } from "@/lib/live";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import AlertsScreen from "@/app/alerts";
import type { Notification } from "@/lib/api";
import { askConfirm } from "@/store/sheets";
import { useAlertsStore } from "@/store/alerts";
import { useAppUpdate } from "@/store/appUpdate";

const mockSetOptions = jest.fn();

jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  useNavigation: () => ({ setOptions: mockSetOptions }),
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(callback, [callback]);
  },
}));

jest.mock("@/store/sheets", () => ({
  askConfirm: jest.fn(),
}));

jest.mock("@/components/PushEnableCard", () => ({
  PushEnableCard: () => null,
}));

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  listNotifications: jest.fn(),
  listJobs: jest.fn(),
  deleteNotification: jest.fn(),
}));

const api = jest.requireMock("@/lib/api") as {
  listNotifications: jest.Mock;
  listJobs: jest.Mock;
  deleteNotification: jest.Mock;
};

const mockAskConfirm = askConfirm as jest.MockedFunction<typeof askConfirm>;

const offer: Notification = {
  id: "ntf_1",
  userId: "user_supplier",
  title: "New job offered",
  body: "Grand opening tarpaulin is waiting for your price.",
  read: true,
  at: "2026-09-01T03:57:00.000Z",
};

describe("Alerts screen — Clear notifications", () => {
  beforeEach(() => {
    mockSetOptions.mockClear();
    mockAskConfirm.mockReset();
    api.listNotifications.mockReset();
    api.listJobs.mockReset();
    api.deleteNotification.mockReset();
    api.listNotifications.mockResolvedValue([offer]);
    api.listJobs.mockResolvedValue([]);
    api.deleteNotification.mockResolvedValue(undefined);
    useAlertsStore.setState({
      dismissed: [],
      deleted: [],
      unreadCount: 0,
      localOnly: false,
    });
  });

  it("hides the action when the inbox is already empty", async () => {
    api.listNotifications.mockResolvedValue([]);
    await render(<AlertsScreen />);

    expect(await screen.findByText("Nothing to catch up on")).toBeTruthy();
    expect(screen.queryByText("Clear notifications")).toBeNull();
  });

  it("offers Clear notifications once the inbox has something in it", async () => {
    await render(<AlertsScreen />);

    expect(await screen.findByText(offer.title)).toBeTruthy();
    expect(screen.getByText("Clear notifications")).toBeTruthy();
  });

  it("asks before deleting, and leaves the inbox when the shop keeps them", async () => {
    mockAskConfirm.mockResolvedValue(false);
    await render(<AlertsScreen />);
    await screen.findByText(offer.title);

    fireEvent.press(screen.getByText("Clear notifications"));

    await waitFor(() => expect(mockAskConfirm).toHaveBeenCalled());
    expect(mockAskConfirm).toHaveBeenCalledWith({
      question: "Clear all notifications?",
      consequence:
        "They go for good, and GRIDGO will not send them again. The jobs they are about are not affected — you can still open them from Jobs.",
      confirmLabel: "Clear notifications",
      cancelLabel: "Keep them",
      destructive: true,
    });
    expect(api.deleteNotification).not.toHaveBeenCalled();
    expect(screen.getByText(offer.title)).toBeTruthy();
  });

  it("deletes every alert on screen after the shop confirms", async () => {
    mockAskConfirm.mockResolvedValue(true);
    await render(<AlertsScreen />);
    await screen.findByText(offer.title);

    fireEvent.press(screen.getByText("Clear notifications"));

    await waitFor(() => expect(api.deleteNotification).toHaveBeenCalledWith("ntf_1"));
    expect(await screen.findByText("Nothing to catch up on")).toBeTruthy();
    expect(screen.queryByText("Clear notifications")).toBeNull();
    expect(screen.queryByText(offer.title)).toBeNull();
  });
});


it("updates the visible inbox from a silent notification event without navigation", async () => {
  api.listNotifications.mockResolvedValue([]);
  api.listJobs.mockResolvedValue([]);
  await render(<AlertsScreen />);
  await waitFor(() => expect(api.listNotifications).toHaveBeenCalled());
  const incoming = { id:"ntf_live", userId:"owner", title:"Live decision arrived", body:"Open your account", read:false, at:"2026-09-08T00:00:00Z" };
  api.listNotifications.mockResolvedValue([incoming]);
  await act(async () => { invalidate("notifications"); });
  expect(await screen.findByText("Live decision arrived")).toBeTruthy();
});

it("opens the job from a pickup-issue notice, in the shop's words, even before the job list has it", async () => {
  const { router } = jest.requireMock("expo-router") as { router: { push: jest.Mock } };
  router.push.mockClear();
  useAlertsStore.setState({ dismissed: [], deleted: [], unreadCount: 0, localOnly: false });
  api.listNotifications.mockResolvedValue([{
    id: "ntf_pickup",
    userId: "user_supplier",
    type: "shop_pickup_issue_changed",
    orderId: "ord_blocked",
    title: "Fix the failed pickup check before handoff",
    body: "quantity_match: One tarp missing. Fix these items with Operations before the rider repeats the checks and count.",
    read: false,
    at: "2026-09-27T06:14:00.000Z",
  }]);
  api.listJobs.mockResolvedValue([]);

  await render(<AlertsScreen />);

  const body = await screen.findByText(/Did not pass: count against the order\. The rider wrote: “One tarp missing\.”/);
  expect(screen.queryByText(/quantity_match/)).toBeNull();
  fireEvent.press(body);
  await waitFor(() => expect(router.push).toHaveBeenCalled());
  expect(JSON.stringify(router.push.mock.calls[0][0])).toContain("ord_blocked");
});

it("rewrites a refund notice for the shop and opens its job", async () => {
  useAlertsStore.setState({ dismissed: [], deleted: [], unreadCount: 0, localOnly: false });
  const { router } = jest.requireMock("expo-router") as { router: { push: jest.Mock } };
  router.push.mockClear();
  api.listNotifications.mockResolvedValue([{
    id: "ntf_refund",
    userId: "user_supplier",
    type: "refund_attempt",
    orderId: "ord_refunded",
    title: "Client refund",
    body: "A manual refund payment is reserved.",
    read: false,
    at: "2026-09-28T04:25:00.000Z",
  }]);
  api.listJobs.mockResolvedValue([]);

  await render(<AlertsScreen />);

  expect(await screen.findByText("Client refund update")).toBeTruthy();
  const body = screen.getByText("Operations is handling the client's side of the refund. Nothing changes for your shop.");
  expect(screen.queryByText(/reserved/)).toBeNull();
  fireEvent.press(body);
  await waitFor(() => expect(router.push).toHaveBeenCalled());
  expect(JSON.stringify(router.push.mock.calls[0][0])).toContain("ord_refunded");
});

it("opens the sample job from a sample decision, with the client's reason", async () => {
  useAlertsStore.setState({ dismissed: [], deleted: [], unreadCount: 0, localOnly: false });
  const { router } = jest.requireMock("expo-router") as { router: { push: jest.Mock } };
  router.push.mockClear();
  api.listNotifications.mockResolvedValue([{
    id: "ntf_sample",
    userId: "user_supplier",
    type: "shop_sample_rejected",
    orderId: "ord_sample",
    title: "Sample rejected",
    body: "Open GRIDGO to see the client's decision on the sample.",
    read: false,
    at: "2026-11-02T04:25:00.000Z",
  }]);
  api.listJobs.mockResolvedValue([{
    id: "ord_sample", clientId: "c", supplierId: "s", riderId: null, state: "delivered", productId: "p",
    title: "Business cards", quantity: 1, size: "", material: "", deadline: null, address: "", zone: "",
    totalMinor: 0, deliveryFeeMinor: 0, paymentMethod: null, paymentStatus: "paid", promisedDate: null,
    artworkName: null, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-02T00:00:00Z", timeline: [],
    orderTags: ["sample"],
    sampleDecision: { decision: "rejected", reason: "Too dark", next: "resample" },
  }]);

  await render(<AlertsScreen />);

  expect(await screen.findByText("Sample not approved")).toBeTruthy();
  expect(screen.queryByText(/Open GRIDGO to see/)).toBeNull();
  expect(await screen.findByText("Reason: “Too dark”")).toBeTruthy();
  fireEvent.press(screen.getByText("The client turned down your sample. Open the job to read why."));
  await waitFor(() => expect(router.push).toHaveBeenCalled());
  expect(JSON.stringify(router.push.mock.calls[0][0])).toContain("ord_sample");
});

it("opens an approved sample's job even before the job list has it", async () => {
  useAlertsStore.setState({ dismissed: [], deleted: [], unreadCount: 0, localOnly: false });
  const { router } = jest.requireMock("expo-router") as { router: { push: jest.Mock } };
  router.push.mockClear();
  api.listNotifications.mockResolvedValue([{
    id: "ntf_sample_ok",
    userId: "user_supplier",
    type: "shop_sample_approved",
    orderId: "ord_sample_done",
    title: "Sample approved",
    body: "Open GRIDGO to see the client's decision on the sample.",
    read: false,
    at: "2026-11-02T04:25:00.000Z",
  }]);
  api.listJobs.mockResolvedValue([]);

  await render(<AlertsScreen />);

  fireEvent.press(await screen.findByText(/approved your sample/));
  await waitFor(() => expect(router.push).toHaveBeenCalled());
  expect(JSON.stringify(router.push.mock.calls[0][0])).toContain("ord_sample_done");
});

describe("Alerts screen — app updates", () => {
  beforeEach(() => {
    api.listNotifications.mockReset();
    api.listJobs.mockReset();
    api.listNotifications.mockResolvedValue([offer]);
    api.listJobs.mockResolvedValue([]);
    useAlertsStore.setState({ dismissed: [], deleted: [], unreadCount: 0, localOnly: false });
  });

  afterEach(() => {
    useAppUpdate.setState({ installed: null, latest: null, updatedNotice: null });
  });

  it("puts a newer version and its What's new above the job notices", async () => {
    useAppUpdate.setState({
      installed: { versionCode: 84, versionName: "1.0.84" },
      latest: {
        versionCode: 90,
        versionName: "1.0.90",
        publishedAt: null,
        apkBytes: null,
        whatsNew: ["A guided tour for new shops"],
      },
    });
    await render(<AlertsScreen />);

    expect(await screen.findByText("New job offered")).toBeTruthy();
    expect(screen.getByText("Version 1.0.90 is ready")).toBeTruthy();
    expect(screen.getByText("What's new in 1.0.90")).toBeTruthy();
    expect(screen.getByText("A guided tour for new shops")).toBeTruthy();
  });

  it("shows no update card on a phone that is current", async () => {
    await render(<AlertsScreen />);
    expect(await screen.findByText("New job offered")).toBeTruthy();
    expect(screen.queryByTestId("app-update-notices")).toBeNull();
  });
});

it("says a take-down is GRIDGO's, with the reason, and opens that listing", async () => {
  useAlertsStore.setState({ dismissed: [], deleted: [], unreadCount: 0, localOnly: false });
  const { router } = jest.requireMock("expo-router") as { router: { push: jest.Mock } };
  router.push.mockClear();
  api.listNotifications.mockResolvedValue([{
    id: "ntf_takedown",
    userId: "user_supplier",
    type: "listing_suspended",
    catalogItemId: "sci_taken",
    title: "A listing was taken down",
    body: "The sample carries a shop logo",
    read: false,
    at: "2026-10-05T13:55:00.000Z",
  }]);
  api.listJobs.mockResolvedValue([]);

  await render(<AlertsScreen />);

  const title = await screen.findByText("Taken down by GRIDGO");
  expect(
    screen.getByText("Reason: The sample carries a shop logo. Only GRIDGO can put it back on the board."),
  ).toBeTruthy();
  fireEvent.press(title);
  await waitFor(() => expect(router.push).toHaveBeenCalledWith({
    pathname: "/shop/[id]",
    params: { id: "sci_taken" },
  }));
});

it("opens the board from a review decision that names no listing", async () => {
  useAlertsStore.setState({ dismissed: [], deleted: [], unreadCount: 0, localOnly: false });
  const { router } = jest.requireMock("expo-router") as { router: { push: jest.Mock } };
  router.push.mockClear();
  api.listNotifications.mockResolvedValue([{
    id: "ntf_review",
    userId: "user_supplier",
    type: "catalog_review_decided",
    title: "Listing review updated",
    body: "Photo has a watermark",
    read: false,
    at: "2026-10-05T14:00:00.000Z",
  }]);
  api.listJobs.mockResolvedValue([]);

  await render(<AlertsScreen />);

  fireEvent.press(await screen.findByText("Operations asked for changes"));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/catalogues"));
});

it("opens the exact Operations thread an inbox message names, and chat history when it names none", async () => {
  // The inbox row carries `threadId`; the push does not (gridgo-client#231).
  const thread = "0b9a1f2c-3d4e-4f5a-8b6c-7d8e9f0a1b2c";
  useAlertsStore.setState({ dismissed: [], deleted: [], unreadCount: 0, localOnly: false });
  const { router } = jest.requireMock("expo-router") as { router: { push: jest.Mock } };
  router.push.mockClear();
  api.listNotifications.mockResolvedValue([
    {
      id: "ntf_support",
      userId: "user_supplier",
      type: "support_message",
      threadId: thread,
      title: "Message from Operations",
      body: "Operations replied to your message.",
      read: false,
      at: "2026-10-14T01:00:00.000Z",
    },
    {
      id: "ntf_support_old",
      userId: "user_supplier",
      type: "support_message",
      title: "Older message from Operations",
      body: "Operations replied to your message.",
      read: true,
      at: "2026-10-13T01:00:00.000Z",
    },
  ]);
  api.listJobs.mockResolvedValue([]);

  await render(<AlertsScreen />);

  fireEvent.press(await screen.findByText("Message from Operations"));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: "/chat/[thread]", params: { thread } }));
  fireEvent.press(screen.getByText("Older message from Operations"));
  await waitFor(() => expect(router.push).toHaveBeenLastCalledWith("/chat"));
});

it("opens TestFlight from an inbox release notice on an iPhone, and does not list the APK notice", async () => {
  // The jest preset runs as iOS, so this install reports `ios`.
  const { Linking } = jest.requireActual<typeof import("react-native")>("react-native");
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  useAlertsStore.setState({ dismissed: [], deleted: [], unreadCount: 0, localOnly: false });
  api.listNotifications.mockResolvedValue([
    {
      id: "ntf_ios",
      userId: "user_supplier",
      type: "announcement",
      releaseChannel: "ios",
      storeTarget: "testflight",
      title: "GRIDGO Supplier 1.0.123 is in TestFlight",
      body: "Update in TestFlight for the latest fixes and features.",
      read: false,
      at: "2026-10-16T01:00:00.000Z",
    },
    {
      id: "ntf_apk",
      userId: "user_supplier",
      type: "announcement",
      releaseChannel: "apk",
      storeTarget: "apk_download",
      title: "GRIDGO Supplier 1.0.122 is ready",
      body: "Update now for the latest fixes and features.",
      read: true,
      at: "2026-10-15T01:00:00.000Z",
    },
  ]);
  api.listJobs.mockResolvedValue([]);

  await render(<AlertsScreen />);

  fireEvent.press(await screen.findByText("GRIDGO Supplier 1.0.123 is in TestFlight"));
  // Another channel's notice is hidden here, never deleted (`belongsToInstall`).
  expect(screen.queryByText("GRIDGO Supplier 1.0.122 is ready")).toBeNull();
  await waitFor(() => expect(open).toHaveBeenCalledWith("itms-beta://"));
  expect(open).toHaveBeenCalledTimes(1);
  open.mockRestore();
});

it("routes printer_demand v3 alerts to Clients waiting and keeps older demand alerts on Open for a while?", async () => {
  useAlertsStore.setState({ dismissed: [], deleted: [], unreadCount: 0, localOnly: false });
  const { router } = jest.requireMock("expo-router") as { router: { push: jest.Mock } };
  router.push.mockClear();
  api.listNotifications.mockResolvedValue([
    {
      id: "ntf_cw_v3",
      userId: "user_supplier",
      type: "printer_demand",
      demandVersion: 3,
      title: "3 clients near you want to print now",
      body: "You're closed. 12 pages B&W, 2 A1 plans and 1 page colour. Nearest is 400 m away.",
      read: false,
      at: "2026-12-12T04:00:00.000Z",
    },
    {
      id: "ntf_cw_v2",
      userId: "user_supplier",
      type: "printer_demand",
      demandVersion: 2,
      title: "Jobs waiting while you are closed",
      body: "A client nearby is looking for printing. Open Jobs to choose your availability.",
      read: true,
      at: "2026-12-11T04:00:00.000Z",
    },
  ]);
  api.listJobs.mockResolvedValue([]);

  await render(<AlertsScreen />);

  fireEvent.press(await screen.findByText("3 clients near you want to print now"));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/clients-waiting"));

  fireEvent.press(screen.getByText("Jobs waiting while you are closed"));
  await waitFor(() => expect(router.push).toHaveBeenLastCalledWith("/open-for-a-while"));
});

it("routes a clients_waiting_recap alert row to Clients waiting", async () => {
  useAlertsStore.setState({ dismissed: [], deleted: [], unreadCount: 0, localOnly: false });
  const { router } = jest.requireMock("expo-router") as { router: { push: jest.Mock } };
  router.push.mockClear();
  api.listNotifications.mockResolvedValue([
    {
      id: "ntf_recap",
      userId: "user_supplier",
      type: "clients_waiting_recap",
      title: "You missed 5 clients yesterday",
      body: "They looked for prints near you while you were closed. Turn on Open for a while next time.",
      read: false,
      at: "2026-12-12T23:00:00.000Z",
    },
  ]);
  api.listJobs.mockResolvedValue([]);

  await render(<AlertsScreen />);

  fireEvent.press(await screen.findByText("You missed 5 clients yesterday"));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/clients-waiting"));
});
