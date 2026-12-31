import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import ShopSetupRoute from "@/app/shop-setup";
import { ShopSetupCard } from "@/components/home/ShopSetupCard";
import * as api from "@/lib/api";
import { invalidate } from "@/lib/live";
import { canOfferSetup, readShopSetup, SETUP_KEYS, setupHref, waitingJob, type ShopSetup } from "@/lib/shopSetup";
import { useExpressAlert } from "@/store/expressAlert";
import { useHomePrinter } from "@/store/homePrinter";
import { useToasts } from "@/store/toasts";
import { useSession } from "@/store/session";
import { closeSetupNudge, useSetupNudge } from "@/store/setupNudge";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: (callback: () => void) => jest.requireActual<typeof import("react")>("react").useEffect(callback, [callback]),
}));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0, top: 0 }) }));
jest.mock("@/store/sheets", () => ({ afterNativePresentation: async () => {} }));

function status(done: boolean[]): ShopSetup {
  const steps = SETUP_KEYS.map((key, i) => ({ key, done: done[i] }));
  const first = done.indexOf(false);
  return {
    shopId: "shop", steps, completed: done.filter(Boolean).length, total: 4, complete: first < 0,
    current: steps[first]?.key ?? null, currentNumber: first < 0 ? null : first + 1,
    jobWaiting: false, show: first >= 0, snoozedUntil: null,
  };
}

const prices = status([true, false, false, false]);
const owner: api.User = {
  id: "shop", role: "supplier", email: "", name: "", verificationStatus: "approved",
  designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } },
};
beforeEach(() => {
  useSession.getState().adoptClerkUser(owner);
  useHomePrinter.setState({ home: false, error: null });
  jest.spyOn(api, "getShopSetup").mockResolvedValue({ setup: prices });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  closeSetupNudge();
  useToasts.getState().clear();
  useExpressAlert.getState().reset();
  useSession.getState().clearClerkIdentity();
});

function open(setup: ShopSetup) {
  jest.mocked(api.getShopSetup).mockResolvedValue({ setup });
  useSetupNudge.setState({ sheetOpen: true, checklist: { setup, manual: false, onMarket: false } });
}

it("accepts all sixteen completion patterns in order and refuses mismatches or a different shop", () => {
  for (let mask = 0; mask < 16; mask++) {
    const setup = status(SETUP_KEYS.map((_, i) => Boolean(mask & (1 << i))));
    expect(readShopSetup({ setup }, "shop")).toEqual(setup);
    expect(canOfferSetup(setup, false)).toBe(mask !== 15);
    expect(canOfferSetup(setup, true, true)).toBe(false);
  }
  expect(() => readShopSetup({ setup: prices }, "other")).toThrow();
  expect(() => readShopSetup({ setup: { ...prices, current: "photo" } }, "shop")).toThrow();
  expect(() => readShopSetup({ setup: { ...prices, steps: [...prices.steps].reverse() } }, "shop")).toThrow();
  expect(canOfferSetup({ ...prices, jobWaiting: true }, false, true)).toBe(false);
  expect(canOfferSetup({ ...prices, show: false }, false)).toBe(false);
  expect(waitingJob({ state: "supplier_assigned" })).toBe(true);
  expect(waitingJob({ state: "production" })).toBe(false);
  expect(SETUP_KEYS.map((key) => setupHref(key))).toEqual([
    { pathname: "/shop-hours", params: { setup: "1", checklist: "1" } }, "/paper-prices?checklist=1", "/payout-account", "/shop-photos",
  ]);
});

it("keeps setup spacing and the bottom inset together on Android", async () => {
  open(prices);
  await render(<ShopSetupRoute />);
  let scroll = screen.getByText("2 of 4 · shop setup").parent;
  while (scroll && scroll.props.contentContainerStyle == null) scroll = scroll.parent;
  expect(scroll?.props.contentContainerStyle).toMatchObject({
    gap: 12, paddingHorizontal: 20, paddingTop: 24, paddingBottom: expect.any(Number),
  });
  expect(scroll?.props.contentContainerClassName).toBeUndefined();
});

it("replaces the prices sheet with the product picker without completing setup", async () => {
  open(prices);
  await render(<ShopSetupRoute />);
  await fireEvent.press(await screen.findByRole("button", { name: "Add a product" }));
  expect(router.replace).toHaveBeenCalledWith("/preview-products/pick");
  expect(useSetupNudge.getState().sheetOpen).toBe(false);
  expect(useSetupNudge.getState().checklist?.setup.current).toBe("prices");
});

it("waits for setup to confirm there is no incoming work before offering products", async () => {
  open(prices);
  let finish!: () => void;
  jest.mocked(api.getShopSetup).mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ setup: { ...prices, jobWaiting: true, show: false } });
  }));
  await render(<ShopSetupRoute />);
  expect(screen.queryByRole("button", { name: "Add a product" })).toBeNull();
  await act(async () => finish());
  expect(screen.queryByRole("button", { name: "Add a product" })).toBeNull();
  expect(router.back).toHaveBeenCalledTimes(1);
});

it.each<Partial<api.User>>([
  { designPreview: undefined }, { shopRole: "manager" }, { shopRole: "staff" },
  { worker: { pinStaffId: "pin", name: "" } }, { verificationStatus: "rejected" }, { id: "other", shopId: "shop" },
])("withholds the setup product shortcut without both owner permissions %j", async change => {
  useSession.getState().adoptClerkUser({ ...owner, ...change });
  useHomePrinter.setState({ home: false, error: null });
  open(prices);
  await render(<ShopSetupRoute />);
  expect(screen.queryByRole("button", { name: "Add a product" })).toBeNull();
  expect(router.replace).not.toHaveBeenCalledWith("/preview-products/pick");
});

it("can skip recommended prices for payout without marking them done", async () => {
  open(prices);
  await render(<ShopSetupRoute />);
  expect(screen.getByText("2 of 4 · shop setup")).toBeTruthy();
  expect(screen.getByLabelText("Opening hours, done")).toBeTruthy();
  await fireEvent.press(screen.getByText("Next: payout QR"));
  expect(screen.getByLabelText("Your prices, to do")).toBeTruthy();
  expect(screen.getByLabelText("Payout QR, current step")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Add a product" })).toBeNull();
  await fireEvent.press(screen.getByLabelText("Upload QR, 1 min"));
  expect(router.replace).toHaveBeenCalledWith("/payout-account");
});

it("waits for a real snooze confirmation and lets the owner retry a network failure", async () => {
  open(prices);
  const snooze = jest.spyOn(api, "snoozeShopSetup").mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ setup: { ...prices, snoozedUntil: "2027-01-01T16:00:00Z", show: false } });
  await render(<ShopSetupRoute />);
  await fireEvent.press(screen.getByText("Remind me later"));
  expect(await screen.findByText(/Couldn’t save your reminder/)).toBeTruthy();
  expect(router.back).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Remind me later"));
  expect(snooze).toHaveBeenCalledTimes(2);
  expect(router.back).toHaveBeenCalledTimes(1);
});

it("suppresses both automatic and manual presentation during jobs and Express alerts", async () => {
  const card = (busy: boolean) => <ShopSetupCard shopId="shop" jobWaiting={busy} />;
  const view = await render(card(true));
  expect(await screen.findByText("1 of 4 done")).toBeTruthy();
  expect(screen.getByLabelText(/Finish your shop setup/)).toBeDisabled();
  await act(async () => useExpressAlert.setState({ pending: "offer" }));
  await view.rerender(card(false));
  await act(async () => useExpressAlert.setState({ open: "offer", pending: null }));
  expect(router.push).not.toHaveBeenCalled();
  await act(async () => useExpressAlert.setState({ open: null }));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/shop-setup"));
});

it("closes an open sheet if a job arrives", async () => {
  open(prices);
  await render(<ShopSetupRoute />);
  jest.mocked(api.getShopSetup).mockResolvedValue({ setup: { ...prices, show: false, jobWaiting: true } });
  await act(async () => invalidate("jobs"));
  await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
});

it("shows the card during a snooze and reads again at the server deadline", async () => {
  const snoozed = { ...prices, snoozedUntil: new Date(Date.now() + 1200).toISOString(), show: false };
  jest.mocked(api.getShopSetup).mockResolvedValueOnce({ setup: snoozed });
  await render(<ShopSetupCard shopId="shop" jobWaiting={false} />);
  expect(await screen.findByText("1 of 4 done")).toBeTruthy();
  expect(router.push).not.toHaveBeenCalled();
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/shop-setup"), { timeout: 3000 });
});

it("asks for the next missing step after a change and stops when complete", async () => {
  await render(<ShopSetupCard shopId="shop" jobWaiting={false} />);
  await waitFor(() => expect(router.push).toHaveBeenCalledTimes(1));
  closeSetupNudge();
  jest.mocked(api.getShopSetup).mockResolvedValue({ setup: status([true, true, true, false]) });
  await act(async () => invalidate("catalog"));
  await waitFor(() => expect(router.push).toHaveBeenCalledTimes(2));
  expect(useSetupNudge.getState().checklist?.setup.current).toBe("photo");
  closeSetupNudge();
  jest.mocked(api.getShopSetup).mockResolvedValue({ setup: status([true, true, true, true]) });
  await act(async () => invalidate("jobs"));
  await waitFor(() => expect(screen.queryByText("Finish your shop setup")).toBeNull());
  expect(router.push).toHaveBeenCalledTimes(2);
});

it("gives a new order priority even when the snooze response is still in flight", async () => {
  open(prices);
  let finish!: () => void;
  jest.spyOn(api, "snoozeShopSetup").mockImplementation(() => new Promise((resolve) => {
    finish = () => resolve({ setup: { ...prices, show: false, snoozedUntil: "2027-01-01T16:00:00Z" } });
  }));
  await render(<ShopSetupRoute />);
  await fireEvent.press(screen.getByText("Remind me later"));
  jest.mocked(api.getShopSetup).mockResolvedValue({ setup: { ...prices, show: false, jobWaiting: true } });
  await act(async () => useToasts.getState().show({ id: "offer", title: "Order", body: "", href: "/new-order/one" }));
  expect(router.back).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  expect(router.back).toHaveBeenCalledTimes(1);
});

it("opens Paper and prices from the recommended step without assuming market eligibility", async () => {
  open(prices);
  await render(<ShopSetupRoute />);
  expect(screen.queryByText(/on GRIDGO market prices/)).toBeNull();
  await fireEvent.press(screen.getByLabelText("Set my prices, 2 min"));
  expect(router.replace).toHaveBeenCalledWith("/paper-prices?checklist=1");
});

it("does not keep setup behind an expired assignment", () => {
  expect(waitingJob({ state: "supplier_assigned", shopAcceptance: {
    status: "pending", assignedAt: "2026-01-01T12:00:00Z", deadlineAt: "2026-01-01T12:01:00Z", workingMinutes: 1,
  } })).toBe(false);
});

it("only defers setup while the shop can still send a price", () => {
  const assignedAt = "2026-01-01T12:00:00Z";
  const job = {
    state: "supplier_assigned" as const,
    shopAcceptance: { status: "discussing" as const, assignedAt, deadlineAt: assignedAt, workingMinutes: 1 },
  };
  const openDiscussion = { status: "discussing", deadlineAt: "2099-01-01T12:05:00Z" };
  expect(waitingJob({ ...job, expressOrder: { priceDiscussion: openDiscussion } })).toBe(true);
  expect(waitingJob({ ...job, expressOrder: { priceDiscussion: { ...openDiscussion, status: "price_sent" } } })).toBe(false);
  expect(waitingJob({ ...job, expressOrder: { priceDiscussion: { ...openDiscussion, deadlineAt: assignedAt } } })).toBe(false);
  expect(waitingJob({ ...job, expressOrder: { priceMode: "fixed", priceDiscussion: openDiscussion } })).toBe(false);
  expect(waitingJob(job)).toBe(false);
});

it("recovers the Jobs checklist after a failed read", async () => {
  jest.mocked(api.getShopSetup).mockRejectedValueOnce(new Error("offline"));
  await render(<ShopSetupCard shopId="shop" jobWaiting={false} />);
  await fireEvent.press(await screen.findByText("Retry shop setup"));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/shop-setup"));
  expect(screen.queryByText("Retry shop setup")).toBeNull();
});

it("offers a retry on a failed sheet refresh and adopts the next confirmed step", async () => {
  open(prices);
  jest.mocked(api.getShopSetup).mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ setup: status([true, true, false, false]) });
  await render(<ShopSetupRoute />);
  await fireEvent.press(await screen.findByText("Retry shop setup"));
  expect(await screen.findByText("Add your payout QR")).toBeTruthy();
  expect(router.back).not.toHaveBeenCalled();
});

it("rechecks the reply window instead of dismissing setup for future or agreed order notices", async () => {
  open(prices);
  await render(<ShopSetupRoute />);
  for (const id of ["future", "agreed", "client-turn", "expired"]) {
    const before = jest.mocked(api.getShopSetup).mock.calls.length;
    await act(async () => useToasts.getState().show({ id, title: "Order", body: "", orderId: id, href: "/new-order/" + id }));
    expect(jest.mocked(api.getShopSetup).mock.calls.length).toBeGreaterThan(before);
    expect(router.back).not.toHaveBeenCalled();
    expect(screen.getByText("2 of 4 · shop setup")).toBeTruthy();
  }
});
