import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { pagePadding } from "@/constants/theme";

const mockPush = jest.fn();
const mockDismissTo = jest.fn();
jest.mock("expo-router", () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn(), dismissTo: (...a: unknown[]) => mockDismissTo(...a) },
  useFocusEffect: (effect: () => void) => {
    const { useEffect } = jest.requireActual("react");
    useEffect(() => effect(), [effect]);
  },
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock("@/hooks/useLiveRefresh", () => ({ useLiveRefresh: () => undefined }));
jest.mock("@/components/AlertsBell", () => ({ AlertsBell: () => null }));

// The daily statement is its own screen; here it only has to be the one drawn.
jest.mock("@/app/money-history", () => {
  const { Text, View } = jest.requireActual("react-native");
  return {
    MoneyStatement: ({ masthead }: { masthead?: React.ReactNode }) => (
      <View>
        {masthead}
        <Text>Daily statement</Text>
      </View>
    ),
  };
});

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getShopMoney: jest.fn(),
  getShopMoneySettings: jest.fn(),
  getShopStatus: jest.fn(),
  updateShopStatus: jest.fn(),
  getShopHours: jest.fn(),
}));

import MoneyScreen from "@/app/(tabs)/money";
import OpenForAWhileSheet from "@/app/open-for-a-while";
import { MissedJobsPaused } from "@/components/jobs/MissedJobsPaused";
import { getShopHours, getShopMoney, getShopMoneySettings, getShopStatus, updateShopStatus } from "@/lib/api";
import { readShopMoney } from "@/lib/shopMoney";
import { normalizeShopStatus } from "@/lib/shopStatus";
import { readShopMoneyRules } from "@/lib/weeklySettlement";
import { useSession } from "@/store/session";
import { useShopStatus } from "@/store/shopStatus";

/** Invented sample data: a sample shop's week, the report's own figures. */
const RULES = {
  weeklyNettingEnabled: true,
  overduePauseEnabled: true,
  weeklyDueWeekday: 1,
  weeklyDueTime: "23:59",
  reviewMinutes: 3,
  reviewOpens: "08:00",
  reviewCloses: "17:00",
  missedJobLimit: 3,
  acceptanceSeconds: 60,
  demandAlertsPerDay: 2,
};

const RUN = {
  period: { start: "2026-11-23", end: "2026-11-30" },
  cashOrderCount: 42,
  cashFeesMinor: 34000,
  qrOrderCount: 9,
  qrEarningsMinor: 21000,
  offsetMinor: 21000,
  payGridgoMinor: 13000,
  amountMinor: 0,
};

function moneyBody({ paused = false, deadlineAt = "2099-11-30T15:59:59.999Z" } = {}) {
  return readShopMoney({
    balances: { owedMinor: 0, owingMinor: 13000, paused, overdue: paused },
    weeklySettlement: RUN,
    payGridgo: { requestId: "smv_1", amountMinor: 13000, reference: "GG-SAMPLE", weekly: true, deadlineAt },
  });
}

function statusBody(overrides: Record<string, unknown> = {}) {
  return {
    version: 3,
    hours: { version: 3, schedule: { week: [], closures: [] }, temporarilyClosed: false },
    todayHours: [],
    isOpenNow: false,
    nextOpeningAt: null,
    expressEnabled: true,
    nightJobs: "off",
    nightWindow: null,
    printerDemandPings: true,
    pausedUntil: null,
    moneyPaused: false,
    openOptions: { minutes: [30, 60], midnight: true },
    ...overrides,
  };
}

const owner = {
  id: "u1",
  email: "owner@example.test",
  name: "Owner",
  role: "supplier" as const,
  supplierName: "Sample Print Shop",
  verificationStatus: "approved" as const,
  shopRole: "owner",
};

beforeEach(() => {
  jest.clearAllMocks();
  useShopStatus.getState().reset();
  useSession.setState({ user: owner } as never);
  (getShopStatus as jest.Mock).mockResolvedValue(statusBody());
  (getShopHours as jest.Mock).mockResolvedValue({ hours: statusBody().hours });
  (getShopMoneySettings as jest.Mock).mockResolvedValue({
    schedule: null,
    rules: readShopMoneyRules(RULES),
    gatewayName: "XYZ Pay",
  });
});

afterEach(() => {
  useSession.setState({ user: null });
});

describe("Money with weekly settlement on (M1, M2)", () => {
  it("keeps the weekly statement with a warning if settings cannot refresh", async () => {
    (getShopMoney as jest.Mock).mockResolvedValue(moneyBody());
    const first = await render(<MoneyScreen />);
    await first.unmount();
    (getShopMoneySettings as jest.Mock).mockResolvedValueOnce({
      schedule: null, rules: null, gatewayName: null, failed: true,
    });
    await render(<MoneyScreen />);
    expect(screen.getByTestId("weekly-settlement-amount").props.children).toBe("₱130");
    expect(screen.getByText(/Figures may be out of date/)).toBeTruthy();
    expect(screen.queryByText("Daily statement")).toBeNull();
  });

  it("shows the open week: the card, the breakdown, the rule and one yellow Pay button", async () => {
    (getShopMoney as jest.Mock).mockResolvedValue(moneyBody());
    await render(<MoneyScreen />);
    await waitFor(() => expect(screen.getByTestId("weekly-settlement-card")).toBeTruthy());
    expect(screen.getByText("Sample Print Shop · week of Nov 23–29")).toBeTruthy();
    expect(screen.getByText("OPEN")).toBeTruthy();
    expect(screen.getByText("You pay GRIDGO")).toBeTruthy();
    expect(screen.getByTestId("weekly-settlement-amount").props.children).toBe("₱130");
    expect(screen.getByText("GRIDGO fees on 42 cash orders")).toBeTruthy();
    expect(screen.getByText("Less: your share of 9 QR orders")).toBeTruthy();
    expect(screen.getByText(/Not paid by Monday 11:59 PM/)).toBeTruthy();
    expect(screen.queryByTestId("money-paused-banner")).toBeNull();
    expect(screen.getByText("Pay ₱130 by QR Ph")).toBeTruthy();
    expect(screen.getByText("Bayri karon · Powered by XYZ Pay")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("money-pay-gridgo"));
    expect(mockPush).toHaveBeenCalledWith("/pay-gridgo");
    await fireEvent.press(screen.getByTestId("money-history-link"));
    expect(mockPush).toHaveBeenCalledWith("/money-history");
  });

  it("pauses an unpaid week: PAUSED, the red banner, Overdue, and how to get back on the map", async () => {
    (getShopMoney as jest.Mock).mockResolvedValue(
      moneyBody({ paused: true, deadlineAt: "2026-11-23T15:59:59.999Z" }),
    );
    (getShopStatus as jest.Mock).mockResolvedValue(statusBody({ moneyPaused: true }));
    await render(<MoneyScreen />);
    await waitFor(() => expect(screen.getByTestId("money-paused-banner")).toBeTruthy());
    expect(screen.getByText("PAUSED")).toBeTruthy();
    expect(screen.getByText("New orders paused")).toBeTruthy();
    expect(screen.getByText(/Your ₱130 was due Mon, Nov 23/)).toBeTruthy();
    expect(screen.getByTestId("weekly-settlement-due").props.children).toMatch(/^Overdue \d+ days?$/);
    expect(screen.getByText(/GRIDGO checks within 3 min \(8 AM–5 PM\)/)).toBeTruthy();
    // The banner says what the week means, so the breakdown drops its sentence to fit one screen.
    expect(screen.queryByText(/^Students paid you cash/)).toBeNull();
  });

  it("says Paid once GRIDGO confirms the week, with no Pay button", async () => {
    (getShopMoney as jest.Mock).mockResolvedValue(
      readShopMoney({ balances: { owedMinor: 0, owingMinor: 0 }, weeklySettlement: RUN, payGridgo: null }),
    );
    await render(<MoneyScreen />);
    await waitFor(() => expect(screen.getByTestId("weekly-settlement-paid")).toBeTruthy());
    expect(screen.getByText("Paid")).toBeTruthy();
    expect(screen.queryByTestId("weekly-settlement-due")).toBeNull();
    expect(screen.queryByTestId("money-pay-gridgo")).toBeNull();
  });

  it("keeps side margins on WeeklyMoney through contentContainerStyle", async () => {
    (getShopMoney as jest.Mock).mockResolvedValue(moneyBody());
    await render(<MoneyScreen />);
    await waitFor(() => expect(screen.getByTestId("weekly-settlement-card")).toBeTruthy());
    let scroll = screen.getByTestId("weekly-settlement-card").parent;
    while (scroll && scroll.props.contentContainerStyle == null) scroll = scroll.parent;
    expect(scroll).toBeTruthy();
    expect(scroll?.props.contentContainerStyle).toMatchObject({ flexGrow: 1, paddingHorizontal: pagePadding });
    expect(scroll?.props.contentContainerClassName).toBeUndefined();
  });

  it("stays the daily statement while weekly settlement is off", async () => {
    (getShopMoney as jest.Mock).mockResolvedValue(moneyBody());
    (getShopMoneySettings as jest.Mock).mockResolvedValue({
      schedule: null,
      rules: readShopMoneyRules({ ...RULES, weeklyNettingEnabled: false, overduePauseEnabled: false }),
      gatewayName: null,
    });
    await render(<MoneyScreen />);
    await waitFor(() => expect(screen.getByText("Daily statement")).toBeTruthy());
    expect(screen.queryByTestId("weekly-settlement-card")).toBeNull();
    expect(screen.queryByTestId("money-pay-gridgo")).toBeNull();
  });
});

describe("Jobs paused for missed jobs (J1)", () => {
  const performance = {
    consecutiveMisses: 3,
    paused: true,
    missedToday: [{ orderId: "ord_3ff0128e105a", at: "2026-11-27T07:02:00.000Z", rerouted: true }],
    acceptance: { offered: 8, accepted: 5, declined: 0, timedOut: 3, rate: 0.62 },
  };

  beforeEach(async () => {
    (getShopStatus as jest.Mock).mockResolvedValue(statusBody({ performance }));
    await useShopStatus.getState().load();
  });

  it("says the shop is paused and why, the missed jobs and this week's performance", async () => {
    const read = normalizeShopStatus(statusBody({ performance }))!;
    await render(<MissedJobsPaused shopName="Sample Print Shop" performance={read.performance!} />);
    expect(screen.getByText("PAUSED")).toBeTruthy();
    expect(screen.getByText("We paused your shop")).toBeTruthy();
    expect(screen.getByText(/Gi-pause namo ang imong shop\./)).toBeTruthy();
    expect(screen.getByText("MISSED TODAY")).toBeTruthy();
    expect(screen.getByText("3:02 PM · no answer in 60 s · went to another shop")).toBeTruthy();
    expect(screen.getByText("Low · 62%")).toBeTruthy();
    expect(screen.getByText("Andam na mi")).toBeTruthy();
    expect(screen.getByText("Stay closed for today")).toBeTruthy();
  });

  it("resumes orders with the owner's answer", async () => {
    (updateShopStatus as jest.Mock).mockResolvedValue(statusBody({ version: 4, performance: { ...performance, paused: false } }));
    const read = normalizeShopStatus(statusBody({ performance }))!;
    await render(<MissedJobsPaused shopName="Sample Print Shop" performance={read.performance!} />);
    await fireEvent.press(screen.getByTestId("missed-jobs-resume"));
    await waitFor(() => expect(updateShopStatus).toHaveBeenCalledWith(3, { missedJobs: "resume" }));
  });

  it("stays closed for today", async () => {
    (updateShopStatus as jest.Mock).mockResolvedValue(statusBody({ version: 4 }));
    const read = normalizeShopStatus(statusBody({ performance }))!;
    await render(<MissedJobsPaused shopName="Sample Print Shop" performance={read.performance!} />);
    await fireEvent.press(screen.getByText("Stay closed for today"));
    await waitFor(() => expect(updateShopStatus).toHaveBeenCalledWith(3, { missedJobs: "closed_today" }));
  });
});

describe("Open for a while? (A1)", () => {
  it("offers GRIDGO's choices with 1 hour first chosen, and opens the shop", async () => {
    (updateShopStatus as jest.Mock).mockResolvedValue(statusBody({ version: 4, isOpenNow: true }));
    await render(<OpenForAWhileSheet />);
    await waitFor(() => expect(screen.getByText("30 min")).toBeTruthy());
    expect(screen.getByText("1 hour")).toBeTruthy();
    expect(screen.getByText("Until 12 AM")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Max 2 alerts a day ·")).toBeTruthy());
    expect(screen.getByTestId("open-for-60").props.accessibilityState).toEqual({ selected: true });
    await fireEvent.press(screen.getByText("Until 12 AM"));
    await fireEvent.press(screen.getByTestId("open-for-a-while-open"));
    await waitFor(() => expect(updateShopStatus).toHaveBeenCalledWith(3, { openFor: "midnight" }));
    expect(mockDismissTo).toHaveBeenCalledWith("/(tabs)/home");
  });

  it("mutes job alerts", async () => {
    (updateShopStatus as jest.Mock).mockResolvedValue(statusBody({ version: 4, printerDemandPings: false }));
    await render(<OpenForAWhileSheet />);
    await waitFor(() => expect(screen.getByText("Mute alerts")).toBeTruthy());
    await fireEvent.press(screen.getByTestId("open-for-a-while-mute"));
    await waitFor(() => expect(updateShopStatus).toHaveBeenCalledWith(3, { printerDemandPings: false }));
  });
});
