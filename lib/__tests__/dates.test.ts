import { formatClockTime, formatDeadlineFull, formatDeadlineTime, formatDueTime, formatRelativeDay, shopDueAt } from "@/lib/dates";

describe("formatRelativeDay", () => {
  const now = new Date("2026-08-08T12:00:00+08:00");

  it("labels today and tomorrow", () => {
    expect(formatRelativeDay("2026-08-08T17:00:00+08:00", now)).toBe("Today");
    expect(formatRelativeDay("2026-08-09T09:00:00+08:00", now)).toBe("Tomorrow");
  });

  it("flags overdue days", () => {
    expect(formatRelativeDay("2026-08-06T09:00:00+08:00", now)).toBe("2 days overdue");
  });
});

describe("formatClockTime", () => {
  it("shows the local clock with seconds, in the same locale as other times", () => {
    const stamp = formatClockTime(new Date(2026, 8, 1, 12, 59, 30));
    expect(stamp).toMatch(/12:59:30/);
    expect(stamp).toMatch(/PM/i);
  });

  it("can drop seconds when the clock should sit still", () => {
    const stamp = formatClockTime(new Date(2026, 8, 1, 12, 59, 30), { seconds: false });
    expect(stamp).toMatch(/12:59/);
    expect(stamp).not.toMatch(/12:59:30/);
  });
});

describe("shopDueAt", () => {
  it("is the shop's own readyBy", () => {
    expect(shopDueAt({ readyBy: "2026-08-10T09:00:00+08:00" })).toBe("2026-08-10T09:00:00+08:00");
  });

  it("never falls back to the client's deadline or promised date", () => {
    const clientDated = { readyBy: null, promisedDate: "2026-08-12T17:00:00+08:00", deadline: "2026-08-13T09:00:00+08:00" };
    expect(shopDueAt(clientDated)).toBeNull();
    const blankReadyBy = { readyBy: "", deadline: "2026-08-13T09:00:00+08:00" };
    expect(shopDueAt(blankReadyBy)).toBeNull();
    expect(shopDueAt({})).toBeNull();
  });
});

describe("formatDueTime", () => {
  // e2e dev run, 6 Dec: "Rider at 9:38 PM" meant the next day.
  const now = new Date(2026, 11, 6, 12, 0);
  const at = (day: number, hour: number, minute: number) => new Date(2026, 11, day, hour, minute).toISOString();

  it("is the bare time today", () => {
    expect(formatDueTime(at(6, 21, 38), now)).toBe(formatDeadlineTime(at(6, 21, 38)));
  });

  it("says tomorrow", () => {
    expect(formatDueTime(at(7, 21, 38), now)).toBe(`${formatDeadlineTime(at(7, 21, 38))} tomorrow`);
  });

  it("names the day further out", () => {
    expect(formatDueTime(at(8, 10, 0), now)).toBe(formatDeadlineFull(at(8, 10, 0)));
  });

  it("is empty without a time", () => {
    expect(formatDueTime(null, now)).toBe("");
  });
});
