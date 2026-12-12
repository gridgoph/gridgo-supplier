import {
  formatWaitingDistance,
  formatWaitingNeeded,
  isClientsWaitingNotice,
  normalizeClientsWaiting,
  openForChoicesForStatus,
  rawDemandVersion,
  waitingHeadline,
  waitingJobSpecs,
  waitingJobTitle,
  waitingSubline,
} from "@/lib/clientsWaiting";

describe("normalizeClientsWaiting", () => {
  it("reads job facts and rounded distance only, stripping any unexpected identity fields", () => {
    const parsed = normalizeClientsWaiting({
      count: 3,
      closed: true,
      clients: [
        {
          productType: "documents",
          paper: "a4",
          quantity: 12,
          colour: "bw",
          distanceMeters: 400,
          needed: "now",
          clientId: "usr_secret",
          clientName: "Should Never Appear",
          phone: "09170000000",
        },
        {
          productType: "plans",
          paper: "a1",
          quantity: 2,
          colour: "bw",
          planType: "whiteprint",
          distanceMeters: 600,
          needed: "now",
        },
      ],
    });

    expect(parsed).toEqual({
      count: 3,
      closed: true,
      clients: [
        {
          productType: "documents",
          paper: "a4",
          quantity: 12,
          colour: "bw",
          distanceMeters: 400,
          needed: "now",
        },
        {
          productType: "plans",
          paper: "a1",
          quantity: 2,
          colour: "bw",
          planType: "whiteprint",
          distanceMeters: 600,
          needed: "now",
        },
      ],
    });
    expect(JSON.stringify(parsed)).not.toMatch(/usr_secret|Should Never Appear|09170000000/);
  });

  it("drops malformed rows and returns null for unreadable payloads", () => {
    expect(normalizeClientsWaiting(null)).toBeNull();
    expect(normalizeClientsWaiting({})).toBeNull();
    expect(
      normalizeClientsWaiting({
        count: 0,
        closed: false,
        clients: [{ productType: "documents", quantity: 0 }, "bad"],
      }),
    ).toEqual({ count: 0, closed: false, clients: [] });
  });
});

describe("Clients waiting formatting", () => {
  it("formats distance in metres under 1 km and kilometres from 1 km up", () => {
    expect(formatWaitingDistance(400)).toBe("400 m");
    expect(formatWaitingDistance(600)).toBe("600 m");
    expect(formatWaitingDistance(1000)).toBe("1 km");
    expect(formatWaitingDistance(1200)).toBe("1.2 km");
    expect(formatWaitingDistance(8000)).toBe("8 km");
  });

  it("shows Now for Express jobs and preserves future needed-by times", () => {
    expect(formatWaitingNeeded("now")).toBe("Now");
    expect(formatWaitingNeeded("Now")).toBe("Now");
    expect(formatWaitingNeeded("")).toBe("Now");
    expect(formatWaitingNeeded(null)).toBe("Now");
    expect(formatWaitingNeeded("by 4 PM")).toBe("by 4 PM");
  });

  it("formats document and plan rows in screen 6 words", () => {
    expect(waitingJobTitle({ productType: "documents" })).toBe("Document printing");
    expect(waitingJobTitle({ productType: "plans" })).toBe("Plans");
    expect(
      waitingJobSpecs({
        productType: "documents",
        paper: "a4",
        quantity: 12,
        colour: "bw",
        distanceMeters: 400,
        needed: "now",
      }),
    ).toBe("12 pages · B&W · A4");
    expect(
      waitingJobSpecs({
        productType: "documents",
        paper: "a4",
        quantity: 1,
        colour: "colour",
        distanceMeters: 1200,
        needed: "now",
      }),
    ).toBe("1 page · colour · A4");
    expect(
      waitingJobSpecs({
        productType: "plans",
        paper: "a1",
        quantity: 2,
        colour: "bw",
        planType: "whiteprint",
        distanceMeters: 600,
        needed: "now",
      }),
    ).toBe("2 sheets · A1 Whiteprint");
    expect(
      waitingJobSpecs({
        productType: "plans",
        paper: "24x36",
        quantity: 1,
        colour: "blue",
        planType: "blue_ink",
        distanceMeters: 900,
        needed: "now",
      }),
    ).toBe("1 sheet · 24x36 Blue ink");
    expect(waitingHeadline(1)).toBe("client near you wants to print");
    expect(waitingHeadline(3)).toBe("clients near you want to print");
    expect(waitingSubline(true)).toBe("You're closed. Open now and they can send to you.");
    expect(waitingSubline(false)).toBe("You're open. Clients near you can send to you.");
  });

  it("filters Open for chips to status openOptions while keeping all three defaults before load", () => {
    expect(openForChoicesForStatus(null).map((c) => c.value)).toEqual([60, 180, "midnight"]);
    expect(openForChoicesForStatus({ openMinutes: [60], openUntilMidnight: true }).map((c) => c.value)).toEqual([
      60,
      "midnight",
    ]);
    expect(openForChoicesForStatus({ openMinutes: [180], openUntilMidnight: false }).map((c) => c.value)).toEqual([
      180,
    ]);
  });
});

describe("isClientsWaitingNotice", () => {
  it("recognizes explicit demandVersion 3 and keeps v1/v2 on Open for a while?", () => {
    expect(isClientsWaitingNotice({ type: "printer_demand", demandVersion: 3 })).toBe(true);
    expect(isClientsWaitingNotice({ type: "printer_demand", demandVersion: "3" })).toBe(true);
    expect(isClientsWaitingNotice({ type: "printer_demand", demandVersion: 2 })).toBe(false);
    expect(isClientsWaitingNotice({ type: "printer_demand", demandVersion: 1 })).toBe(false);
    expect(rawDemandVersion({ demandVersion: "3" })).toBe(3);
    expect(rawDemandVersion({ demandVersion: 2 })).toBe(2);
    expect(rawDemandVersion({})).toBeNull();
  });

  it("recognizes S5 inbox rows without demandVersion and leaves older pushes untouched", () => {
    expect(
      isClientsWaitingNotice({
        type: "printer_demand",
        title: "3 clients near you want to print now",
        body: "You're closed. 12 pages B&W, 2 A1 plans and 1 page colour. Nearest is 400 m away.",
      }),
    ).toBe(true);
    expect(
      isClientsWaitingNotice({
        type: "printer_demand",
        title: "A client needs plans now",
        body: "2 sheets A1 Whiteprint, 600 m from your shop. Open now and the job can be yours.",
      }),
    ).toBe(true);
    expect(
      isClientsWaitingNotice({
        type: "printer_demand",
        title: "Jobs waiting while you are closed",
        body: "A client nearby is looking for printing. Open Jobs to choose your availability.",
      }),
    ).toBe(false);
    expect(
      isClientsWaitingNotice({
        type: "printer_demand",
        title: "A nearby client needs prints",
        body: "A client nearby is looking for printing. Open Jobs to choose your availability.",
      }),
    ).toBe(false);
    expect(isClientsWaitingNotice({ type: "shop_missed_job", demandVersion: 3 })).toBe(false);
  });
});
