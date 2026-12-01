import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

const mockParams: { period?: string } = {};

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = require("react");
    useEffect(() => callback(), [callback]);
  },
}));
jest.mock("@/store/sheets", () => ({ askPick: jest.fn(async () => null) }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getShopLeaderboard: jest.fn(),
}));

import { router } from "expo-router";
import LeaderboardsScreen from "@/app/(tabs)/leaderboards";
import ScoreScreen from "@/app/(tabs)/score";
import * as api from "@/lib/api";
import { readShopLeaderboard } from "@/lib/leaderboard";
import { useSession } from "@/store/session";
import { askPick } from "@/store/sheets";
import { sampleBoard } from "@/lib/__fixtures__/leaderboard";

const getBoard = api.getShopLeaderboard as jest.Mock;

function signInAs(shopRole?: "staff" | "manager") {
  useSession.setState({
    user: {
      id: shopRole ? "user_me" : "sup_own",
      email: "owner@example.com",
      name: "Me",
      role: "supplier",
      verificationStatus: "approved",
      ...(shopRole ? { shopRole, shopId: "sup_own", shopStatus: "active" as const } : {}),
    },
    identity: { kind: "supplier" },
    authSource: "clerk",
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  delete mockParams.period;
  getBoard.mockImplementation(async (period: string) =>
    readShopLeaderboard(sampleBoard(period === "month" ? { period: { kind: "month" } } : {})),
  );
  signInAs();
});

describe("Leaderboards", () => {
  it("pins the shop's own card on top of the board, with the gap and the footer", async () => {
    await render(<LeaderboardsScreen />);
    expect(await screen.findByTestId("leaderboard-own-card")).toHaveTextContent(/^#4Sample Print Hub · you/);
    expect(screen.getByTestId("leaderboard-row-4")).toHaveTextContent(/Sample Print Hub · you/);
    expect(getBoard).toHaveBeenCalledWith("week");
    expect(screen.getByText("Leaderboard")).toBeTruthy();
    expect(screen.getByText("Within 5 km")).toBeTruthy();
    expect(screen.getByText("★ 4.8 · 94% accepted · 97% on time")).toBeTruthy();
    expect(screen.getByTestId("leaderboard-gap")).toHaveTextContent(
      "3 more accepted orders to pass #3. Top 3 this month get the Top Shop badge.",
    );
    expect(screen.getByText("Sample Barangay · Home")).toBeTruthy();
    expect(screen.getByText("Shops need 5 Express orders in the period to be ranked.")).toBeTruthy();
  });

  it("reads the month when This month is chosen", async () => {
    await render(<LeaderboardsScreen />);
    await screen.findByTestId("leaderboard-own-card");
    await fireEvent.press(screen.getByTestId("leaderboard-period-month"));
    await waitFor(() => expect(getBoard).toHaveBeenCalledWith("month"));
  });

  it("opens Your score from the own card, for the period on screen", async () => {
    await render(<LeaderboardsScreen />);
    await fireEvent.press(await screen.findByTestId("leaderboard-own-card"));
    expect(router.push).toHaveBeenCalledWith("/score?period=week");
  });

  it("shows the distance GRIDGO set in a bottom panel", async () => {
    await render(<LeaderboardsScreen />);
    await fireEvent.press(await screen.findByTestId("leaderboard-distance"));
    expect(askPick).toHaveBeenCalledWith(
      expect.objectContaining({ options: [{ value: "radius", label: "Within 5 km" }], selected: "radius" }),
    );
  });

  it("draws the dashed Not ranked yet card under the minimum", async () => {
    getBoard.mockResolvedValue(
      readShopLeaderboard(
        sampleBoard({ period: { kind: "month" } }, {
          rank: null,
          orderCount: 3,
          ordersToQualify: 2,
          unrankedReason: "minimum_orders_required",
          gap: null,
        }),
      ),
    );
    await render(<LeaderboardsScreen />);
    expect(await screen.findByText("Not ranked yet")).toBeTruthy();
    expect(screen.getByTestId("leaderboard-not-ranked")).toHaveTextContent(
      "Not ranked yetSample Print Hub · you3 of 5 Express orders this month. Accept 2 more to join the board.",
    );
    expect(screen.queryByTestId("leaderboard-own-card")).toBeNull();
  });

  it("never asks GRIDGO for Staff or a Manager", async () => {
    signInAs("manager");
    await render(<LeaderboardsScreen />);
    expect(await screen.findByText("The leaderboard is not open yet")).toBeTruthy();
    expect(getBoard).not.toHaveBeenCalled();
  });
});

describe("Your score", () => {
  it("shows the ring, each part with its weight, the declines and the rewards", async () => {
    mockParams.period = "week";
    await render(<ScoreScreen />);
    expect(await screen.findByText("#4 within 5 km this week")).toBeTruthy();
    expect(screen.getByTestId("score-ring")).toHaveTextContent("86");
    expect(screen.getByTestId("score-part-stars")).toHaveTextContent("Star rating · 40%★ 4.8");
    expect(screen.getByTestId("score-part-acceptance")).toHaveTextContent(
      "Accepted · 30%94%You declined 3 orders this week. Each one went to another shop.",
    );
    expect(screen.getByTestId("score-part-onTime")).toHaveTextContent("Ready on time · 20%97%");
    expect(screen.getByTestId("score-part-answerSpeed")).toHaveTextContent("Answer speed · 10%~20 s");
    expect(screen.getByText("TOP 3 EACH MONTH GET")).toBeTruthy();
    expect(screen.getByText("GRIDGO Top Shop door sticker")).toBeTruthy();
  });

  it("reads the month it was opened for", async () => {
    mockParams.period = "month";
    await render(<ScoreScreen />);
    expect(await screen.findByText("#4 within 5 km this month")).toBeTruthy();
    expect(getBoard).toHaveBeenCalledWith("month");
  });
});
