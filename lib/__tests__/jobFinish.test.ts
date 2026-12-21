import { byFinishedNewest, isTerminalJob, jobFinish, TERMINAL_JOB_STATES } from "@/lib/jobFinish";
import { formatDueFull } from "@/lib/dates";

const DELIVERED_AT = "2026-12-18T06:36:00.000Z";

const tracker = (key: "delivered" | "picked_up", at: string | null) => ({
  version: 1,
  status: key,
  steps: [
    { key: "sent", status: "done", at: "2026-12-17T01:00:00.000Z" },
    { key: "ready", status: "done", at: "2026-12-18T02:00:00.000Z" },
    { key, status: "done", at },
  ],
});

describe("isTerminalJob", () => {
  it("uses GRIDGO's terminal set: completed, payout_released, cancelled", () => {
    expect([...TERMINAL_JOB_STATES].sort()).toEqual(["cancelled", "completed", "payout_released"]);
    for (const state of TERMINAL_JOB_STATES) expect(isTerminalJob({ state })).toBe(true);
    for (const state of ["delivered", "issue_window_open", "production", "rider_assigned", "awaiting_collection"]) {
      expect(isTerminalJob({ state })).toBe(false);
    }
  });
});

describe("jobFinish", () => {
  it("reads the delivered time from the tracker GRIDGO serves the shop", () => {
    const finish = jobFinish({ state: "payout_released", refundDisposition: null, tracker: tracker("delivered", DELIVERED_AT) });
    expect(finish).toEqual({ kind: "delivered", at: DELIVERED_AT, label: `Delivered ${formatDueFull(DELIVERED_AT)}` });
  });

  it("says Collected on a pickup order", () => {
    expect(jobFinish({ state: "completed", refundDisposition: null, tracker: tracker("picked_up", DELIVERED_AT) })?.kind).toBe("collected");
  });

  it("falls back like the API on an older payload: check window, then the first delivered entry", () => {
    expect(
      jobFinish({ state: "completed", refundDisposition: null, fulfillmentMode: "delivery", issueWindowOpenedAt: DELIVERED_AT, timeline: [] })?.at,
    ).toBe(DELIVERED_AT);
    expect(
      jobFinish({
        state: "payout_released",
        refundDisposition: null,
        timeline: [
          { at: "2026-12-18T01:00:00.000Z", state: "production", note: "" },
          { at: DELIVERED_AT, state: "delivered", note: "" },
          { at: "2026-12-18T09:00:00.000Z", state: "completed", note: "" },
        ],
      }),
    ).toEqual({ kind: "finished", at: DELIVERED_AT, label: `Finished ${formatDueFull(DELIVERED_AT)}` });
  });

  it("says the word without a time when GRIDGO sent none", () => {
    expect(jobFinish({ state: "completed", refundDisposition: null, fulfillmentMode: "delivery", timeline: [] })?.label).toBe("Delivered");
  });

  it("names a cancellation and its time", () => {
    const at = "2026-12-18T03:00:00.000Z";
    expect(jobFinish({ state: "cancelled", refundDisposition: null, cancelledAt: at })?.label).toBe(`Cancelled ${formatDueFull(at)}`);
    expect(jobFinish({ state: "cancelled", refundDisposition: null, timeline: [{ at, state: "cancelled", note: "" }] })?.at).toBe(at);
  });

  it("leaves live and refund-stopped work alone", () => {
    for (const state of ["production", "ready_for_dispatch", "rider_assigned", "awaiting_collection"]) {
      expect(jobFinish({ state, refundDisposition: null })).toBeNull();
    }
    expect(jobFinish({ state: "production", refundDisposition: "refund_full" as never })).toBeNull();
  });
});

describe("byFinishedNewest", () => {
  it("puts the newest finish first and an undated one last", () => {
    const rows = [
      { id: "a", state: "completed", refundDisposition: null, issueWindowOpenedAt: "2026-12-10T00:00:00.000Z" },
      { id: "b", state: "completed", refundDisposition: null },
      { id: "c", state: "payout_released", refundDisposition: null, issueWindowOpenedAt: "2026-12-18T00:00:00.000Z" },
    ];
    expect(byFinishedNewest(rows).map((row) => row.id)).toEqual(["c", "a", "b"]);
  });
});
