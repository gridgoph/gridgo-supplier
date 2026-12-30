import { goesToNextShop } from "@/lib/expressAlert";
import { knockRows, knockState, knockTarget, minutesLeft, waitingKnocks } from "@/lib/knock";

const now = new Date("2026-12-12T08:00:00Z");

it("reads a documents knock with two prints into the screen's rows", () => {
  const rows = knockRows({
    id: "k",
    status: "waiting",
    job: { productType: "documents", fulfillmentMode: "delivery", items: [{ paper: "a4", colour: "bw", quantity: 12 }, { paper: "long", colour: "colour", quantity: 1 }] },
    listPriceMinor: 15050,
  });
  expect(rows.map((row) => [row.label, row.value])).toEqual([
    ["Job", "Documents · B&W and Colour"],
    ["Size and qty", "A4 · 12 pages, Long · 1 page"],
    ["Get it", "A rider delivers it"],
    ["Needed", "Now"],
    ["Your price", "₱150.50 · from your list"],
  ]);
});

it("drops the price row when GRIDGO sends no price", () => {
  expect(knockRows({ id: "k", status: "waiting", job: null }).map((row) => row.key)).toEqual(["job", "size", "handoff", "needed"]);
});

it("counts minutes up and expires on the phone clock", () => {
  expect(minutesLeft({ expiresAt: "2026-12-12T08:12:30Z" }, now)).toBe(13);
  expect(knockState({ status: "waiting", expiresAt: "2026-12-12T08:00:00Z" }, now)).toBe("expired");
  expect(knockState({ status: "something_new" }, now)).toBe("closed");
});

it("opens one knock by id, or the list for a grouped notice", () => {
  expect(knockTarget({ knockId: "knk 1" })).toBe("/knock/knk%201");
  expect(knockTarget({})).toBe("/knocks");
});

it("never promises a next shop on a knock's job (CEO answer Q2 A)", () => {
  expect(goesToNextShop({ expressOrder: { fromKnock: true } } as never)).toBe(false);
  expect(goesToNextShop({ expressOrder: {} } as never)).toBe(true);
});

it("counts waiting Knocks beyond the visible page and ignores expired rows", () => {
  const knocks = [{ id: "expired", status: "waiting", expiresAt: now.toISOString() }, { id: "answered", status: "accepted" }];
  expect(waitingKnocks({ count: 2, knocks }, now)).toBe(0);
  expect(waitingKnocks({ count: 3, knocks }, now)).toBe(1);
});
