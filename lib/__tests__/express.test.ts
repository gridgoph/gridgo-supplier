import { acceptWindowWords, expressSwitchHint, isExpressOrder, readAcceptanceSeconds } from "@/lib/express";

describe("Express", () => {
  it("reads an order as Express only when checkout said so", () => {
    expect(isExpressOrder({ express: true })).toBe(true);
    expect(isExpressOrder({ express: false })).toBe(false);
    // Orders placed before Express carry no field.
    expect(isExpressOrder({})).toBe(false);
    expect(isExpressOrder(null)).toBe(false);
  });
});

describe("the Express switch's accept window", () => {
  it("names the window GRIDGO sends, never a fixed five minutes", () => {
    expect(expressSwitchHint(60)).toBe(
      "Nearby clients send files to print now. You get 60 seconds to accept each one.",
    );
    expect(expressSwitchHint(300)).toContain("You get 5 minutes to accept each one.");
  });

  it("says no figure until GRIDGO has said one", () => {
    const hint = expressSwitchHint(null);
    expect(hint).not.toMatch(/\d/);
    expect(hint).toContain("short time to accept");
  });

  it("words seconds, minutes and hours plainly", () => {
    expect(acceptWindowWords(45)).toBe("45 seconds");
    expect(acceptWindowWords(60)).toBe("60 seconds");
    expect(acceptWindowWords(90)).toBe("90 seconds");
    expect(acceptWindowWords(120)).toBe("2 minutes");
    expect(acceptWindowWords(150)).toBe("150 seconds");
    expect(acceptWindowWords(3600)).toBe("1 hour");
  });

  it("reads shopMoney.acceptanceSeconds only when it is a positive whole count", () => {
    expect(readAcceptanceSeconds({ acceptanceSeconds: 60 })).toBe(60);
    expect(readAcceptanceSeconds({ acceptanceSeconds: 0 })).toBeNull();
    expect(readAcceptanceSeconds({ acceptanceSeconds: 1.5 })).toBeNull();
    expect(readAcceptanceSeconds({ acceptanceSeconds: "60" })).toBeNull();
    expect(readAcceptanceSeconds({})).toBeNull();
    expect(readAcceptanceSeconds(undefined)).toBeNull();
  });
});
