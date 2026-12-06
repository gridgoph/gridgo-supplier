import type { Order } from "@/lib/api";
import {
  canReportProgress,
  parseCount,
  progressLine,
  progressProblem,
  progressShare,
  stepDetail,
  stepTitle,
  trackerOf,
} from "@/lib/tracker";

// Local wall-clock times: the screen reads the phone's own zone, and CI runs in UTC.
const at = (time: string) => new Date(`2026-11-27T${time}:00`).toISOString();

const tracker = {
  version: 1,
  status: "printing",
  readyBy: at("15:30"),
  steps: [
    { key: "sent", status: "done", at: at("14:40") },
    { key: "accepted", status: "done", at: at("14:41"), byFirstName: "Tomas" },
    {
      key: "printing", status: "current", at: at("14:50"), byFirstName: "Rina",
      progress: { done: 60, total: 100, unit: "pages", updatedAt: at("15:02") },
    },
    { key: "ready", status: "upcoming", at: null, expectedAt: at("15:30") },
    { key: "picked_up", status: "upcoming", at: null },
  ],
};

describe("trackerOf", () => {
  it("reads GRIDGO's steps with the names of the people who took them", () => {
    const read = trackerOf({ tracker } as Partial<Order>)!;
    expect(read.steps.map((step) => step.key)).toEqual(["sent", "accepted", "printing", "ready", "picked_up"]);
    expect(read.steps[1].byFirstName).toBe("Tomas");
    expect(read.steps[2].progress).toEqual({ done: 60, total: 100, unit: "pages" });
  });

  it("draws nothing for an older GRIDGO with no tracker", () => {
    expect(trackerOf({} as Partial<Order>)).toBeNull();
    expect(trackerOf({ tracker: { steps: "x" } } as Partial<Order>)).toBeNull();
  });

  it("drops a count that does not add up rather than draw a wrong bar", () => {
    const bad = { ...tracker, steps: [{ ...tracker.steps[2], progress: { done: 120, total: 100, unit: "pages" } }] };
    expect(trackerOf({ tracker: bad } as Partial<Order>)!.steps[0].progress).toBeNull();
  });

  it("reads a name on the ready step if GRIDGO sends one", () => {
    const named = { steps: [{ key: "ready", status: "done", at: at("15:20"), byFirstName: "Rina" }] };
    expect(stepDetail(trackerOf({ tracker: named } as Partial<Order>)!.steps[0])).toMatch(/· by Rina$/);
  });
});

describe("step words", () => {
  const steps = trackerOf({ tracker } as Partial<Order>)!.steps;

  it("names who accepted and who is printing", () => {
    expect(stepDetail(steps[1])).toMatch(/^2:41\sPM · by Tomas$/);
    expect(stepDetail(steps[2])).toMatch(/^Started 2:50\sPM · Rina$/);
  });

  it("gives the promised ready time while it has not happened", () => {
    // Said in Manila time whatever the phone's zone (lib/zoneChecks proves it under others).
    const ready = { ...steps[3], expectedAt: "2026-11-27T15:30:00+08:00" };
    const sameDay = new Date("2026-11-27T12:00:00+08:00");
    expect(stepDetail(ready, sameDay)).toMatch(/^about 3:30\sPM$/);
    expect(stepDetail(steps[4], sameDay)).toBeNull();
    // Read the evening before, the time carries its day.
    expect(stepDetail(ready, new Date("2026-11-26T20:00:00+08:00"))).toMatch(/^about 3:30\sPM tomorrow$/);
  });

  it("says the rider on a delivery's ready step", () => {
    expect(stepTitle(steps[3], false)).toBe("Ready for pickup");
    expect(stepTitle(steps[3], true)).toBe("Ready for the rider");
  });
});

describe("printing progress", () => {
  it("says the count in the job's unit", () => {
    expect(progressLine({ done: 60, total: 100, unit: "pages" })).toBe("60 of 100 pages");
    expect(progressLine({ done: 0, total: 1, unit: "copies" })).toBe("0 of 1 copy");
    expect(progressShare({ done: 60, total: 100, unit: "pages" })).toBe(0.6);
  });

  it("is saved only while the job is on the press", () => {
    expect(canReportProgress({ state: "production" })).toBe(true);
    expect(canReportProgress({ state: "ready_for_dispatch" })).toBe(false);
  });

  it("names the fix before sending a count GRIDGO would refuse", () => {
    expect(progressProblem(60, 100)).toBeNull();
    expect(progressProblem(0, 100)).toBeNull();
    expect(progressProblem(120, 100)).toBe("Printed so far cannot be more than 100.");
    expect(progressProblem(10, null)).toBe("Type how many there are in total.");
    expect(progressProblem(null, 100)).toBe("Type how many are printed so far.");
    expect(progressProblem(1, 10_000_001)).toBe("That total is too large.");
  });

  it("reads typed digits only", () => {
    expect(parseCount("60")).toBe(60);
    expect(parseCount("")).toBeNull();
    expect(parseCount("1,000")).toBe(1000);
  });
});
