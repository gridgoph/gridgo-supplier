import * as api from "@/lib/api";
import { expiryLabel, offerReply, orderFlowOn, priceUnit, requestDay, requestExpired, requestState, type Deal, type PrintJob } from "@/lib/printRequests";
import { resetServerClock } from "@/lib/serverClock";

const now = new Date("2026-12-15T16:00:00Z");
const ready = new Date("2026-12-16T16:00:00Z");

it("requires a literal on, including when old settings have no release switch", () => {
  for (const settings of [null, {}, { newOrderFlow: {} }, { newOrderFlow: { enabled: false } }]) {
    expect(orderFlowOn(settings)).toBe(false);
  }
  expect(orderFlowOn({ newOrderFlow: { enabled: true } })).toBe(true);
});

it("sends a confirmed unit cost in centavos, never a payable total or a client counter", () => {
  expect(offerReply("offer", "200.05", ready, "  Matte  ", now)).toEqual({
    reply: { action: "offer", unitMinor: 20005, readyAt: ready.toISOString(), note: "Matte" },
  });
  expect(offerReply("offer", "", ready, "", now)).toEqual({ reply: { action: "offer", readyAt: ready.toISOString() } });
  expect(offerReply("schedule", "200", ready, "", now)).toEqual({ reply: { action: "schedule", readyAt: ready.toISOString() } });
  for (const price of ["0", "0.00", "7.999", "-4", "9007199254740992"]) {
    expect(offerReply("offer", price, ready, "", now).error).toBeTruthy();
  }
  for (const time of [now, null, new Date(NaN)]) expect(offerReply("schedule", "", time, "", now).error).toBeTruthy();
});

it("does not pick a unit from mixed anonymous client rates", () => {
  const job = { service: { rates: [{ unit: "per box of 50" }] } } as PrintJob;
  expect(priceUnit(job)).toBe("per box of 50");
  job.service.rates.push({ unit: "per piece" });
  expect(priceUnit(job)).toBe("per listed unit");
});

it("uses the Manila day, shows short windows in seconds and distinguishes expiry from checkout", () => {
  resetServerClock();
  const deal = { status: "agreed", expiresAt: now.toISOString() } as Deal;
  expect(requestDay("2026-12-16")).toMatch(/16/);
  expect(expiryLabel(new Date(+now + 59000).toISOString(), now)).toBe("0:59 left");
  expect(requestState(deal, now)).toBe("expired");
  expect(requestState({ ...deal, orderId: "placed" }, now)).toBe("ordered");
  resetServerClock(0, false);
  expect(requestExpired(deal.expiresAt, now)).toBe(false);
  expect(requestState({ ...deal, status: "expired" }, now)).toBe("expired");
});

it("uses only scoped supplier request routes, with a version and an idempotency key on reply", async () => {
  const mock = jest.spyOn(global, "fetch")
    .mockResolvedValueOnce(new Response('{"requests":[]}'))
    .mockResolvedValueOnce(new Response('{"deal":{"version":2},"request":{}}'))
    .mockResolvedValueOnce(new Response('{"deal":{"version":3}}'));
  api.setToken("fixture");
  try {
    expect(await api.listPrintRequests()).toEqual([]);
    expect((await api.getPrintRequest("a/b")).deal.version).toBe(2);
    expect(await api.replyToPrintRequest("a/b", 2, { action: "check" }, "unique")).toEqual({ version: 3 });
    expect(mock.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      "/supplier/order-flow/requests", "/supplier/order-flow/requests/a%2Fb", "/supplier/order-flow/requests/a%2Fb/reply",
    ]);
    expect(mock.mock.calls[2][1]).toMatchObject({
      headers: { "Idempotency-Key": "unique", "X-GRIDGO-Role": "supplier" },
      method: "POST", body: JSON.stringify({ expectedVersion: 2, action: "check" }),
    });
  } finally {
    mock.mockRestore();
    api.setToken(null);
  }
});

it("previews shop earnings for one supplier request without posting a reply", async () => {
  const mock = jest.spyOn(global, "fetch").mockResolvedValueOnce(new Response('{"shopPayMinor":39150}'));
  const input = { expectedVersion: 3, unitMinor: 1250, readyAt: ready.toISOString() };
  api.setToken("fixture");
  try {
    expect(await api.previewNewOrderOffer("a/b", input, new AbortController().signal)).toEqual({ shopPayMinor: 39150 });
    expect(mock).toHaveBeenCalledTimes(1);
    const [url, init] = mock.mock.calls[0];
    expect(new URL(String(url)).pathname).toBe("/supplier/one-order-flow/requests/a%2Fb/offer-preview");
    expect(init).toMatchObject({
      headers: { "X-GRIDGO-Role": "supplier" }, method: "POST", body: JSON.stringify(input),
    });
  } finally {
    mock.mockRestore();
    api.setToken(null);
  }
});
