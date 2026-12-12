import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
}));

jest.mock("@/store/push", () => ({
  ...jest.requireActual("@/store/push"),
  openNotificationSettings: jest.fn(async () => undefined),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getSettings: jest.fn(),
  getShopStatus: jest.fn(),
  updateShopStatus: jest.fn(),
  getShopHours: jest.fn(),
  listCatalogItems: jest.fn(),
}));

import { router } from "expo-router";

import ShopStatusSheet from "@/app/shop-status";
import { openNotificationSettings, usePush } from "@/store/push";
import { getSettings, getShopHours, getShopStatus, listCatalogItems, updateShopStatus } from "@/lib/api";
import { useExpressReach } from "@/store/expressReach";
import { useSession } from "@/store/session";
import { useShopStatus } from "@/store/shopStatus";

function body(version: number, overrides: Record<string, unknown> = {}) {
  return {
    version,
    hours: { version, schedule: { week: [], closures: [] }, temporarilyClosed: false },
    todayHours: [{ opensMinute: 480, closesMinute: 1080 }],
    isOpenNow: true,
    nextOpeningAt: null,
    expressEnabled: true,
    nightJobs: "off",
    nightWindow: null,
    printerDemandPings: false,
    pausedUntil: null,
    ...overrides,
  };
}

const owner = {
  id: "u1",
  email: "owner@example.test",
  name: "Owner",
  role: "supplier" as const,
  supplierName: "Test shop",
  verificationStatus: "approved" as const,
};

describe("the shop status sheet", () => {
  let view: Awaited<ReturnType<typeof render>> | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    useShopStatus.getState().reset();
    useExpressReach.getState().reset();
    (listCatalogItems as jest.Mock).mockResolvedValue({ items: [], total: 0 });
    (getSettings as jest.Mock).mockResolvedValue({
      shopMoney: { demandAlertsPerDay: 3, demandRadiusMeters: 5000 },
    });
    (getShopStatus as jest.Mock).mockResolvedValue(body(2));
    (getShopHours as jest.Mock).mockResolvedValue({ hours: body(2).hours });
    useSession.setState({ user: owner });
  });

  afterEach(async () => {
    await view?.unmount();
    view = undefined;
    useSession.setState({ user: null });
  });

  it("switches Express off at once and says it took", async () => {
    (updateShopStatus as jest.Mock).mockResolvedValue(body(3, { expressEnabled: false }));
    view = await render(<ShopStatusSheet />);

    await fireEvent.press(await screen.findByRole("switch", { name: "Express jobs" }));

    expect(updateShopStatus).toHaveBeenCalledWith(2, { expressEnabled: false });
    expect(await screen.findByText(/Express is off/)).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Express jobs" }).props.accessibilityState.checked).toBe(false);
  });

  it("says when Ping me is on but this phone has notifications off (UX review S-12)", async () => {
    usePush.setState({ supported: true, permission: "undetermined" });
    (getShopStatus as jest.Mock).mockResolvedValue(body(2, { printerDemandPings: true }));
    view = await render(<ShopStatusSheet />);

    expect(await screen.findByText("Notifications are off on this phone")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Turn on notifications on this phone" }));
    expect(router.replace).toHaveBeenCalledWith("/push-prompt");
  });

  it("sends a blocked phone to its own settings instead", async () => {
    usePush.setState({ supported: true, permission: "blocked" });
    (getShopStatus as jest.Mock).mockResolvedValue(body(2, { printerDemandPings: true }));
    view = await render(<ShopStatusSheet />);

    await fireEvent.press(await screen.findByRole("button", { name: "Turn on notifications on this phone" }));
    expect(openNotificationSettings).toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("says so when notifications are allowed but GRIDGO's channel is off, and opens that channel (PR review 04)", async () => {
    const openChannelSettings = jest.fn(async () => {});
    usePush.setState({ supported: true, permission: "granted", channel: "off", openChannelSettings });
    (getShopStatus as jest.Mock).mockResolvedValue(body(2, { printerDemandPings: true }));
    view = await render(<ShopStatusSheet />);

    expect(await screen.findByText("GRIDGO notifications are off on this phone")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Turn on notifications on this phone" }));
    expect(openChannelSettings).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
    usePush.setState({ channel: "unknown" });
  });

  it("says nothing about notifications when they are on, or when Ping me is off", async () => {
    usePush.setState({ supported: true, permission: "granted" });
    (getShopStatus as jest.Mock).mockResolvedValue(body(2, { printerDemandPings: true }));
    view = await render(<ShopStatusSheet />);
    await screen.findByRole("switch", { name: "Express jobs" });
    expect(screen.queryByTestId("pings-off-note")).toBeNull();
    await view.unmount();

    usePush.setState({ supported: true, permission: "undetermined" });
    (getShopStatus as jest.Mock).mockResolvedValue(body(2, { printerDemandPings: false }));
    useShopStatus.getState().reset();
    view = await render(<ShopStatusSheet />);
    await screen.findByRole("switch", { name: "Express jobs" });
    expect(screen.queryByTestId("pings-off-note")).toBeNull();
  });

  it("says Express reaches nobody while no product takes it, with the one fix (UX review S-02)", async () => {
    (listCatalogItems as jest.Mock).mockResolvedValue({
      items: [
        {
          id: "sci_docs",
          supplierServiceId: "svc_1",
          name: "Document printing",
          subcategoryCode: "document_printing",
          pricingUnit: "per_page",
          basePriceMinor: 300,
          printLayouts: ["fit_to_paper"],
          express: false,
          version: 1,
        },
      ],
      total: 1,
    });
    view = await render(<ShopStatusSheet />);

    expect(await screen.findByText("No product takes Express yet")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Take Express on Document printing" }));
    expect(router.replace).toHaveBeenCalledWith({
      pathname: "/shop/[id]",
      params: { id: "sci_docs", full: "1", focus: "express" },
    });
  });

  it("offers the live product over a hidden one, and never says clients can send Express while none can (PR review 01)", async () => {
    const docsItem = (id: string, name: string, active: boolean) => ({
      id,
      supplierServiceId: "svc_1",
      name,
      subcategoryCode: "document_printing",
      pricingUnit: "per_page",
      basePriceMinor: 300,
      printLayouts: ["fit_to_paper"],
      express: false,
      active,
      version: 1,
    });
    (listCatalogItems as jest.Mock).mockResolvedValue({
      items: [docsItem("sci_hidden", "Hidden docs", false), docsItem("sci_live", "Live docs", true)],
      total: 2,
    });
    (getShopStatus as jest.Mock).mockResolvedValue(body(2, { expressEnabled: false }));
    (updateShopStatus as jest.Mock).mockResolvedValue(body(3, { expressEnabled: true }));
    view = await render(<ShopStatusSheet />);
    await waitFor(() => expect(listCatalogItems).toHaveBeenCalled());

    await fireEvent.press(await screen.findByRole("switch", { name: "Express jobs" }));

    expect(await screen.findByText(/Express is on, but no product takes it yet/)).toBeTruthy();
    expect(screen.queryByText(/Clients can send you Express documents/)).toBeNull();
    await fireEvent.press(await screen.findByRole("button", { name: "Take Express on Live docs" }));
    expect(router.replace).toHaveBeenCalledWith({
      pathname: "/shop/[id]",
      params: { id: "sci_live", full: "1", focus: "express" },
    });
  });

  it("promises nothing past the switch when Express saves before the products are read (PR re-check 01)", async () => {
    let answerProducts: (value: unknown) => void = () => undefined;
    (listCatalogItems as jest.Mock).mockImplementation(() => new Promise((resolve) => (answerProducts = resolve)));
    (getShopStatus as jest.Mock).mockResolvedValue(body(2, { expressEnabled: false }));
    (updateShopStatus as jest.Mock).mockResolvedValue(body(3, { expressEnabled: true }));
    view = await render(<ShopStatusSheet />);

    await fireEvent.press(await screen.findByRole("switch", { name: "Express jobs" }));
    expect(await screen.findByText("Express is on.")).toBeTruthy();
    expect(screen.queryByText(/Clients can send you Express documents/)).toBeNull();

    // The read lands after the save: the notice explains, and nothing above it contradicts it.
    await act(async () =>
      answerProducts({
        items: [
          {
            id: "sci_docs",
            supplierServiceId: "svc_1",
            name: "Document printing",
            subcategoryCode: "document_printing",
            pricingUnit: "per_page",
            basePriceMinor: 300,
            printLayouts: ["fit_to_paper"],
            express: false,
            version: 1,
          },
        ],
        total: 1,
      }),
    );
    expect(await screen.findByText("No product takes Express yet")).toBeTruthy();
    expect(screen.queryByText(/Clients can send you Express documents/)).toBeNull();
  });

  it("says clients can send Express once a product is known to take it", async () => {
    (listCatalogItems as jest.Mock).mockResolvedValue({
      items: [
        {
          id: "sci_docs",
          supplierServiceId: "svc_1",
          name: "Document printing",
          subcategoryCode: "document_printing",
          pricingUnit: "per_page",
          basePriceMinor: 300,
          printLayouts: ["fit_to_paper"],
          express: true,
          version: 1,
        },
      ],
      total: 1,
    });
    (getShopStatus as jest.Mock).mockResolvedValue(body(2, { expressEnabled: false }));
    (updateShopStatus as jest.Mock).mockResolvedValue(body(3, { expressEnabled: true }));
    view = await render(<ShopStatusSheet />);
    await waitFor(() => expect(useExpressReach.getState().reach.kind).toBe("taking"));

    await fireEvent.press(await screen.findByRole("switch", { name: "Express jobs" }));
    expect(await screen.findByText(/Clients can send you Express documents/)).toBeTruthy();
  });

  it("says nothing extra while a product takes Express", async () => {
    (listCatalogItems as jest.Mock).mockResolvedValue({
      items: [
        {
          id: "sci_docs",
          supplierServiceId: "svc_1",
          name: "Document printing",
          subcategoryCode: "document_printing",
          pricingUnit: "per_page",
          basePriceMinor: 300,
          printLayouts: ["fit_to_paper"],
          express: true,
          version: 1,
        },
      ],
      total: 1,
    });
    view = await render(<ShopStatusSheet />);
    await screen.findByRole("switch", { name: "Express jobs" });
    await waitFor(() => expect(listCatalogItems).toHaveBeenCalled());
    expect(screen.queryByTestId("express-no-product")).toBeNull();
  });

  it("sets night jobs until 11 PM from the segmented choice", async () => {
    (updateShopStatus as jest.Mock).mockResolvedValue(body(3, { nightJobs: "until_23" }));
    view = await render(<ShopStatusSheet />);

    await fireEvent.press(await screen.findByText("11 PM"));

    expect(updateShopStatus).toHaveBeenCalledWith(2, { nightJobs: "until_23" });
    expect(await screen.findByText(/until 11 PM, after your closing time/)).toBeTruthy();
  });

  it("opts in to Clients waiting alerts", async () => {
    (updateShopStatus as jest.Mock).mockResolvedValue(body(3, { printerDemandPings: true }));
    view = await render(<ShopStatusSheet />);

    await fireEvent.press(await screen.findByRole("switch", { name: "Tell me when clients are waiting" }));

    expect(updateShopStatus).toHaveBeenCalledWith(2, { printerDemandPings: true });
  });

  it("pauses for an hour, then offers Resume now", async () => {
    const until = new Date(Date.now() + 3600_000).toISOString();
    (updateShopStatus as jest.Mock)
      .mockResolvedValueOnce(body(3, { pausedUntil: until, isOpenNow: false }))
      .mockResolvedValueOnce(body(4));
    view = await render(<ShopStatusSheet />);

    await fireEvent.press(await screen.findByLabelText("Pause for 1 hour"));
    expect(updateShopStatus).toHaveBeenCalledWith(2, { pause: "one_hour" });
    expect(await screen.findByText(/Paused for 1 hour/)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Resume now"));
    expect(updateShopStatus).toHaveBeenLastCalledWith(3, { pause: null });
    expect(await screen.findByText(/taking jobs again/)).toBeTruthy();
  });

  it("reloads and asks again when another phone changed the shop first", async () => {
    const { ApiError } = jest.requireActual("@/lib/api");
    (updateShopStatus as jest.Mock).mockRejectedValue(new ApiError(409, { error: "shop_profile_stale" }));
    (getShopStatus as jest.Mock).mockResolvedValueOnce(body(2)).mockResolvedValueOnce(body(7, { expressEnabled: false }));
    view = await render(<ShopStatusSheet />);

    await fireEvent.press(await screen.findByRole("switch", { name: "Express jobs" }));

    expect(await screen.findByText(/changed on another screen or phone/)).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "Express jobs" }).props.accessibilityState.checked).toBe(false),
    );
  });

  it("shows Staff the status with notification settings as plain read-only lines, never faded switches", async () => {
    useSession.setState({ user: { ...owner, shopRole: "staff" } as typeof owner });
    (getShopStatus as jest.Mock).mockResolvedValue(
      body(2, { printerDemandPings: true, clientsWaitingNight: true, nightKnocks: false }),
    );
    view = await render(<ShopStatusSheet />);

    expect(await screen.findByText("Only the shop owner can change these.")).toBeTruthy();
    const express = screen.getByRole("switch", { name: "Express jobs" });
    expect(express.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(express);
    expect(updateShopStatus).not.toHaveBeenCalled();

    // Notification switches render as plain lines, never switch controls.
    expect(screen.queryByRole("switch", { name: "Tell me when clients are waiting" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Night pings" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Night knocks" })).toBeNull();
    expect(screen.getByTestId("notification-readonly-clients-waiting").props.accessibilityLabel).toBe(
      "Tell me when clients are waiting: On",
    );
    expect(screen.getByTestId("notification-readonly-night-pings").props.accessibilityLabel).toBe("Night pings: On");
    expect(screen.getByTestId("notification-readonly-night-knocks").props.accessibilityLabel).toBe("Night knocks: Off");
  });

  it("shows Screen 7's Closed now row, all notification switches on by default, and the settings-driven note", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-12-06T03:02:00.000Z"));
    try {
      (getShopStatus as jest.Mock).mockResolvedValue(
        body(4, {
          isOpenNow: false,
          nextOpeningAt: "2026-12-07T00:00:00.000Z",
          printerDemandPings: true,
          clientsWaitingNight: true,
          nightKnocks: true,
        }),
      );
      view = await render(<ShopStatusSheet />);

      expect(await screen.findByText("Closed now")).toBeTruthy();
      expect(screen.getByText("Opens Mon 8:00 AM")).toBeTruthy();
      expect(screen.getByText("NOTIFICATIONS")).toBeTruthy();

      expect(screen.getByRole("switch", { name: "Tell me when clients are waiting" }).props.accessibilityState.checked).toBe(true);
      expect(screen.getByRole("switch", { name: "Night pings" }).props.accessibilityState.checked).toBe(true);
      expect(screen.getByText("Clients waiting after 9 PM.")).toBeTruthy();
      expect(screen.getByRole("switch", { name: "Night knocks" }).props.accessibilityState.checked).toBe(true);
      expect(screen.getByText("Clients can knock after 9 PM.")).toBeTruthy();

      expect(
        await screen.findByText(
          "At most 3 pings a day, only for clients within 5 km. Turning this off means you won't know when clients are waiting.",
        ),
      ).toBeTruthy();
      expect(screen.queryByText(/At night, at most 3 a night/i)).toBeNull();

      // F2: the Clients waiting note sits before Night knocks, never under Night knocks.
      const tree = JSON.stringify(view.toJSON());
      expect(tree.indexOf("Turning this off means you won't know when clients are waiting.")).toBeLessThan(
        tree.indexOf("Night knocks"),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it("reads the daily alert limit and radius from server settings, never hard-coded", async () => {
    (getSettings as jest.Mock).mockResolvedValue({
      shopMoney: { demandAlertsPerDay: 5, demandRadiusMeters: 2500 },
    });
    (getShopStatus as jest.Mock).mockResolvedValue(body(2, { printerDemandPings: true }));
    view = await render(<ShopStatusSheet />);

    expect(
      await screen.findByText(
        "At most 5 pings a day, only for clients within 2.5 km. Turning this off means you won't know when clients are waiting.",
      ),
    ).toBeTruthy();
  });

  it("turns each notification switch off with only its own changed field and latest version, and shows Night pings read-only when main switch is off", async () => {
    (getShopStatus as jest.Mock).mockResolvedValue(
      body(4, { printerDemandPings: true, clientsWaitingNight: true, nightKnocks: true }),
    );
    (updateShopStatus as jest.Mock)
      .mockResolvedValueOnce(body(5, { printerDemandPings: true, clientsWaitingNight: false, nightKnocks: true }))
      .mockResolvedValueOnce(body(6, { printerDemandPings: true, clientsWaitingNight: false, nightKnocks: false }))
      .mockResolvedValueOnce(body(7, { printerDemandPings: false, clientsWaitingNight: false, nightKnocks: false }));
    view = await render(<ShopStatusSheet />);

    await fireEvent.press(await screen.findByRole("switch", { name: "Night pings" }));
    expect(updateShopStatus).toHaveBeenNthCalledWith(1, 4, { clientsWaitingNight: false });
    expect(screen.getByRole("switch", { name: "Night pings" }).props.accessibilityState.checked).toBe(false);

    await fireEvent.press(screen.getByRole("switch", { name: "Night knocks" }));
    expect(updateShopStatus).toHaveBeenNthCalledWith(2, 5, { nightKnocks: false });
    expect(screen.getByRole("switch", { name: "Night knocks" }).props.accessibilityState.checked).toBe(false);

    await fireEvent.press(screen.getByRole("switch", { name: "Tell me when clients are waiting" }));
    expect(updateShopStatus).toHaveBeenNthCalledWith(3, 6, { printerDemandPings: false });
    expect(screen.getByRole("switch", { name: "Tell me when clients are waiting" }).props.accessibilityState.checked).toBe(false);
    // F4: Night pings becomes plain read-only text while the main switch is off; Night knocks stays independent.
    expect(screen.queryByRole("switch", { name: "Night pings" })).toBeNull();
    expect(screen.getByTestId("notification-readonly-night-pings").props.accessibilityLabel).toBe("Night pings: Off");
    expect(screen.getByText("Off while Clients waiting alerts are off.")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Night knocks" })).toBeTruthy();
  });

  it("hides Night pings and Night knocks when the server omits them (older server or switches off)", async () => {
    (getShopStatus as jest.Mock).mockResolvedValue(body(2, { printerDemandPings: true }));
    view = await render(<ShopStatusSheet />);

    expect(await screen.findByRole("switch", { name: "Tell me when clients are waiting" })).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "Night pings" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Night knocks" })).toBeNull();
  });

  it("reloads and shows the fresh value with a plain line on a notification version conflict", async () => {
    const { ApiError } = jest.requireActual("@/lib/api");
    (getShopStatus as jest.Mock)
      .mockResolvedValueOnce(body(4, { printerDemandPings: true, clientsWaitingNight: true, nightKnocks: true }))
      .mockResolvedValueOnce(body(9, { printerDemandPings: true, clientsWaitingNight: false, nightKnocks: true }));
    (updateShopStatus as jest.Mock).mockRejectedValueOnce(new ApiError(409, { error: "shop_profile_stale" }));
    view = await render(<ShopStatusSheet />);

    await fireEvent.press(await screen.findByRole("switch", { name: "Night pings" }));

    expect(await screen.findByTestId("shop-status-feedback")).toBeTruthy();
    expect(screen.getByText(/changed on another screen or phone/)).toBeTruthy();
    expect(screen.queryByTestId("shop-status-save-error")).toBeNull();
    expect(screen.getByRole("switch", { name: "Night pings" }).props.accessibilityState.checked).toBe(false);
  });

  it("puts the switch back and offers Retry when a notification save fails", async () => {
    (getShopStatus as jest.Mock).mockResolvedValue(
      body(4, { printerDemandPings: true, clientsWaitingNight: true, nightKnocks: true }),
    );
    (updateShopStatus as jest.Mock)
      .mockRejectedValueOnce(new Error("Network request failed"))
      .mockResolvedValueOnce(body(5, { printerDemandPings: true, clientsWaitingNight: true, nightKnocks: false }));
    view = await render(<ShopStatusSheet />);

    await fireEvent.press(await screen.findByRole("switch", { name: "Night knocks" }));

    expect(await screen.findByTestId("shop-status-save-error")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Night knocks" }).props.accessibilityState.checked).toBe(true);

    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));

    expect(updateShopStatus).toHaveBeenCalledTimes(2);
    expect(updateShopStatus).toHaveBeenLastCalledWith(4, { nightKnocks: false });
    expect(await screen.findByText(/Night knocks are off/)).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Night knocks" }).props.accessibilityState.checked).toBe(false);
    expect(screen.queryByTestId("shop-status-save-error")).toBeNull();
  });
});
