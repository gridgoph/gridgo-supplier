import {
  awardMonth,
  declinesLine,
  eligibilityLine,
  gapLine,
  medalTone,
  notRankedLine,
  ownLine,
  ownName,
  partValue,
  presentTopShopAlert,
  qualifyProgress,
  rankHeadline,
  readShopLeaderboard,
  rewardsHeading,
  rowLine,
  rowName,
  scoreLabel,
  withinLabel,
} from "@/lib/leaderboard";
import { presentAlertBody, presentAlertTitle } from "@/lib/alertStages";
import { sampleBoard } from "@/lib/__fixtures__/leaderboard";

const read = (overrides?: Record<string, unknown>, own?: Record<string, unknown>) => {
  const board = readShopLeaderboard(sampleBoard(overrides, own));
  if (!board) throw new Error("sample board did not read");
  return board;
};

describe("readShopLeaderboard", () => {
  it("reads GRIDGO's board and orders the rows by rank", () => {
    const board = read();
    expect(board.period).toBe("week");
    expect(board.rows.map((row) => row.rank)).toEqual([1, 2, 3, 4]);
    expect(board.rows[1]).toMatchObject({ home: true, name: "Sample Barangay" });
    expect(board.own).toMatchObject({ rank: 4, declines: 3, gap: { nextRank: 3, acceptedOrdersToPass: 3 } });
  });

  it("reads a month and keeps a missing value as missing", () => {
    const board = read({ period: { kind: "month" } }, { parts: { stars: { weight: 40, value: null, normalized: 0 } } });
    expect(board.period).toBe("month");
    expect(board.own.parts.stars.value).toBeNull();
    expect(board.own.parts.acceptance).toEqual({ weight: 0, value: null, normalized: 0 });
  });

  it("is null for anything that is not a board", () => {
    expect(readShopLeaderboard(null)).toBeNull();
    expect(readShopLeaderboard({ rows: [] })).toBeNull();
    expect(readShopLeaderboard({ ...sampleBoard(), radiusKm: "5" })).toBeNull();
  });
});

describe("the board's words", () => {
  it("names the shop, the home printer and the distance as the screens do", () => {
    const board = read();
    expect(ownName(board.own)).toBe("Sample Print Hub · you");
    expect(rowName(board.rows[1])).toBe("Sample Barangay · Home");
    expect(withinLabel(5)).toBe("Within 5 km");
    expect(withinLabel(2.5)).toBe("Within 2.5 km");
    expect(scoreLabel(86.04)).toBe("86");
  });

  it("shows stars, accepted and on time, leaving out what GRIDGO has not seen", () => {
    const board = read();
    expect(ownLine(board.own)).toBe("★ 4.8 · 94% accepted · 97% on time");
    expect(rowLine(board.rows[0])).toBe("★ 4.9 · 99% accepted");
    expect(rowLine(board.rows[2])).toBe("95% accepted");
  });

  it("says the gap in accepted orders, then in points when acceptance alone cannot close it", () => {
    expect(gapLine(read())).toEqual({
      lead: "3 more accepted orders to pass ",
      rank: "#3",
      tail: ". Top 3 this month get the Top Shop badge.",
    });
    const points = gapLine(read({}, { gap: { nextRank: 3, scorePoints: 1.96, acceptedOrdersToPass: null } }));
    expect(points.lead).toBe("2 more points to pass ");
    const one = gapLine(read({}, { gap: { nextRank: 2, scorePoints: 0.04, acceptedOrdersToPass: 1 } }));
    expect(one.lead).toBe("1 more accepted order to pass ");
    const level = gapLine(read({}, { gap: { nextRank: 3, scorePoints: 0, acceptedOrdersToPass: 0 } }));
    expect(level.lead).toBe("Level on score with ");
    const first = gapLine(read({ monthlyTopCount: 5 }, { rank: 1, gap: null }));
    expect(first).toEqual({ lead: "You lead the board.", rank: null, tail: " Top 5 this month get the Top Shop badge." });
  });

  it("counts a shop under the minimum toward the board", () => {
    const board = read({ period: { kind: "month" } }, {
      rank: null,
      orderCount: 3,
      ordersToQualify: 2,
      unrankedReason: "minimum_orders_required",
    });
    expect(notRankedLine(board)).toEqual({
      progress: "3 of 5",
      rest: " Express orders this month. Accept 2 more to join the board.",
    });
    expect(qualifyProgress(board)).toBeCloseTo(0.6);
    const noPin = read({}, { rank: null, unrankedReason: "shop_location_required" });
    expect(notRankedLine(noPin).progress).toBeNull();
    expect(eligibilityLine(5)).toBe("Shops need 5 Express orders in the period to be ranked.");
  });

  it("writes the score page's headline, values, declines and rewards", () => {
    const board = read();
    expect(rankHeadline(board)).toBe("#4 within 5 km this week");
    expect(partValue("stars", board.own.parts.stars)).toBe("★ 4.8");
    expect(partValue("acceptance", board.own.parts.acceptance)).toBe("94%");
    expect(partValue("answerSpeed", board.own.parts.answerSpeed)).toBe("~20 s");
    expect(partValue("onTime", { weight: 20, value: null, normalized: 0 })).toBe("None yet");
    expect(declinesLine(3, "week")).toBe("You declined 3 orders this week. Each one went to another shop.");
    expect(declinesLine(1, "month")).toBe("You declined 1 order this month. It went to another shop.");
    expect(declinesLine(0, "week")).toBeNull();
    expect(rewardsHeading(3)).toBe("TOP 3 EACH MONTH GET");
    expect([1, 2, 3, 4].map(medalTone)).toEqual(["gold", "silver", "bronze", null]);
  });
});

describe("the Top Shop award notice", () => {
  const notice = {
    id: "ntf_1",
    type: "shop_top_award",
    title: "Monthly Top Shop awards",
    body: "The Top Shop awards for 2026-11 are ready.",
  };

  it("tells a winning shop it is a Top Shop, in its own words", () => {
    expect(awardMonth(notice.body)).toBe("November");
    expect(presentTopShopAlert(notice)?.title).toBe("Top Shop for November");
    expect(presentAlertTitle(notice)).toBe("Top Shop for November");
    expect(presentAlertBody(notice)).toMatch(/Top Shop badge on your map card/);
    expect(presentTopShopAlert({ ...notice, body: "" })?.title).toBe("Your shop is a Top Shop");
    expect(presentTopShopAlert({ ...notice, type: "other" })).toBeNull();
  });
});
