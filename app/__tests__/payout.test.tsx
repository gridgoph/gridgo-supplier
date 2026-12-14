import { render, screen } from "@testing-library/react-native";

import MoneyHistoryScreen from "@/app/money-history";
import PayoutScreen from "@/app/payout";

jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => {
    jest.requireActual("react").useEffect(callback, [callback]);
  },
}));

jest.mock("@/hooks/useShopVerification", () => ({ useShopVerification: () => ({ read: null }) }));
jest.mock("@/hooks/useShopMoney", () => ({
  useShopMoney: () => ({
    read: jest.requireActual("@/lib/shopMoney").readShopMoney({
      balances: { owedMinor: 40000, owingMinor: 0 },
    }),
    schedule: null,
  }),
}));

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  listJobs: async () => [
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
  ],
}));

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
  expect(screen.getByText(explanation)).toBeTruthy();
  expect(screen.queryByText(/pays out in parts/i)).toBeNull();
});

it("labels the job statement in Money history", async () => {
  await render(<MoneyHistoryScreen />);
  expect(screen.getByText("Job earnings")).toBeTruthy();
});
