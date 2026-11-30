import { missedJobLines, pausedCard, performanceLabel } from "@/lib/missedJobs";
import { readShopMoney } from "@/lib/shopMoney";
import {
  dueLine,
  dueState,
  overdueRuleLine,
  pausedBanner,
  payButton,
  payToReopenLine,
  readShopMoneyRules,
  readWeeklySettlement,
  receiptReferenceIssue,
  receiptSentLine,
  settlementView,
  weekLabel,
} from "@/lib/weeklySettlement";

/** Invented sample shop figures, the report's own: ₱340 fees on 42 cash orders, ₱210 offset from 9 QR orders. */
const RUN = {
  supplierId: "sup_sample",
  period: { start: "2026-11-23", end: "2026-11-30", runAt: "2026-11-30T08:00:00.000Z", deadlineAt: "2026-11-30T15:59:59.999Z" },
  cashOrderCount: 42,
  cashFeesMinor: 34000,
  qrOrderCount: 9,
  qrEarningsMinor: 21000,
  offsetMinor: 21000,
  payGridgoMinor: 13000,
  amountMinor: 0,
  items: [],
};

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

describe("the weekly settlement rules", () => {
  it("reads GRIDGO's switches and numbers", () => {
    expect(readShopMoneyRules({ ...RULES, payoutTime: "16:00" })).toEqual(RULES);
  });

  it("is null on an API without weekly settlement, so Money stays daily", () => {
    expect(readShopMoneyRules({ payoutTime: "16:00" })).toBeNull();
    expect(readShopMoneyRules(null)).toBeNull();
  });

  it("says the overdue rule only while the pause is on", () => {
    expect(overdueRuleLine(RULES)).toBe(
      "Not paid by Monday 11:59 PM → new orders pause until it's paid. Jobs you already accepted keep going.",
    );
    expect(overdueRuleLine({ ...RULES, overduePauseEnabled: false })).toBeNull();
  });

  it("says how a paused shop gets back on the map, from GRIDGO's review hours", () => {
    expect(payToReopenLine(RULES)).toBe(
      "Pay by QR Ph and add the receipt. GRIDGO checks within 3 min (8 AM–5 PM), then you're back on the map.",
    );
  });
});

describe("the settlement card", () => {
  const run = readWeeklySettlement(RUN)!;

  it("reads the shop's line in GRIDGO's last weekly run", () => {
    expect(run).toMatchObject({ cashOrderCount: 42, cashFeesMinor: 34000, qrOrderCount: 9, offsetMinor: 21000, payGridgoMinor: 13000 });
    expect(weekLabel(run.period)).toBe("week of Nov 23–29");
    expect(weekLabel({ start: "2026-11-30", end: "2026-12-07" })).toBe("week of Nov 30 – Dec 6");
    expect(readWeeklySettlement({ period: {} })).toBeNull();
    expect(readWeeklySettlement(null)).toBeNull();
  });

  it("nets the cash fees against the QR share: You pay GRIDGO ₱130", () => {
    const view = settlementView(run, 13000);
    expect(view.heading).toBe("You pay GRIDGO");
    expect(view.amount).toBe("₱130");
    expect(view.rows.map((r) => [r.label, r.amount])).toEqual([
      ["GRIDGO fees on 42 cash orders", "₱340"],
      ["Less: your share of 9 QR orders", "– ₱210"],
    ]);
    expect(view.totalLabel).toBe("You pay");
    expect(view.total).toBe("₱130");
    expect(view.explanation).toMatch(/^Students paid you cash, including GRIDGO's fee/);
  });

  it("names an earlier unpaid balance instead of a sum that does not add up", () => {
    const view = settlementView(run, 15000);
    expect(view.rows.at(-1)).toEqual({ label: "Earlier balance", amount: "₱20", tone: "plain" });
  });

  it("says GRIDGO pays the shop when the QR share is larger", () => {
    const more = readWeeklySettlement({ ...RUN, qrEarningsMinor: 50000, offsetMinor: 34000, payGridgoMinor: 0, amountMinor: 16000 })!;
    const view = settlementView(more, null);
    expect(view.direction).toBe("gridgo_pays");
    expect(view.heading).toBe("GRIDGO pays you");
    expect(view.amount).toBe("₱160");
  });

  it("counts the days left, then the days overdue, on Manila's calendar", () => {
    const deadline = "2026-11-30T15:59:59.999Z"; // Mon, Nov 30, 11:59 PM Manila
    expect(dueLine(dueState(deadline, new Date("2026-11-27T02:00:00.000Z"))!)).toBe("Due Mon, Nov 30 · 3 days left");
    expect(dueLine(dueState(deadline, new Date("2026-11-29T02:00:00.000Z"))!)).toBe("Due Mon, Nov 30 · 1 day left");
    expect(dueLine(dueState(deadline, new Date("2026-11-30T10:00:00.000Z"))!)).toBe("Due Mon, Nov 30 · due today");
    expect(dueLine(dueState(deadline, new Date("2026-12-02T02:00:00.000Z"))!)).toBe("Overdue 2 days");
    expect(dueState(null)).toBeNull();
  });

  it("words the paused banner and the pay button", () => {
    expect(pausedBanner(13000, "2026-11-30")).toEqual({
      title: "New orders paused",
      body: "Your ₱130 was due Mon, Nov 30. Students can't find you on the map until you pay.",
    });
    expect(payButton(13000, "XYZ Pay")).toEqual({ label: "Pay ₱130 by QR Ph", hint: "Bayri karon · Powered by XYZ Pay" });
    expect(payButton(13000, null).hint).toBe("Bayri karon");
  });

  it("reads the weekly request and its receipt from GET /me/shop-money", () => {
    const read = readShopMoney({
      balances: { owedMinor: 0, owingMinor: 13000, paused: true },
      weeklySettlement: RUN,
      payGridgo: {
        requestId: "smv_1",
        amountMinor: 13000,
        reference: "GG-SAMPLE",
        weekly: true,
        deadlineAt: RUN.period.deadlineAt,
        receipt: { reference: "EXAMPLE-001", submittedAt: "2026-12-02T01:00:00.000Z", reviewBy: "2026-12-02T01:03:00.000Z" },
      },
    })!;
    expect(read.weeklySettlement?.payGridgoMinor).toBe(13000);
    expect(read.payGridgo?.weekly).toBe(true);
    expect(read.payGridgo?.receipt?.reference).toBe("EXAMPLE-001");
    expect(receiptSentLine(read.payGridgo!.receipt!.reviewBy, new Date("2026-12-02T01:00:30.000Z"))).toBe(
      "Receipt sent. GRIDGO checks it by 9:03 AM.",
    );
  });

  it("asks for the receipt's reference number", () => {
    expect(receiptReferenceIssue("  ")).toMatch(/reference number/);
    expect(receiptReferenceIssue("EXAMPLE-001")).toBeNull();
  });
});

describe("the missed-job pause", () => {
  const performance = {
    consecutiveMisses: 3,
    paused: true,
    missedToday: [{ orderId: "ord_3ff0128e105a", at: "2026-11-27T07:02:00.000Z", rerouted: true }],
    acceptance: { offered: 8, accepted: 5, declined: 0, timedOut: 3, rate: 0.62 },
  };

  it("keeps the report's words, Bisaya line included", () => {
    expect(pausedCard(3)).toEqual({
      title: "We paused your shop",
      body: "You missed 3 jobs in a row, so students were sent to other shops. Gi-pause namo ang imong shop.",
    });
  });

  it("names a missed job by its reference and never guesses the other shop", () => {
    expect(missedJobLines(performance.missedToday[0], 60)).toEqual({
      title: "Job 3FF0-128E-105A",
      detail: "3:02 PM · no answer in 60 s · went to another shop",
    });
    expect(missedJobLines({ ...performance.missedToday[0], rerouted: false }, 60).detail).toBe("3:02 PM · no answer in 60 s");
  });

  it("bands this week's accept rate", () => {
    expect(performanceLabel(performance)).toEqual({ band: "low", label: "Low · 62%", percent: 62 });
    expect(performanceLabel({ ...performance, acceptance: { ...performance.acceptance, rate: 0.95 } })?.label).toBe("Good · 95%");
    expect(performanceLabel({ ...performance, acceptance: { ...performance.acceptance, rate: null } })).toBeNull();
  });
});
