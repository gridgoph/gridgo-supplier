import { dayKeyDateLabel } from "@/lib/day";
import {
  changeSentence,
  demandAlertsNote,
  missedJobsPaused,
  nextOpeningRowLabel,
  nightChipLabel,
  normalizeShopStatus,
  openChoiceLabel,
  pauseLine,
  readDemandAlertLimits,
  signOf,
  statusPillLabel,
  statusSummaryRow,
  todayRange,
  type ShopStatusRecord,
} from "@/lib/shopStatus";

/** 2026-11-22 14:00 in Manila. */
const NOW = new Date("2026-11-22T06:00:00.000Z");

function raw(overrides: Record<string, unknown> = {}) {
  return {
    supplierId: "s1",
    shopName: "Test shop",
    version: 4,
    hours: {
      version: 4,
      schedule: { week: [{ weekday: 0, opensMinute: 480, closesMinute: 1080 }], closures: [] },
      temporarilyClosed: false,
      isOpenNow: true,
      nextOpeningAt: null,
      calendarAvailable: true,
    },
    todayHours: [{ opensMinute: 480, closesMinute: 1080 }],
    isOpenNow: true,
    nextOpeningAt: NOW.toISOString(),
    expressEnabled: true,
    nightJobs: "until_23",
    nightWindow: null,
    printerDemandPings: false,
    pausedUntil: null,
    ...overrides,
  };
}

function status(overrides: Record<string, unknown> = {}): ShopStatusRecord {
  const read = normalizeShopStatus(raw(overrides));
  if (!read) throw new Error("fixture did not read");
  return read;
}

describe("reading GRIDGO's shop status", () => {
  it("reads every field the sign, chips and sheet use", () => {
    const read = status();
    expect(read.version).toBe(4);
    expect(read.todayHours).toEqual([{ opensMinute: 480, closesMinute: 1080 }]);
    expect(read.expressEnabled).toBe(true);
    expect(read.nightJobs).toBe("until_23");
    expect(read.temporarilyClosed).toBe(false);
    expect(read.hours?.week).toHaveLength(1);
  });

  it("treats an unknown night mode as off and refuses a body with no version", () => {
    expect(status({ nightJobs: "until_25" }).nightJobs).toBe("off");
    expect(normalizeShopStatus({ isOpenNow: true })).toBeNull();
  });
});

describe("the open/closed sign", () => {
  it("says OPEN with today's hours, and tapping closes", () => {
    const sign = signOf(status(), NOW);
    expect(sign).toMatchObject({ open: true, word: "OPEN", line: "8 AM – 6 PM", action: "close" });
  });

  it("says the night window when GRIDGO reports one running", () => {
    const sign = signOf(
      status({
        nightWindow: { night: "2026-11-22", startsAt: "2026-11-22T10:00:00Z", endsAt: "2026-11-22T15:00:00Z" },
      }),
      NOW,
    );
    expect(sign.line).toBe("Night jobs until 11 PM");
  });

  it("says CLOSED with the next opening outside hours, and tapping goes to hours", () => {
    const sign = signOf(status({ isOpenNow: false, nextOpeningAt: "2026-11-23T00:00:00Z" }), NOW);
    expect(sign).toMatchObject({ open: false, word: "CLOSED", line: "Opens tomorrow at 8 AM", action: "hours" });
  });

  it("says a manual closure, and tapping opens", () => {
    const closed = status({ isOpenNow: false, hours: { ...raw().hours, temporarilyClosed: true } });
    expect(signOf(closed, NOW)).toMatchObject({ word: "CLOSED", line: "Closed until you open it", action: "open" });
  });

  it("puts a pause above everything else, and tapping resumes", () => {
    const paused = status({ isOpenNow: false, pausedUntil: "2026-11-22T07:00:00Z" });
    expect(signOf(paused, NOW)).toMatchObject({ word: "CLOSED", line: "Paused until 3 PM", action: "resume" });
  });

  it("ignores a pause that has already run out", () => {
    expect(signOf(status({ pausedUntil: "2026-11-22T05:00:00Z" }), NOW).word).toBe("OPEN");
  });
});

describe("words around the status", () => {
  it("says a pause to midnight as the rest of today", () => {
    expect(pauseLine("2026-11-22T16:00:00Z", NOW)).toBe("Paused for the rest of today");
  });

  it("names the night chip, and draws none while night jobs are off", () => {
    expect(nightChipLabel("until_21")).toBe("Night until 9 PM");
    expect(nightChipLabel("all_night")).toBe("Night: all night");
    expect(nightChipLabel("off")).toBeNull();
  });

  it("joins today's windows into one range", () => {
    expect(todayRange([])).toBeNull();
    expect(todayRange([{ opensMinute: 510, closesMinute: 1050 }])).toBe("8:30 AM – 5:30 PM");
  });

  it("keeps the To do pill to a few words, with Paused and Closed winning", () => {
    expect(statusPillLabel(status(), NOW)).toBe("Express on · night until 11 pm");
    expect(statusPillLabel(status({ expressEnabled: false, nightJobs: "off" }), NOW)).toBe("Express off");
    expect(statusPillLabel(status({ pausedUntil: "2026-11-22T07:00:00Z" }), NOW)).toBe("Paused");
  });

  it("says what changed after every kind of change", () => {
    expect(changeSentence({ expressEnabled: false })).toMatch(/Express is off/);
    expect(changeSentence({ nightJobs: "until_21" })).toMatch(/until 9 PM/);
    expect(changeSentence({ pause: "one_hour" })).toMatch(/Paused for 1 hour/);
    expect(changeSentence({ pause: null })).toMatch(/taking jobs again/);
    expect(changeSentence({ temporarilyClosed: true })).toMatch(/closed/);
  });
});

describe("job alerts and pause notices (report 8CBA54AF)", () => {
  const { pushTargetRoute } = jest.requireActual("@/lib/push") as typeof import("@/lib/push");
  const tap = (type: string) => pushTargetRoute({ notificationId: "ntf_1", type, orderId: null, at: "2026-11-22T13:00:00Z" });

  it("opens Open for a while? from a job alert", () => {
    expect(tap("printer_demand")).toBe("/open-for-a-while");
  });

  it("opens Clients waiting from a morning recap notice", () => {
    expect(tap("clients_waiting_recap")).toBe("/clients-waiting");
  });

  it("opens Jobs from a missed job, and Money from a settlement notice", () => {
    expect(tap("shop_missed_job")).toBe("/(tabs)/home");
    expect(tap("shop_money_settlement")).toBe("/(tabs)/money");
    expect(tap("shop_money_receipt")).toBe("/(tabs)/money");
  });
});

describe("missed jobs, the money pause and opening for a while", () => {
  const performance = {
    consecutiveMisses: 3,
    paused: true,
    missedToday: [
      { orderId: "ord_b", at: "2026-11-22T07:20:00.000Z", rerouted: true },
      { orderId: "ord_a", at: "2026-11-22T07:02:00.000Z", rerouted: false },
      { orderId: 7, at: "nope" },
    ],
    acceptance: { offered: 8, accepted: 5, declined: 0, timedOut: 3, rate: 0.625 },
  };

  it("reads GRIDGO's performance, oldest miss first, dropping rows it cannot read", () => {
    const read = normalizeShopStatus(raw({ performance, moneyPaused: false, openOptions: { minutes: [30, 60], midnight: true } }))!;
    expect(read.performance?.paused).toBe(true);
    expect(read.performance?.missedToday.map((m) => m.orderId)).toEqual(["ord_a", "ord_b"]);
    expect(read.performance?.acceptance.rate).toBe(0.625);
    expect(read.openMinutes).toEqual([30, 60]);
    expect(read.openUntilMidnight).toBe(true);
    expect(missedJobsPaused(read)).toBe(true);
  });

  it("treats an older answer as no pause and no opening choices", () => {
    const read = normalizeShopStatus(raw())!;
    expect(read.performance).toBeNull();
    expect(read.moneyPaused).toBe(false);
    expect(read.openMinutes).toEqual([]);
    expect(missedJobsPaused(read)).toBe(false);
  });

  it("reads Paused on the pill for a missed-job or unpaid-week pause", () => {
    expect(statusPillLabel(status({ moneyPaused: true }), NOW)).toBe("Paused");
    expect(statusPillLabel(status({ performance }), NOW)).toBe("Paused");
  });

  it("says what the owner's answer did", () => {
    expect(changeSentence({ missedJobs: "resume" })).toMatch(/back/);
    expect(changeSentence({ missedJobs: "closed_today" })).toMatch(/closed for today/);
    expect(changeSentence({ openFor: 60 })).toBe("Your shop is open for 1 hour.");
    expect(changeSentence({ openFor: "midnight" })).toBe("Your shop is open until 12 AM.");
    expect(openChoiceLabel(30)).toBe("30 min");
    expect(openChoiceLabel(120)).toBe("2 hours");
  });
});

describe("Screen 7 notifications and status row (api#583 A3)", () => {
  it("reads clientsWaitingNight and nightKnocks only when returned by the server", () => {
    const older = normalizeShopStatus(raw())!;
    expect(older.hasPrinterDemandPings).toBe(true);
    expect(older.clientsWaitingNight).toBeNull();
    expect(older.nightKnocks).toBeNull();

    const both = normalizeShopStatus(raw({ printerDemandPings: true, clientsWaitingNight: true, nightKnocks: false }))!;
    expect(both.printerDemandPings).toBe(true);
    expect(both.clientsWaitingNight).toBe(true);
    expect(both.nightKnocks).toBe(false);
  });

  it("formats the Closed now and Opens row from the server's nextOpeningAt", () => {
    // Sun 6 Dec 2026 11:02 Manila -> opens Mon 7 Dec 2026 08:00 Manila
    const sunday = new Date("2026-12-06T03:02:00.000Z");
    const closed = status({ isOpenNow: false, nextOpeningAt: "2026-12-07T00:00:00.000Z" });
    expect(statusSummaryRow(closed, sunday)).toEqual({
      open: false,
      label: "Closed now",
      detail: "Opens Mon 8:00 AM",
    });

    // Same day in Manila
    expect(nextOpeningRowLabel("2026-12-06T00:00:00.000Z", new Date("2026-12-05T22:30:00.000Z"))).toBe("Opens today 8:00 AM");
    // More than 6 days away
    expect(nextOpeningRowLabel("2026-12-16T00:30:00.000Z", sunday)).toBe(
      `Opens ${dayKeyDateLabel("2026-12-16")} 8:30 AM`,
    );
    // Missing opening time never invents one
    expect(statusSummaryRow(status({ isOpenNow: false, nextOpeningAt: null }), sunday)).toEqual({
      open: false,
      label: "Closed now",
      detail: null,
    });
  });

  it("builds the settings-driven demand alerts note without hard-coding numbers", () => {
    expect(demandAlertsNote(readDemandAlertLimits({ shopMoney: { demandAlertsPerDay: 3, demandRadiusMeters: 5000 } }))).toBe(
      "At most 3 pings a day, only for clients within 5 km. Turning this off means you won't know when clients are waiting.",
    );
    expect(demandAlertsNote(readDemandAlertLimits({ shopMoney: { demandAlertsPerDay: 1, demandRadiusMeters: 800 } }))).toBe(
      "At most 1 ping a day, only for clients within 800 m. Turning this off means you won't know when clients are waiting.",
    );
    expect(demandAlertsNote(readDemandAlertLimits({ shopMoney: { demandAlertsPerDay: 5, demandRadiusMeters: 2500 } }))).toBe(
      "At most 5 pings a day, only for clients within 2.5 km. Turning this off means you won't know when clients are waiting.",
    );
    expect(demandAlertsNote(readDemandAlertLimits({}))).toBe(
      "Turning this off means you won't know when clients are waiting.",
    );
  });

  it("describes notification changes cleanly", () => {
    expect(changeSentence({ printerDemandPings: true })).toMatch(/waiting to print/);
    expect(changeSentence({ printerDemandPings: false })).toMatch(/alerts are off/i);
    expect(changeSentence({ clientsWaitingNight: false })).toMatch(/Night pings are off/);
    expect(changeSentence({ nightKnocks: false })).toMatch(/Night knocks are off/);
    expect(changeSentence({ nightKnocks: true })).toMatch(/Clients can knock after 9 PM/);
  });
});
