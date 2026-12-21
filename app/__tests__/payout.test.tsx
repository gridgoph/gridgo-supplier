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
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();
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

it("reloads the period last asked for when Money refreshes before Month answers, and still resets on shop change", async () => {
  const { readShopMoney } = jest.requireActual("@/lib/shopMoney");
  const monthRead = readShopMoney({ balances: { owedMinor: 91000, owingMinor: 0 } });
  const weekRead = readShopMoney({ balances: { owedMinor: 40000, owingMinor: 0 } });

  const first = await render(<MoneyScreen />);
  expect(screen.getByText("GRIDGO owes you")).toBeTruthy();

  let finishFirstMonth!: (value: ReturnType<typeof readShopMoney>) => void;
  let finishReloadedMonth!: (value: ReturnType<typeof readShopMoney>) => void;
  jest.mocked(api.getShopMoney)
    .mockReturnValueOnce(new Promise((resolve) => { finishFirstMonth = resolve; }))
    .mockReturnValueOnce(new Promise((resolve) => { finishReloadedMonth = resolve; }));

  // Shop taps Month while the server is slow, then leaves and reopens Money before it answers.
  await act(async () => {
    const click = screen.getByLabelText("Month").props.onClick as (event: unknown) => void;
    click({ nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined });
  });
  await first.unmount();

  const second = await render(<MoneyScreen />);
  expect(jest.mocked(api.getShopMoney).mock.calls.map(([p]) => p)).toEqual(["week", "month", "month"]);

  // An older answer arriving out of order never overwrites the newer reload.
  await act(async () => {
    finishFirstMonth(weekRead);
  });
  expect(statementMoney.getState().period).toBe("week");

  await act(async () => {
    finishReloadedMonth(monthRead);
  });
  expect(statementMoney.getState().period).toBe("month");
  expect(statementMoney.getState().read?.balances.owedMinor).toBe(91000);
  await second.unmount();

  // Changing shop clears the requested period too, so the next shop opens on week.
  jest.mocked(api.getShopMoney).mockResolvedValueOnce(weekRead);
  await act(async () => {
    useSession.setState({ user: { ...owner, shopId: "another" } });
  });
  const third = await render(<MoneyScreen />);
  expect(jest.mocked(api.getShopMoney).mock.calls.at(-1)?.[0]).toBe("week");
  await third.unmount();
});

it("Try again reloads both jobs and balances after an offline first load", async () => {
  jest.mocked(api.listJobs).mockRejectedValueOnce(new Error("offline"));
  jest.mocked(api.getShopMoney).mockRejectedValueOnce(new Error("offline"));
  jest.mocked(api.getShopMoneySettings).mockRejectedValueOnce(new Error("offline"));

  const view = await render(<MoneyScreen />);
  expect(screen.getByText("Your earnings are not reachable")).toBeTruthy();
  expect(screen.getByText(/Couldn’t refresh Money/)).toBeTruthy();
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();

  await fireEvent.press(screen.getByText("Try again"));
  expect(api.listJobs).toHaveBeenCalledTimes(2);
  expect(api.getShopMoney).toHaveBeenCalledTimes(2);
  expect(api.getShopMoneySettings).toHaveBeenCalledTimes(2);
  expect(await screen.findByText("Flyers")).toBeTruthy();
  expect(await screen.findByText("GRIDGO owes you")).toBeTruthy();
  expect(screen.queryByText(/Couldn’t refresh Money/)).toBeNull();
  await view.unmount();
});

it("shows full-order scaled statement placeholders until balances arrive while jobs render underneath", async () => {
  const { readShopMoney } = jest.requireActual("@/lib/shopMoney");
  let finishBalances!: (value: ReturnType<typeof readShopMoney>) => void;
  jest.mocked(api.getShopMoney).mockReturnValueOnce(new Promise((resolve) => {
    finishBalances = resolve;
  }));

  const view = await render(<MoneyScreen />);
  expect(screen.getByTestId("money-balances-skeleton")).toBeTruthy();
  expect(screen.getByLabelText("Loading balances")).toBeTruthy();
  expect(screen.getByTestId("money-balances-card-skeleton")).toBeTruthy();
  expect(screen.getByTestId("money-period-skeleton")).toBeTruthy();
  expect(screen.getByTestId("money-methods-skeleton")).toBeTruthy();
  expect(screen.getByTestId("money-pay-by-job-skeleton")).toBeTruthy();
  expect(screen.getByTestId("money-history-skeleton")).toBeTruthy();
  expect(screen.getByTestId("money-job-earnings-skeleton")).toBeTruthy();
  // Jobs keep rendering underneath while balances load.
  expect(screen.getByText("Flyers")).toBeTruthy();
  expect(screen.queryByTestId("shop-balances")).toBeNull();

  await act(async () => {
    finishBalances(readShopMoney({ balances: { owedMinor: 40000, owingMinor: 0 } }));
  });
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();
  expect(screen.getByTestId("shop-balances")).toBeTruthy();
  await view.unmount();
});

it("shows the balances placeholder during a retry after a failed first load and removes it if retry fails", async () => {
  const { readShopMoney } = jest.requireActual("@/lib/shopMoney");
  jest.mocked(api.listJobs).mockRejectedValueOnce(new Error("offline"));
  jest.mocked(api.getShopMoney).mockRejectedValueOnce(new Error("offline"));
  jest.mocked(api.getShopMoneySettings).mockRejectedValueOnce(new Error("offline"));

  const view = await render(<MoneyScreen />);
  expect(screen.getByText("Your earnings are not reachable")).toBeTruthy();
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();

  // First retry stays in flight: placeholder shows while waiting, then clears if it fails again.
  let failRetry!: (error: Error) => void;
  jest.mocked(api.listJobs).mockRejectedValueOnce(new Error("offline"));
  jest.mocked(api.getShopMoney).mockReturnValueOnce(new Promise((_, reject) => { failRetry = reject; }));
  jest.mocked(api.getShopMoneySettings).mockRejectedValueOnce(new Error("offline"));

  await fireEvent.press(screen.getByText("Try again"));
  expect(screen.getByTestId("money-balances-skeleton")).toBeTruthy();

  await act(async () => {
    failRetry(new Error("offline"));
  });
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();
  expect(screen.getByText("Your earnings are not reachable")).toBeTruthy();

  // Second retry succeeds: placeholder stays while jobs and balances are pending, then clears.
  let succeedJobs!: (jobs: api.Order[]) => void;
  let succeedRetry!: (value: ReturnType<typeof readShopMoney>) => void;
  jest.mocked(api.listJobs).mockReturnValueOnce(new Promise((resolve) => { succeedJobs = resolve; }));
  jest.mocked(api.getShopMoney).mockReturnValueOnce(new Promise((resolve) => { succeedRetry = resolve; }));

  await fireEvent.press(screen.getByText("Try again"));
  expect(screen.getByTestId("money-balances-skeleton")).toBeTruthy();

  await act(async () => {
    succeedJobs([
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
      } as unknown as api.Order,
    ]);
    succeedRetry(readShopMoney({ balances: { owedMinor: 40000, owingMinor: 0 } }));
  });
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();
  expect(screen.getByTestId("shop-balances")).toBeTruthy();
  expect(screen.getByText("Flyers")).toBeTruthy();
  await view.unmount();
});

it("shows no balances placeholder when the server lacks or refuses balances (403/404), including on refresh", async () => {
  jest.mocked(api.getShopMoney).mockResolvedValueOnce(null);
  const first = await render(<MoneyScreen />);
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();
  expect(screen.queryByTestId("shop-balances")).toBeNull();
  expect(screen.queryByText(/Couldn’t refresh Money/)).toBeNull();
  expect(screen.getByText("Flyers")).toBeTruthy();
  await first.unmount();

  // A subsequent refresh while the route is still absent stays quiet.
  jest.mocked(api.getShopMoney).mockReturnValueOnce(new Promise(() => {}));
  const second = await render(<MoneyScreen />);
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();
  await second.unmount();
});

it("does not show the retry placeholder over loaded jobs when a balances refresh runs and fails", async () => {
  jest.mocked(api.getShopMoney).mockRejectedValueOnce(new Error("offline"));
  const first = await render(<MoneyScreen />);
  expect(screen.getByText("Flyers")).toBeTruthy();
  expect(screen.getByText(/Couldn’t refresh Money/)).toBeTruthy();
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();
  await first.unmount();

  let failRefresh!: (error: Error) => void;
  jest.mocked(api.getShopMoney).mockReturnValueOnce(new Promise((_, reject) => { failRefresh = reject; }));
  const second = await render(<MoneyScreen />);
  // While the refresh is running, loaded jobs stay in place with no placeholder inserted above them.
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();
  expect(screen.getByText("Flyers")).toBeTruthy();

  await act(async () => {
    failRefresh(new Error("offline"));
  });
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();
  expect(screen.getByText("Flyers")).toBeTruthy();
  expect(screen.getByText(/Couldn’t refresh Money/)).toBeTruthy();
  await second.unmount();
});

it("keeps loaded jobs steady without a placeholder when a 403/404 server later hits a connection failure and refreshes", async () => {
  jest.mocked(api.getShopMoney).mockResolvedValueOnce(null);
  const first = await render(<MoneyScreen />);
  expect(screen.getByText("Flyers")).toBeTruthy();
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();
  await first.unmount();

  // A later refresh fails on the connection.
  jest.mocked(api.getShopMoney).mockRejectedValueOnce(new Error("offline"));
  const second = await render(<MoneyScreen />);
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();
  expect(screen.getByText("Flyers")).toBeTruthy();
  await second.unmount();

  // Next refresh while jobs are already on screen still shows no placeholder.
  jest.mocked(api.getShopMoney).mockReturnValueOnce(new Promise(() => {}));
  const third = await render(<MoneyScreen />);
  expect(screen.queryByTestId("money-balances-skeleton")).toBeNull();
  expect(screen.getByText("Flyers")).toBeTruthy();
  await third.unmount();
});
