import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";

import KnockScreen from "@/app/knock/[id]";
import KnocksScreen from "@/app/knocks";
import * as api from "@/lib/api";
import * as live from "@/lib/live";
import { useSession } from "@/store/session";

const mockParams: { id?: string; said?: string } = { id: "knk_1" };
jest.mock("expo-router", () => ({
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (callback: () => void) => { jest.requireActual("react").useEffect(callback, [callback]); },
}));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getKnock: jest.fn(),
  listKnocks: jest.fn(),
  acceptKnock: jest.fn(),
  declineKnock: jest.fn(),
}));

/** gridgo-api `GET /me/knocks/:id` (docs/EXPRESS_API.md#knock-a-closed-shop). */
const knock = (overrides: Partial<api.ShopKnock> & { minutesLeft?: number } = {}): api.ShopKnock => {
  const { minutesLeft = 13, ...rest } = overrides;
  const now = Date.now();
  return {
    id: "knk_1",
    status: "waiting",
    job: { productType: "plans", fulfillmentMode: "pickup", items: [{ paper: "a1", colour: "bw", planType: "whiteprint", quantity: 2 }] },
    needed: "now",
    listPriceMinor: 8000,
    distanceMeters: 8200,
    createdAt: new Date(now - (15 - minutesLeft) * 60_000).toISOString(),
    expiresAt: new Date(now + minutesLeft * 60_000 - 1000).toISOString(),
    answeredAt: null,
    ...rest,
  };
};

const apiError = (status: number, body: Record<string, unknown>) => new api.ApiError(status, body);
const staff = { id: "u2", email: "s@example.test", name: "Staff", role: "supplier", shopRole: "staff" } as unknown as api.User;
const owner = { id: "u1", email: "o@example.test", name: "Owner", role: "supplier" } as api.User;

beforeEach(() => {
  jest.clearAllMocks();
  mockParams.id = "knk_1";
  delete mockParams.said;
  useSession.setState({ user: owner });
});

it("asks Can you take this job? with the CEO's five rows, the minutes left and both answers", async () => {
  (api.getKnock as jest.Mock).mockResolvedValue(knock());
  await render(<KnockScreen />);
  expect(await screen.findByTestId("knock-rows")).toBeTruthy();
  expect(screen.getByText("Can you take this job?")).toBeTruthy();
  expect(screen.getByText("You're closed. The client asked you directly.")).toBeTruthy();
  expect(screen.getByTestId("knock-row-job")).toHaveTextContent("JobPlans · Whiteprint");
  expect(screen.getByTestId("knock-row-size")).toHaveTextContent("Size and qtyA1 · 2 sheets");
  expect(screen.getByTestId("knock-row-handoff")).toHaveTextContent("Get itPick up at your shop");
  expect(screen.getByTestId("knock-row-needed")).toHaveTextContent("NeededNow");
  expect(screen.getByTestId("knock-row-price")).toHaveTextContent("Your price₱80 · from your list");
  expect(screen.getByTestId("knock-note")).toHaveTextContent(
    "Client name and file show once you say yes. Answer in 13 min or the client is told you're unavailable.",
  );
  expect(screen.getByText("Yes, I'll take it")).toBeTruthy();
  expect(screen.getByText("Opens the job for you only")).toBeTruthy();
  expect(screen.getByText("Not today")).toBeTruthy();
});

it("shows staff the same job and price (CEO answer Q1 B)", async () => {
  useSession.setState({ user: staff });
  (api.getKnock as jest.Mock).mockResolvedValue(knock());
  await render(<KnockScreen />);
  expect(await screen.findByTestId("knock-row-price")).toHaveTextContent("Your price₱80 · from your list");
  expect(screen.getByTestId("knock-yes")).toBeTruthy();
});

it("counts the minutes on the phone clock and closes at time's up without asking GRIDGO", async () => {
  jest.useFakeTimers();
  try {
    (api.getKnock as jest.Mock).mockResolvedValue(knock({ minutesLeft: 1 }));
    await render(<KnockScreen />);
    expect(await screen.findByTestId("knock-note")).toHaveTextContent(/Answer in 1 min/);
    await act(async () => { jest.advanceTimersByTime(75_000); });
    expect(screen.getByTestId("knock-outcome")).toHaveTextContent("Time's upThe client was told you're unavailable.");
    expect(screen.queryByTestId("knock-yes")).toBeNull();
    expect(api.getKnock).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

it("Yes opens the usual Express minute for the new order", async () => {
  (api.getKnock as jest.Mock).mockResolvedValue(knock());
  (api.acceptKnock as jest.Mock).mockResolvedValue({ knock: knock({ status: "accepted", orderId: "ord_9" }), orderId: "ord_9" });
  await render(<KnockScreen />);
  const invalidateSpy = jest.spyOn(live, "invalidate");
  await fireEvent.press(await screen.findByTestId("knock-yes"));
  expect(api.acceptKnock).toHaveBeenCalledWith("knk_1");
  expect(router.replace).toHaveBeenCalledWith({ pathname: "/express-offer", params: { orderId: "ord_9" } });
  // Only what Yes changed reloads, not every live resource at once.
  expect(invalidateSpy.mock.calls.map(([resource]) => resource).sort()).toEqual(["notifications", "orders"]);
});

it("Not today answers at once and says the client was told", async () => {
  (api.getKnock as jest.Mock).mockResolvedValue(knock());
  (api.declineKnock as jest.Mock).mockResolvedValue(knock({ status: "declined" }));
  await render(<KnockScreen />);
  await fireEvent.press(await screen.findByTestId("knock-not-today"));
  expect(api.declineKnock).toHaveBeenCalledWith("knk_1");
  expect(screen.getByTestId("knock-outcome")).toHaveTextContent("You said not todayThe client was told. Nothing was charged.");
  expect(screen.queryByTestId("knock-yes")).toBeNull();
});

it("says the shop already said yes, and opens that job", async () => {
  (api.getKnock as jest.Mock).mockResolvedValue(knock({ status: "accepted", orderId: "ord_9" }));
  await render(<KnockScreen />);
  expect(await screen.findByTestId("knock-outcome")).toHaveTextContent("Already answeredYour shop said yes.");
  await fireEvent.press(screen.getByTestId("knock-see-order"));
  expect(router.replace).toHaveBeenCalledWith({ pathname: "/express-offer", params: { orderId: "ord_9" } });
});

it("says the shop already said not today", async () => {
  (api.getKnock as jest.Mock).mockResolvedValue(knock({ status: "declined" }));
  await render(<KnockScreen />);
  expect(await screen.findByTestId("knock-outcome")).toHaveTextContent("Already answeredYour shop said not today.");
});

it("says the client found another shop (CEO answer Q8)", async () => {
  (api.getKnock as jest.Mock).mockResolvedValue(knock({ status: "withdrawn", statusMessage: "This client found another shop" }));
  await render(<KnockScreen />);
  expect(await screen.findByTestId("knock-outcome")).toHaveTextContent(/^This client found another shop/);
  expect(screen.queryByTestId("knock-yes")).toBeNull();
});

it("says time's up for a knock GRIDGO already expired", async () => {
  (api.getKnock as jest.Mock).mockResolvedValue(knock({ status: "expired", minutesLeft: 0 }));
  await render(<KnockScreen />);
  expect(await screen.findByTestId("knock-outcome")).toHaveTextContent(/^Time's up/);
});

it("shows what became of the knock when Yes is refused because a teammate answered", async () => {
  (api.getKnock as jest.Mock).mockResolvedValueOnce(knock()).mockResolvedValue(knock({ status: "accepted", orderId: "ord_9" }));
  (api.acceptKnock as jest.Mock).mockRejectedValue(apiError(409, { error: "knock_already_answered", status: "accepted", orderId: "ord_9" }));
  await render(<KnockScreen />);
  await fireEvent.press(await screen.findByTestId("knock-yes"));
  expect(await screen.findByTestId("knock-outcome")).toHaveTextContent(/^Already answered/);
  expect(router.replace).not.toHaveBeenCalled();
});

it("keeps the knock open and says why when GRIDGO refuses to open the job", async () => {
  (api.getKnock as jest.Mock).mockResolvedValue(knock());
  (api.acceptKnock as jest.Mock).mockRejectedValue(apiError(409, { error: "shop_new_jobs_paused" }));
  await render(<KnockScreen />);
  await fireEvent.press(await screen.findByTestId("knock-yes"));
  expect(await screen.findByTestId("knock-error")).toHaveTextContent("Your shop can't take new jobs right now. Open Jobs to see why.");
  expect(screen.getByTestId("knock-yes")).toBeTruthy();
});

it("says the phone is offline when Yes cannot reach GRIDGO, and keeps both answers", async () => {
  (api.getKnock as jest.Mock).mockResolvedValue(knock());
  (api.acceptKnock as jest.Mock).mockRejectedValue(new TypeError("Network request failed"));
  (api.getKnock as jest.Mock).mockResolvedValueOnce(knock()).mockRejectedValue(new TypeError("Network request failed"));
  await render(<KnockScreen />);
  await fireEvent.press(await screen.findByTestId("knock-yes"));
  expect(await screen.findByTestId("knock-error")).toHaveTextContent(/^Cannot reach GRIDGO to open this job/);
  expect(screen.getByTestId("knock-not-today")).toBeTruthy();
  // The read after it fails too; the screen still says it once.
  expect(screen.getAllByText(/^Cannot reach GRIDGO/)).toHaveLength(1);
});

it("offers to try again when the knock cannot be read offline", async () => {
  (api.getKnock as jest.Mock).mockRejectedValueOnce(new TypeError("Network request failed")).mockResolvedValue(knock());
  await render(<KnockScreen />);
  expect(await screen.findByText(/^Cannot reach GRIDGO to open this knock/)).toBeTruthy();
  await fireEvent.press(screen.getByText("Try again"));
  expect(await screen.findByTestId("knock-rows")).toBeTruthy();
});

it("with GRIDGO's knock switch off, says the knock is closed and offers no answer", async () => {
  (api.getKnock as jest.Mock).mockRejectedValue(apiError(404, { error: "not_found" }));
  await render(<KnockScreen />);
  expect(await screen.findByTestId("knock-outcome")).toHaveTextContent(/^This knock is closed/);
  expect(screen.queryByTestId("knock-yes")).toBeNull();
  expect(screen.queryByTestId("knock-rows")).toBeNull();
});

it("opens the knock from the Not today button already answered", async () => {
  mockParams.said = "not_today";
  (api.getKnock as jest.Mock).mockResolvedValue(knock({ status: "declined" }));
  await render(<KnockScreen />);
  expect(await screen.findByTestId("knock-outcome")).toHaveTextContent(/^You said not today/);
});

describe("the waiting knocks, from a grouped notice", () => {
  it("lists each waiting job and opens it", async () => {
    (api.listKnocks as jest.Mock).mockResolvedValue({
      count: 2,
      knocks: [
        knock({ id: "knk_2", job: { productType: "documents", fulfillmentMode: "delivery", items: [{ paper: "a4", colour: "bw", quantity: 12 }] } }),
        knock(),
      ],
    });
    await render(<KnocksScreen />);
    const rows = await screen.findAllByTestId("knock-list-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/Documents · B&W/);
    expect(rows[0]).toHaveTextContent(/A4 · 12 pages · A rider delivers it/);
    await fireEvent.press(rows[0]);
    expect(router.push).toHaveBeenCalledWith("/knock/knk_2");
  });

  it("says no one is knocking when GRIDGO's knock switch is off", async () => {
    (api.listKnocks as jest.Mock).mockRejectedValue(apiError(404, { error: "not_found" }));
    await render(<KnocksScreen />);
    expect(await screen.findByText("No one is knocking")).toBeTruthy();
  });
});
