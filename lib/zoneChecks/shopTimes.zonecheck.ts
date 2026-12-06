import { acceptWindowLine } from "@/lib/acceptWindow";
import { expressDueLine } from "@/lib/todo";
import { stepDetail } from "@/lib/tracker";

/**
 * Shop-facing times are Asia/Manila whatever zone the phone is set to.
 * Run by `lib/__tests__/shopTimesInOtherZones.test.ts` under TZ=UTC and
 * TZ=America/Los_Angeles: at 11:50 PM on 6 Dec in Davao, a job due at 12:10 AM
 * on 7 Dec reads "12:10 AM tomorrow" — never "4:10 PM" (UTC) or "8:10 AM"
 * (Los Angeles), which is what the device zone gave.
 */
const NOW = new Date("2026-12-06T23:50:00+08:00");
const AFTER_MIDNIGHT = "2026-12-07T00:10:00+08:00";
const BEFORE_MIDNIGHT = "2026-12-06T23:58:00+08:00";
const LATER = "2026-12-09T09:00:00+08:00";

it(`runs in a zone other than Manila (${process.env.TZ})`, () => {
  expect(new Date(AFTER_MIDNIGHT).getHours()).not.toBe(0);
});

it("says an Express job's time on Home and Print in Manila, with its Manila day", () => {
  expect(expressDueLine({ fulfillmentMode: "delivery", readyBy: AFTER_MIDNIGHT }, NOW)).toBe("Rider at 12:10 AM tomorrow");
  expect(expressDueLine({ fulfillmentMode: "pickup", readyBy: BEFORE_MIDNIGHT }, NOW)).toBe("Client at 11:58 PM");
  expect(expressDueLine({ fulfillmentMode: "pickup", readyBy: LATER }, NOW)).toBe("Client at Wed, Dec 9, 9:00 AM");
});

it("says the accept-by time in Manila", () => {
  const deadlineAt = new Date(AFTER_MIDNIGHT);
  expect(acceptWindowLine({ kind: "spans_closed", deadlineAt } as never, NOW)).toBe("Answer by 12:10 AM tomorrow");
});

it("says the tracker's upcoming ready time in Manila", () => {
  const step = { key: "ready", status: "upcoming", at: null, expectedAt: AFTER_MIDNIGHT, byFirstName: null, progress: null } as const;
  expect(stepDetail(step, NOW)).toBe("about 12:10 AM tomorrow");
});
