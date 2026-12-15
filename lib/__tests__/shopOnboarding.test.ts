import type { GuidedSignup } from "@/lib/guidedSignup";
import {
  areaHint,
  finishChecklist,
  finishCopy,
  hoursDraftFrom,
  hoursProblem,
  hoursSummary,
  lineStepLabel,
  maskedMobile,
  maskedName,
  maskedNumber,
  nextItem,
  nextItemCount,
  pickupStepValue,
  priceGridFrom,
  printsStepValue,
  readAreaGuides,
  readyLine,
  resumeRoute,
  scheduleValue,
  STARTING_HOURS,
  STARTING_PRICES,
  stepPrice,
  toggleDay,
  verifyNote,
} from "@/lib/shopOnboarding";

function signup(partial: Partial<GuidedSignup>): GuidedSignup {
  return { version: 1, supplierId: null, steps: {}, nextStep: "eligibility", ...partial };
}

const SHOP = { shopName: "Sample Prints", contactName: "Sample Owner", phone: "+639170000308" };
const PIN = { point: { lat: 7, lng: 125, label: "Sample Street" } };
const PRICED = { groups: ["documents"], documents: { papers: ["a4", "long"], colours: ["bw", "colour"], duplex: true, pricesMinor: { a4: { bw: 300 } } } } as const;

describe("the line", () => {
  it("names the step, and whose it is for a home printer", () => {
    expect(lineStepLabel(3)).toBe("Step 3 of 7");
    expect(lineStepLabel(4, true)).toBe("Step 4 of 7 · Home printer");
  });

  it("resumes at the first step GRIDGO has not saved", () => {
    expect(resumeRoute(null, { home: false, haveContact: false })).toBe("/(auth)/signup/account");
    expect(resumeRoute(null, { home: false, haveContact: true })).toBe("/(auth)/signup/your-shop");
    expect(resumeRoute(signup({ steps: { shop: SHOP } }), { home: false, haveContact: true })).toBe("/(auth)/signup/pin");
    expect(resumeRoute(signup({ steps: { shop: SHOP, location: PIN } }), { home: true, haveContact: true })).toBe(
      "/(auth)/signup/pickup",
    );
    expect(resumeRoute(signup({ steps: { shop: SHOP, location: PIN } }), { home: false, haveContact: true })).toBe(
      "/(auth)/signup/prints",
    );
    // Prints from the older flow carry no prices of the shop's own: asked again.
    expect(
      resumeRoute(signup({ steps: { shop: SHOP, location: PIN, prints: { groups: ["documents"] } } }), {
        home: false,
        haveContact: true,
      }),
    ).toBe("/(auth)/signup/prints");
    expect(
      resumeRoute(signup({ steps: { shop: SHOP, location: PIN, prints: PRICED as never } }), { home: false, haveContact: true }),
    ).toBe("/(auth)/signup/hours");
  });

  it("masks the mobile on the code screen", () => {
    expect(maskedMobile("+639174564567")).toBe("+63 917 *** 4567");
  });
});

describe("prices", () => {
  it("steps whole pesos and never below ₱1", () => {
    expect(stepPrice(3, 1)).toBe(4);
    expect(stepPrice(1, -1)).toBe(1);
    expect(stepPrice(999, 1)).toBe(999);
  });

  it("sends Short at the A4 price, Long, and A3 only when on", () => {
    expect(printsStepValue(STARTING_PRICES, false)).toEqual({
      groups: ["documents"],
      documents: {
        papers: ["short", "a4", "long"],
        colours: ["bw", "colour"],
        duplex: true,
        finishing: {},
        pricesMinor: {
          short: { bw: 300, light: 500, full: 800 },
          a4: { bw: 300, light: 500, full: 800 },
          long: { bw: 400, light: 600, full: 1000 },
        },
      },
    });
    const withA3 = printsStepValue({ ...STARTING_PRICES, a3: { bw: 10, light: 15, full: 20 } }, true);
    expect((withA3.documents as { papers: string[] }).papers).toEqual(["short", "a4", "long"]);
  });

  it("reads saved prices back for resume", () => {
    const saved = signup({
      steps: {
        prints: {
          groups: ["documents"],
          documents: {
            papers: ["a4", "long", "a3"],
            colours: ["bw", "colour"],
            duplex: true,
            pricesMinor: { a4: { bw: 200, light: 400, full: 700 }, long: { bw: 300, light: 500, full: 900 }, a3: { bw: 1200, light: 1500, full: 2500 } },
          },
        },
      },
    });
    expect(priceGridFrom(saved)).toEqual({
      a4: { bw: 2, light: 4, full: 7 },
      long: { bw: 3, light: 5, full: 9 },
      a3: { bw: 12, light: 15, full: 25 },
    });
  });

  it("quotes GRIDGO's nearest area guide, or says nothing", () => {
    const guides = readAreaGuides([
      { name: "Sample District", ranges: [{ paper: "a4", tier: "bw", minMinor: 200, maxMinor: 400 }] },
      { nonsense: true },
    ]);
    expect(areaHint(guides)).toBe("Most shops near Sample District charge ₱2–₱4 B&W.");
    expect(areaHint([])).toBeNull();
    expect(areaHint(readAreaGuides("bad"))).toBeNull();
  });

  it("says plainly whether GRIDGO checks the shop first", () => {
    expect(readyLine(true)).toMatch(/as soon as you finish/);
    expect(readyLine(false)).toMatch(/GRIDGO checks your shop/);
  });
});

describe("hours", () => {
  it("starts Mon–Sat, 8 AM–5 PM, in Manila time", () => {
    expect(hoursSummary(STARTING_HOURS)).toBe("Mon–Sat, 8 AM–5 PM");
    expect(scheduleValue(STARTING_HOURS).utcOffsetMinutes).toBe(480);
    expect(scheduleValue(STARTING_HOURS).week).toHaveLength(6);
  });

  it("needs a day and a closing time after opening", () => {
    expect(hoursProblem({ ...STARTING_HOURS, days: [] })).toBeTruthy();
    expect(hoursProblem({ ...STARTING_HOURS, closesMinute: 8 * 60 })).toBeTruthy();
    expect(hoursProblem(STARTING_HOURS)).toBeNull();
  });

  it("toggles a day and reads a saved week back", () => {
    const sunday = toggleDay(STARTING_HOURS, 0);
    expect(sunday.days).toContain(0);
    expect(hoursDraftFrom(scheduleValue(sunday))).toEqual(sunday);
    expect(hoursDraftFrom(undefined)).toEqual(STARTING_HOURS);
  });
});

describe("the pickup point", () => {
  const WORDS = { pickup: "Pickup wording.", privacy: "Privacy wording." };

  it("needs GRIDGO's wording and a point, except for delivery only", () => {
    expect(pickupStepValue("gate", null, WORDS)).toBeNull();
    expect(pickupStepValue("gate", { lat: 7, lng: 125 }, { ...WORDS, pickup: "" })).toBeNull();
    expect(pickupStepValue("delivery_only", null, WORDS)).toEqual({
      mode: "delivery_only",
      privacyAgreement: { accepted: true, wording: "Privacy wording." },
    });
  });
});

describe("the payout QR", () => {
  it("shows only the initials of the name and the ends of the number", () => {
    expect(maskedName("Sample Holder")).toBe("S*** H.");
    expect(maskedName("  ")).toBe("");
    expect(maskedNumber("09171234567")).toBe("0917 *** 4567");
    expect(maskedNumber("12-34")).toBeNull();
  });
});

describe("the finish", () => {
  it("says You're live only when GRIDGO published the shop", () => {
    expect(finishCopy("Sample Prints", true).title).toBe("You're live!");
    expect(finishCopy("Sample Prints", false).title).toBe("You're all set!");
    expect(finishCopy("", false).lede).toMatch(/Your shop goes on the student map/);
  });

  it("lists the hours GRIDGO saved", () => {
    expect(finishChecklist("Mon–Sat, 8 AM–5 PM")).toContain("Hours · Mon–Sat, 8 AM–5 PM");
    expect(finishChecklist(null)).toContain("Hours");
  });

  it("names the payout limit only for an unverified shop", () => {
    expect(verifyNote({ verified: false, daysLeft: 30, payoutCapMinor: 500000 })).toBe(
      "Verify your business permit within 30 days to remove the ₱5,000 payout limit.",
    );
    expect(verifyNote({ verified: true, daysLeft: 0, payoutCapMinor: 500000 })).toBeNull();
    expect(verifyNote(null)).toBeNull();
  });
});

describe("the Home pop-up", () => {
  it("opens the screen that fixes GRIDGO's next missing item", () => {
    const item = nextItem({ code: "payout_qr", message: "Add a payout QR", action: "edit_payment_terms" } as never);
    expect(item).toMatchObject({ title: "Add your payout QR", action: "Add QR now · 1 min" });
    expect(nextItemCount(3)).toBe("1 of 3 to show up on the map");
  });

  it("takes an older shop with a placeholder name to its shop details", () => {
    expect(nextItem({ code: "shop_name", message: "Add your shop name", action: "edit_profile" })).toMatchObject({
      title: "Add your shop name",
      href: "/shop-details",
    });
  });

  it("draws nothing the shop cannot fix from the phone", () => {
    expect(nextItem(null)).toBeNull();
    expect(nextItem({ code: "ops_review", message: "Operations is checking", action: "contact_operations" } as never)).toBeNull();
  });
});
