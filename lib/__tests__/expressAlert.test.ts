import type { Order } from "@/lib/api";
import { acceptWindow } from "@/lib/acceptWindow";
import { expressAlertPath, expressAlertSummary, expressPrintRows, initialOf } from "@/lib/expressAlert";
import { isAcceptFirstExpress } from "@/lib/expressOrder";
import { parsePushData, pushTargetRoute } from "@/lib/push";

const print = (fileId: string, pages: number, copies = 1, colour: "bw" | "colour" = "bw") => ({
  fileId, pages: { total: pages, range: null, printed: pages }, copies, colour, paper: "a4", sides: "one", layout: "fit_to_paper", note: "",
});

const order = (prints: unknown[], extra: Record<string, unknown> = {}) =>
  ({
    title: "Express print", supplierPriceMinor: 10800, orderType: "express", fulfillmentMode: "pickup",
    expressOrder: { acceptFlow: 2, printSettings: prints },
    ...extra,
  }) as unknown as Order;

describe("what the alert says", () => {
  it("one file: its name, pages per copy, paper, colour and copies, and the printing price", () => {
    expect(expressAlertSummary(order([print("f1", 12, 3)]), { f1: "Sample-Quotation.pdf" })).toEqual({
      overline: "CLIENT · PICK UP",
      title: "Sample-Quotation.pdf",
      specs: "12 pages · A4 · B&W · 3 copies",
      printingMinor: 10800,
    });
  });

  it("falls back to the job's title until the file name is read", () => {
    expect(expressAlertSummary(order([print("f1", 1)])).title).toBe("Express print");
    expect(expressAlertSummary(order([print("f1", 1)])).specs).toBe("1 page · A4 · B&W · 1 copy");
  });

  it("several files: how many, every printed page, and mixed colour said plainly", () => {
    const summary = expressAlertSummary(order([print("f1", 2, 2), print("f2", 3, 1, "colour")], { fulfillmentMode: "delivery" }));
    expect(summary.overline).toBe("CLIENT · RIDER DELIVERY");
    expect(summary.title).toBe("2 files");
    expect(summary.specs).toBe("7 pages · A4 · B&W and colour");
  });

  it("never shows a price GRIDGO did not send", () => {
    expect(expressAlertSummary(order([print("f1", 1)], { supplierPriceMinor: undefined })).printingMinor).toBeNull();
  });

  it("puts a letter in the badge", () => {
    expect(initialOf("dana")).toBe("D");
    expect(initialOf("  ")).toBe("G");
    expect(initialOf(null)).toBe("G");
  });
});

describe("accept-first", () => {
  it("is GRIDGO's acceptFlow 2 on an Express order only", () => {
    expect(isAcceptFirstExpress(order([]))).toBe(true);
    expect(isAcceptFirstExpress(order([], { expressOrder: {} }))).toBe(false);
    expect(isAcceptFirstExpress(order([], { orderType: "standard" }))).toBe(false);
  });

  it("counts the minute down as a minute: the bar drains and only the last seconds are closing", () => {
    const now = new Date("2026-11-30T03:00:30Z");
    const window = acceptWindow(
      {
        state: "supplier_assigned",
        shopRecovery: null,
        shopAcceptance: {
          assignedAt: "2026-11-30T03:00:00Z", deadlineAt: "2026-11-30T03:01:00Z",
          windowSeconds: 60, status: "pending",
        } as Order["shopAcceptance"],
      },
      now,
    );
    expect(window).toMatchObject({ kind: "running", remainingMs: 30_000, elapsed: 0.5, closing: false });
    const late = acceptWindow(
      {
        state: "supplier_assigned",
        shopRecovery: null,
        shopAcceptance: {
          assignedAt: "2026-11-30T03:00:00Z", deadlineAt: "2026-11-30T03:01:00Z",
          windowSeconds: 60, status: "pending",
        } as Order["shopAcceptance"],
      },
      new Date("2026-11-30T03:00:50Z"),
    );
    expect(late).toMatchObject({ kind: "running", closing: true });
  });
});

describe("a tapped offer push", () => {
  it("opens the alert for that order", () => {
    const data = parsePushData({ notificationId: "ntf_1", type: "shop_express_offer", orderId: "ord 1" });
    expect(pushTargetRoute(data)).toBe(expressAlertPath("ord 1"));
    expect(expressAlertPath("ord 1")).toBe("/express-offer?orderId=ord%201");
  });
});

describe("Express money", () => {
  it("writes whole pesos without centavos and keeps them otherwise", () => {
    const { formatPhpShort } = jest.requireActual<typeof import("@/lib/money")>("@/lib/money");
    expect(formatPhpShort(10800)).toBe("₱108");
    expect(formatPhpShort(4350)).toBe("₱43.50");
    expect(formatPhpShort(123400)).toBe("₱1,234");
  });
});

describe("expressPrintRows: the full-colour line (report 14BC3220, image 4)", () => {
  const colourOrder = (print: Record<string, unknown>) =>
    ({
      title: "Express print",
      orderType: "express",
      expressOrder: {
        printSettings: [{ fileId: "f1", pages: { total: 12, range: null, printed: 12 }, copies: 2, colour: "colour", paper: "a4", ...print }],
      },
    }) as unknown as Order;

  it("counts GRIDGO's Full pages once per page, never per copy, and never calls them photos", () => {
    const [row] = expressPrintRows(colourOrder({ pagePricing: { counts: { bw: 1, light: 3, full: 8 }, pages: [] } }));
    expect(row.colour).toBe("8 pages full colour");
    expect(row.specs).toBe("12 pages · A4 · Colour · 2 copies");
  });

  it("reads Staff's page mix the same way, with no money in it", () => {
    expect(expressPrintRows(colourOrder({ pageMix: { counts: { bw: 11, light: 0, full: 1 }, pages: [] } }))[0].colour).toBe("1 page full colour");
  });

  it("draws nothing when GRIDGO sent no tiers, none is Full, or the file prints B&W", () => {
    expect(expressPrintRows(colourOrder({}))[0].colour).toBeNull();
    expect(expressPrintRows(colourOrder({ pagePricing: { counts: { bw: 4, light: 8, full: 0 } } }))[0].colour).toBeNull();
    expect(expressPrintRows(colourOrder({ colour: "bw", pagePricing: { counts: { full: 3 } } }))[0].colour).toBeNull();
  });
});
