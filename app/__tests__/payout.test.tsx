import { render, screen } from "@testing-library/react-native";

import PayoutScreen from "@/app/payout";

jest.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => {
    jest.requireActual("react").useEffect(callback, [callback]);
  },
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

it("explains what goes into one business-day transfer and keeps evidence separate from payment", async () => {
  await render(<PayoutScreen />);

  expect(await screen.findByText("Waiting on your evidence")).toBeTruthy();
  expect(screen.getByText("With GRIDGO")).toBeTruthy();
  expect(
    screen.getByText(
      "Each business day, GRIDGO checks what’s ready at the cutoff and sends it in one transfer to your payout account. " +
        "Express jobs settle daily. Regular jobs become payable in stages as evidence comes in or the client’s reporting window closes. " +
        "Money shows what GRIDGO owes you and when your next payout is.",
    ),
  ).toBeTruthy();
  expect(screen.queryByText(/pays out in parts/i)).toBeNull();
});
