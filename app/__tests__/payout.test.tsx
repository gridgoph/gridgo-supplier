import { act, fireEvent, render, screen } from "@testing-library/react-native";

import MoneyHistoryScreen from "@/app/money-history";
import PayoutScreen from "@/app/payout";
import MoneyScreen from "@/app/(tabs)/money";
import * as api from "@/lib/api";
import { useSession } from "@/store/session";
import { statementMoney, useEarnings } from "@/store/money";

jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => {
    jest.requireActual("react").useEffect(callback, [callback]);
  },
}));

jest.mock("@/hooks/useShopVerification", () => ({ useShopVerification: () => ({ read: null }) }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getShopStatus: jest.fn(async () => null),
  getShopMoney: jest.fn(async () =>
    jest.requireActual("@/lib/shopMoney").readShopMoney({
      balances: { owedMinor: 40000, owingMinor: 0 },
    }),
  ),
  getShopMoneySettings: jest.fn(async () => ({ schedule: null, rules: null, gatewayName: null })),
  listJobs: jest.fn(async () => [
    {
      id: "job",
      title: "Flyers",
      state: "production",
      payoutMilestones: [
        {
          code: "production_started",
          amountMinor: 40000,
          sharePercent: 40,
          status: "pending_pof",
          pofFileIds: [],
        },
      ],
    },
  ]),
}));

const owner: api.User = {
  id: "owner", role: "supplier", email: "", name: "", verificationStatus: "approved",
};

beforeEach(() => {
  jest.clearAllMocks();
  useSession.setState({ user: owner, identity: { kind: "supplier" } });
});

afterEach(() => {
  useSession.setState({ user: null, identity: { kind: "signed_out" } });
});

const explanation =
  "What you earn adds up as your jobs move. For Regular jobs, each part can be paid " +
  "once its evidence is in or the client’s window to report a problem has closed. " +
  "GRIDGO sends what is ready from Express and Regular jobs to your payout QR in one " +
  "transfer. Money shows when your next payout is.";

it.each([
  ["Earnings", PayoutScreen],
  ["Money history", MoneyHistoryScreen],
] as const)("%s explains one transfer without promising a daily payout", async (_, Screen) => {
  await render(<Screen />);

  expect(await screen.findByText("Waiting on your evidence")).toBeTruthy();
  expect(screen.getByText("Add a photo of the work to the stage that needs it.")).toBeTruthy();
  expect(screen.getByText("With GRIDGO")).toBeTruthy();
  expect(screen.getByText("GRIDGO checks what can go into your next payout.")).toBeTruthy();
  expect(screen.queryByText(explanation)).toBeNull();
  await fireEvent.press(screen.getByText("How payouts work"));
  expect(screen.getByText(explanation)).toBeTruthy();
  expect(screen.queryByText(/pays out in parts/i)).toBeNull();
});

it("labels the job statement in Money history", async () => {
  await render(<MoneyHistoryScreen />);
  expect(screen.getByText("Job earnings")).toBeTruthy();
});

it("starts all four reads together and shows jobs even while balances and settings are pending", async () => {
  jest.mocked(api.getShopMoney).mockReturnValueOnce(new Promise(() => {}));
  jest.mocked(api.getShopMoneySettings).mockReturnValueOnce(new Promise(() => {}));
  await render(<MoneyScreen />);
  expect(screen.getByText("Money")).toBeTruthy();
  expect(screen.getByText("Flyers")).toBeTruthy();
  for (const request of [api.listJobs, api.getShopMoney, api.getShopMoneySettings, api.getShopStatus]) {
    expect(request).toHaveBeenCalledTimes(1);
  }
});

it("does not invent a zero on first load and shows balances before jobs arrive", async () => {
  jest.mocked(api.listJobs).mockReturnValueOnce(new Promise(() => {}));
  await render(<MoneyScreen />);
  expect(screen.getByText("GRIDGO owes you")).toBeTruthy();
  expect(screen.getByLabelText("Loading your earnings")).toBeTruthy();
  expect(screen.queryByTestId("payout-outstanding")).toBeNull();
  expect(screen.queryByText("No earnings yet")).toBeNull();
});

it("keeps confirmed jobs and balances through a remount and warns after a failed refresh", async () => {
  const first = await render(<MoneyScreen />);
  await first.unmount();
  jest.mocked(api.listJobs).mockRejectedValueOnce(new Error("offline"));
  jest.mocked(api.getShopMoney).mockRejectedValueOnce(new Error("offline"));
  await render(<MoneyScreen />);
  expect(screen.getByText("Flyers")).toBeTruthy();
  expect(screen.getByText("GRIDGO owes you")).toBeTruthy();
  expect(screen.queryByLabelText("Loading your earnings")).toBeNull();
  expect(screen.getByText(/Figures may be out of date/)).toBeTruthy();
  expect(api.listJobs).toHaveBeenCalledTimes(2);
  expect(api.getShopMoney).toHaveBeenCalledTimes(2);
});

it.each([
  ["shop", { ...owner, shopId: "another" }],
  ["account", { ...owner, id: "another" }],
  ["sign-out", null],
  ["role", { ...owner, shopRole: "manager" as const }],
])("drops cached figures and ignores late responses on %s change", async (_, next) => {
  const view = await render(<MoneyScreen />);
  expect(screen.getByText("Flyers")).toBeTruthy();
  await view.unmount();
  const pending = [useEarnings.getState().load(), statementMoney.getState().load("week")];
  await act(async () => {
    useSession.setState({ user: next });
    await Promise.all(pending);
  });
  expect(useEarnings.getState().jobs).toBeNull();
  expect(statementMoney.getState().read).toBeNull();
  expect(statementMoney.getState().terms).toBeNull();
});

it("shows Home’s jobs on the first render while the tab refreshes quietly", async () => {
  await useEarnings.getState().load();
  jest.mocked(api.listJobs).mockReturnValueOnce(new Promise(() => {}));
  await render(<MoneyScreen />);
  expect(screen.getByText("Flyers")).toBeTruthy();
  expect(screen.queryByLabelText("Loading your earnings")).toBeNull();
  expect(api.listJobs).toHaveBeenCalledTimes(2);
});

it("does not keep earnings after GRIDGO refuses the jobs read", async () => {
  await useEarnings.getState().load();
  jest.mocked(api.listJobs).mockRejectedValueOnce(new api.ApiError(403, {}));
  await render(<PayoutScreen />);
  expect(screen.queryByText("Flyers")).toBeNull();
  expect(screen.getByText("Your earnings are not reachable")).toBeTruthy();
});

it.each(["manager", "staff"] as const)("does not fetch or show Money to %s", async (shopRole) => {
  useSession.setState({ user: { ...owner, shopRole } });
  await render(<MoneyScreen />);
  expect(api.listJobs).not.toHaveBeenCalled();
  expect(api.getShopMoney).not.toHaveBeenCalled();
  expect(api.getShopMoneySettings).not.toHaveBeenCalled();
  expect(screen.queryByText("STILL TO REACH YOU")).toBeNull();
});

it("keeps the confirmed period and its data together when a late week arrives", async () => {
  const money = statementMoney.getState();
  let finishWeek!: () => void;
  jest.mocked(api.getShopMoney).mockReturnValueOnce(new Promise((resolve) => {
    finishWeek = () => resolve(null);
  }));
  const week = money.load("week");
  await money.load("month");
  finishWeek();
  await week;
  expect(statementMoney.getState().period).toBe("month");
  expect(statementMoney.getState().read?.balances.owedMinor).toBe(40000);
});
