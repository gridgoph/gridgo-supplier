import { noteServerDate, resetServerClock, serverClockKnown, serverClockOffsetMs, serverNow } from "@/lib/serverClock";

afterEach(() => resetServerClock());

describe("GRIDGO's clock", () => {
  const sentAt = Date.parse("2026-12-03T00:00:00.000Z");

  it("is unknown until an answer's Date header is read — a browser never reads one", () => {
    resetServerClock(0, false);
    expect(serverClockKnown()).toBe(false);
    noteServerDate(null, sentAt, sentAt + 200);
    expect(serverClockKnown()).toBe(false);
    noteServerDate(new Date(sentAt).toUTCString(), sentAt, sentAt + 5_000);
    expect(serverClockKnown()).toBe(false);
    noteServerDate(new Date(sentAt).toUTCString(), sentAt, sentAt + 300);
    expect(serverClockKnown()).toBe(true);
  });

  it("reads a phone running a minute fast from the answer's Date header", () => {
    // The phone says 00:01:00; GRIDGO's answer says 00:00:00.
    noteServerDate(new Date(sentAt).toUTCString(), sentAt + 60_000, sentAt + 60_200);
    expect(serverClockOffsetMs()).toBeGreaterThan(-60_000);
    expect(serverClockOffsetMs()).toBeLessThan(-59_000);
  });

  it("treats under a second as the header's own rounding", () => {
    noteServerDate(new Date(sentAt).toUTCString(), sentAt, sentAt + 300);
    expect(serverClockOffsetMs()).toBe(0);
  });

  it("ignores a slow trip, a missing header and a header it cannot read", () => {
    noteServerDate(new Date(sentAt).toUTCString(), sentAt + 60_000, sentAt + 70_000);
    noteServerDate(null, sentAt, sentAt + 100);
    noteServerDate("not a date", sentAt, sentAt + 100);
    expect(serverClockOffsetMs()).toBe(0);
  });

  it("puts now on GRIDGO's clock", () => {
    resetServerClock(-60_000);
    const before = Date.now();
    expect(serverNow().getTime()).toBeLessThanOrEqual(before - 59_000);
  });
});
