import * as api from "@/lib/api";
import {
  eligibilityProblems,
  eligibilityValue,
  loadGuidedSignup,
  locationValue,
  orderedGroups,
  philippineMobile,
  pinStepProblem,
  readSignup,
  saveSignupStep,
  setupComplete,
  shopProblems,
  shopValue,
  type GuidedSignup,
  type SignupTerms,
} from "@/lib/guidedSignup";

jest.mock("@/lib/api", () => {
  const actual = jest.requireActual("@/lib/api");
  return {
    ...actual,
    getGuidedSignup: jest.fn(),
    saveGuidedSignupStep: jest.fn(),
    createShopInvite: jest.fn(),
    getShopTeam: jest.fn(),
    replaceShopInvite: jest.fn(),
  };
});

const mocked = api as jest.Mocked<typeof api>;

const TERMS_BODY = {
  printGroups: ["marketing", "documents", "apparel"],
  locationConsentWording: "I agree that GRIDGO may store and use my shop location.",
  payoutConsentWording: "I authorize GRIDGO to send shop payouts to this QR account.",
  documentRates: { bwMinor: 300, colourMinor: 500 },
  homePickupPointConsentWording: "",
  homeFilePrivacyWording: "",
  areaPriceGuides: [],
  onboardingSettings: { autoApproveDocuments: false, unverifiedShopsEnabled: false },
};

function signup(partial: Partial<GuidedSignup>): GuidedSignup {
  return { version: 1, supplierId: null, steps: {}, nextStep: "eligibility", ...partial };
}

const TERMS: SignupTerms = TERMS_BODY;

describe("step 0", () => {
  it("names every missing answer, and refuses a minor", () => {
    expect(eligibilityProblems({ shopKind: null, registrantRole: null, adult: false })).toEqual({
      shopKind: expect.any(String),
      registrantRole: expect.any(String),
      adult: "You must be 18 or older to open a shop on GRIDGO.",
    });
    expect(eligibilityValue({ shopKind: "print_shop", registrantRole: "owner", adult: false })).toBeNull();
  });

  it("sends exactly the three answers", () => {
    expect(eligibilityValue({ shopKind: "print_shop", registrantRole: "manager", adult: true })).toEqual({
      shopKind: "print_shop",
      registrantRole: "manager",
      adult: true,
    });
  });

  it("makes a home printer their own owner, without asking", () => {
    expect(eligibilityProblems({ shopKind: "home_printer", registrantRole: null, adult: true })).toEqual({});
    expect(eligibilityValue({ shopKind: "home_printer", registrantRole: null, adult: true })).toEqual({
      shopKind: "home_printer",
      registrantRole: "owner",
      adult: true,
    });
    expect(eligibilityProblems({ shopKind: "home_printer", registrantRole: null, adult: false }).adult).toBe(
      "You must be 18 or older to print on GRIDGO.",
    );
  });
});

describe("your shop", () => {
  it("normalises a Philippine mobile the way GRIDGO and Clerk compare it", () => {
    expect(philippineMobile("0917 123 4567")).toBe("+639171234567");
    expect(philippineMobile("+63 917-123-4567")).toBe("+639171234567");
    expect(philippineMobile("639171234567")).toBe("+639171234567");
    expect(philippineMobile("082 123 4567")).toBeNull();
  });

  it("asks for the texted code before the step can be saved", () => {
    const fields = { shopName: "Shop", contactName: "Name", phone: "09171234567", ownerPhone: "" };
    expect(shopProblems(fields, { manager: false, phoneConfirmed: false }).phone).toBe(
      "Confirm this number with the code we text you.",
    );
    expect(shopProblems(fields, { manager: false, phoneConfirmed: true })).toEqual({});
  });

  it("makes a manager give a different owner mobile", () => {
    const fields = { shopName: "Shop", contactName: "Name", phone: "09171234567", ownerPhone: "0917 123 4567" };
    expect(shopProblems(fields, { manager: true, phoneConfirmed: true }).ownerPhone).toBe(
      "Your owner's number must be different from yours.",
    );
    const ok = { ...fields, ownerPhone: "09181234567" };
    expect(shopProblems(ok, { manager: true, phoneConfirmed: true })).toEqual({});
    expect(shopValue(ok, true)).toEqual({
      shopName: "Shop",
      contactName: "Name",
      phone: "+639171234567",
      ownerPhone: "+639181234567",
    });
    expect(shopValue(ok, false)).not.toHaveProperty("ownerPhone");
  });
});

describe("pin", () => {
  const pin = { lat: 7.07, lng: 125.6, label: "Bajada, Davao City" };

  it("needs the consent tick as well as a placed pin", () => {
    expect(pinStepProblem(pin, false)).toBe("Tick the box to let GRIDGO use your pin.");
    expect(pinStepProblem(pin, true)).toBeNull();
    expect(pinStepProblem(null, true)).toMatch(/Place your shop on the map/);
  });

  it("sends GRIDGO's own consent wording back unchanged", () => {
    expect(locationValue(pin, TERMS.locationConsentWording)).toEqual({
      point: pin,
      consent: { accepted: true, wording: TERMS.locationConsentWording },
    });
  });
});

describe("what the shop prints", () => {
  it("puts documents first in GRIDGO's own group list", () => {
    expect(orderedGroups(TERMS.printGroups)).toEqual(["documents", "marketing", "apparel"]);
  });
});

describe("finished", () => {
  it("is GRIDGO's complete, never a guess from saved steps", () => {
    expect(setupComplete({ version: 1, supplierId: "sup_1", steps: {}, nextStep: "complete" })).toBe(true);
    expect(setupComplete({ version: 1, supplierId: "sup_1", steps: {}, nextStep: "finish" })).toBe(false);
  });
});

describe("calls", () => {
  beforeEach(() => jest.resetAllMocks());

  it("reads a GRIDGO without guided sign-up as not open yet", async () => {
    mocked.getGuidedSignup.mockRejectedValue(new api.ApiError(404, { error: "not_found" }));
    await expect(loadGuidedSignup()).resolves.toEqual({ status: "not_open_yet" });
  });

  it("reads the draft and GRIDGO's wording", async () => {
    mocked.getGuidedSignup.mockResolvedValue({ signup: { version: 0, steps: {}, nextStep: "eligibility" }, ...TERMS_BODY });
    const read = await loadGuidedSignup();
    expect(read).toMatchObject({ status: "ok", terms: { documentRates: { bwMinor: 300 } } });
  });

  it("turns refusals into sentences a shop can act on", async () => {
    mocked.saveGuidedSignupStep.mockRejectedValue(
      new api.ApiError(403, { error: "shop_mobile_verification_required" }),
    );
    await expect(saveSignupStep(1, "shop", {})).resolves.toEqual({
      status: "failed",
      message: "Confirm your mobile number with the code we text you first.",
    });
    mocked.saveGuidedSignupStep.mockRejectedValue(new api.ApiError(409, { error: "supplier_signup_stale" }));
    await expect(saveSignupStep(1, "shop", {})).resolves.toEqual({ status: "stale" });
    mocked.saveGuidedSignupStep.mockRejectedValue(
      new api.ApiError(400, { error: "invalid_supplier_signup", field: "ownerPhone" }),
    );
    await expect(saveSignupStep(1, "shop", {})).resolves.toMatchObject({ field: "ownerPhone" });
  });

  it("keeps unknown steps safe", () => {
    expect(readSignup({ version: 2, steps: {}, nextStep: "something_new" })?.nextStep).toBe("eligibility");
    expect(readSignup(null)).toBeNull();
  });
});
