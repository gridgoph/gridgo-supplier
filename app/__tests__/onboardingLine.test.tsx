import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import * as api from "@/lib/api";
import type { GuidedSignup, SignupTerms } from "@/lib/guidedSignup";
import { useGuidedSignup } from "@/store/guidedSignup";
import { useLegalLibrary } from "@/store/legalLibrary";
import { useSession } from "@/store/session";
import { EMPTY_SIGNUP_DRAFT, useSignupDraft } from "@/store/signupDraft";

const mockPassword = jest.fn();
let mockSignedIn = false;
let mockParams: Record<string, string> = {};
const mockGetToken = async () => "token";

jest.mock("expo-router", () => {
  const { useEffect } = jest.requireActual("react");
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
    useFocusEffect: (effect: () => void) => useEffect(() => effect(), [effect]),
    useLocalSearchParams: () => mockParams,
    // The step label sits in the header; drawn here so it can be read.
    Stack: {
      Screen: ({ options }: { options?: { headerRight?: () => React.ReactNode } }) => options?.headerRight?.() ?? null,
    },
  };
});

jest.mock("@clerk/expo", () => ({
  useAuth: () => ({ isSignedIn: mockSignedIn, getToken: mockGetToken }),
  useUser: () => ({ user: null }),
  useClerk: () => ({ publishableKey: "", setActive: jest.fn() }),
  useSignUp: () => ({ signUp: { password: mockPassword } }),
}));

jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children: React.ReactNode }) => <View>{children}</View>,
  };
});

jest.mock("@/components/ShopLocationPicker", () => ({ ShopLocationPicker: () => null }));
jest.mock("@/components/onboarding/PinMap", () => ({ PinMap: () => null }));
jest.mock("@/hooks/useReadiness", () => ({ useReadiness: () => ({ readiness: null }) }));

jest.mock("@/lib/api", () => {
  const actual = jest.requireActual("@/lib/api");
  return {
    ...actual,
    setTokenProvider: jest.fn(),
    getGuidedSignup: jest.fn(),
    getMySupplierSignup: jest.fn(),
    saveGuidedSignupStep: jest.fn(),
    listLegalDocuments: jest.fn(),
    getPayoutAccount: jest.fn(),
    updatePayoutAccount: jest.fn(),
    finishSupplierSignup: jest.fn(),
  };
});

jest.mock("@/lib/clerk", () => ({
  ...jest.requireActual("@/lib/clerk"),
  awaitClerkSessionToken: async () => "token",
}));

import SignupAccountStep from "@/app/(auth)/signup/account";
import { useSignInNotice } from "@/store/signInNotice";
import SignupHoursStep from "@/app/(auth)/signup/hours";
import SignupPinStep from "@/app/(auth)/signup/pin";
import SignupPrintsStep from "@/app/(auth)/signup/prints";
import SignupStartStep from "@/app/(auth)/signup/start";
import SignupYourShopStep from "@/app/(auth)/signup/your-shop";
import SetupPayoutStep from "@/app/setup";
import SetupReadyScreen from "@/app/setup-ready";

const mocked = api as jest.Mocked<typeof api>;
const mockRouter = jest.requireMock("expo-router").router as { push: jest.Mock; replace: jest.Mock };

const TERMS: SignupTerms = {
  printGroups: ["documents"],
  locationConsentWording: "I agree that GRIDGO may store and use my shop location.",
  payoutConsentWording: "I authorize GRIDGO to send shop payouts to this QR account.",
  documentRates: { bwMinor: 300, colourMinor: 500 },
  homePickupPointConsentWording: "A client sees this point only after I accept.",
  homeFilePrivacyWording: "I will keep client files private.",
  areaPriceGuides: [{ name: "Sample District", ranges: [{ paper: "a4", tier: "bw", minMinor: 200, maxMinor: 400 }] }],
  onboardingSettings: { autoApproveDocuments: false, unverifiedShopsEnabled: false },
};

const ELIGIBILITY = { shopKind: "print_shop", registrantRole: "owner", adult: true } as const;
const SHOP = { shopName: "Sample Prints", contactName: "Sample Owner", phone: "+639170000308" };
const PIN = { lat: 7.07, lng: 125.61, label: "Sample Street, Davao City" };

function signup(partial: Partial<GuidedSignup>): GuidedSignup {
  return { version: 3, supplierId: null, steps: {}, nextStep: "eligibility", ...partial };
}

function givenSignup(row: GuidedSignup, terms: SignupTerms = TERMS) {
  useGuidedSignup.setState({ mode: "guided", signup: row, terms, error: null });
  mocked.getGuidedSignup.mockResolvedValue({ signup: row, ...terms });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSignedIn = true;
  mockParams = {};
  useGuidedSignup.getState().reset();
  useSignupDraft.setState({ draft: { ...EMPTY_SIGNUP_DRAFT }, hydrated: true });
  mocked.saveGuidedSignupStep.mockImplementation(async (_version, step, value) => ({
    signup: signup({ version: 4, steps: { eligibility: ELIGIBILITY, shop: SHOP, [step]: value } }),
    ...TERMS,
  }));
});

describe("step 1: how do you print", () => {
  it("keeps the answer on the phone and goes on to the account", async () => {
    mockSignedIn = false;
    await render(<SignupStartStep />);
    expect(screen.getByText("Step 1 of 7")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: /Continue/ }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(auth)/signup/account");
    expect(useSignupDraft.getState().draft.eligibility?.shopKind).toBe("print_shop");
  });

  it("keeps today's sign-up on a GRIDGO without the guided flow", async () => {
    mocked.getGuidedSignup.mockRejectedValue(new api.ApiError(404, { error: "not_found" }));
    useSignupDraft.setState({
      draft: { ...EMPTY_SIGNUP_DRAFT, shopName: "Sample Prints", contactName: "Sample Owner", email: "shop@example.com", phone: "09170000308" },
      hydrated: true,
    });
    await render(<SignupStartStep />);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/(auth)/signup/location"));
  });
});

describe("step 2: account", () => {
  beforeEach(() => {
    mockSignedIn = false;
    useSignupDraft.getState().patch({ email: "shop@example.com", phone: SHOP.phone, contactName: SHOP.contactName, password: "" });
  });

  it("shows the rule before typing and replaces it with Clerk's live minimum until edited", async () => {
    const message = "Password must be at least 15 characters long.";
    mockPassword.mockResolvedValueOnce({ error: { errors: [
      { code: "form_param_value_invalid", message: "Invalid", longMessage: message, meta: { paramName: "password" } },
    ] } });
    await render(<SignupAccountStep />);
    const rule = "At least 8 characters, 1 capital, 1 symbol";
    expect(screen.getByText(rule)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Password"), "lower-case");
    await fireEvent.press(screen.getByTestId("account-send-code"));
    expect(screen.getByText("Add a capital letter.")).toBeTruthy();
    expect(mockPassword).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText("Password"), "Eight-ok");
    await fireEvent.press(screen.getByTestId("account-send-code"));
    expect(mockPassword).toHaveBeenCalledWith({ emailAddress: "shop@example.com", password: "Eight-ok" });
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.queryByText(rule)).toBeNull();
    await fireEvent.changeText(screen.getByLabelText("Password"), "Eight-ok-and-more!");
    expect(screen.queryByText(message)).toBeNull();
    expect(screen.getByText(rule)).toBeTruthy();
  });

  it("clears a password refusal when a retry fails for another reason", async () => {
    mockPassword.mockRejectedValueOnce({ errors: [{ code: "form_password_pwned", message: "Password leaked." }] })
      .mockRejectedValueOnce(new Error("Too many password attempts."));
    await render(<SignupAccountStep />);
    await fireEvent.changeText(screen.getByLabelText("Password"), "Eight-ok");
    await fireEvent.press(screen.getByTestId("account-send-code"));
    expect(screen.getByText("Password leaked.")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("account-send-code"));
    expect(screen.queryByText("Password leaked.")).toBeNull();
    expect(screen.getByText("Too many password attempts.")).toBeTruthy();
    expect(screen.getByText("At least 8 characters, 1 capital, 1 symbol")).toBeTruthy();
  });

  it("switches a duplicate email to sign-in even when Clerk lists a password error first", async () => {
    mockPassword.mockResolvedValueOnce({ error: { errors: [
      { code: "form_password_length_too_short" },
      { code: "form_identifier_exists" },
    ] } });
    await render(<SignupAccountStep />);
    await fireEvent.changeText(screen.getByLabelText("Password"), "Eight-ok");
    await fireEvent.press(screen.getByTestId("account-send-code"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/(auth)/login");
    expect(useSignInNotice.getState().existingEmail).toBe("shop@example.com");
    expect(useSignupDraft.getState().draft.password).toBe("");
  });

  it("only asks for contact details with an existing Clerk session", async () => {
    mockSignedIn = true;
    await render(<SignupAccountStep />);
    expect(screen.getByText("Your contact details")).toBeTruthy();
    expect(screen.getByText("Confirm the mobile number for your shop.")).toBeTruthy();
    expect(screen.queryByLabelText("Email")).toBeNull();
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(screen.getByLabelText("Mobile number")).toBeTruthy();
  });
});

describe("step 3: your shop", () => {
  beforeEach(() => {
    givenSignup(signup({ nextStep: "eligibility" }));
    useSignupDraft.setState({
      draft: {
        ...EMPTY_SIGNUP_DRAFT,
        shopName: "Sample Prints",
        contactName: "Sample Owner",
        phone: "0917 000 0308",
        eligibility: { shopKind: "print_shop", registrantRole: null, adult: false },
      },
      hydrated: true,
    });
  });

  it("needs the 18+ tick before anything is saved", async () => {
    await render(<SignupYourShopStep />);
    await fireEvent.press(screen.getByRole("button", { name: /Continue/ }));
    expect(screen.getByText("You must be 18 or older to open a shop on GRIDGO.")).toBeTruthy();
    expect(mocked.saveGuidedSignupStep).not.toHaveBeenCalled();
  });

  it("records the owner and 18+, then the shop's own name, never a placeholder", async () => {
    await render(<SignupYourShopStep />);
    await fireEvent.changeText(screen.getByLabelText("Shop name"), "  Paper Studio  ");
    await fireEvent.press(screen.getByText("I am 18 or older"));
    await fireEvent.press(screen.getByRole("button", { name: /Continue/ }));
    await waitFor(() => expect(mocked.saveGuidedSignupStep).toHaveBeenCalledTimes(2));
    expect(mocked.saveGuidedSignupStep).toHaveBeenNthCalledWith(1, 3, "eligibility", ELIGIBILITY);
    expect(mocked.saveGuidedSignupStep).toHaveBeenNthCalledWith(2, 4, "shop", {
      shopName: "Paper Studio",
      contactName: "Sample Owner",
      phone: "+639170000308",
    });
    expect(mockRouter.push).toHaveBeenCalledWith("/(auth)/signup/pin");
  });

  it("sends a manager or staff member to the team QR instead", async () => {
    await render(<SignupYourShopStep />);
    await fireEvent.press(screen.getByText("Manager or staff?"));
    await fireEvent.press(screen.getByRole("button", { name: /Continue/ }));
    expect(mockRouter.push).toHaveBeenCalledWith("/join-team");
    expect(mocked.saveGuidedSignupStep).not.toHaveBeenCalled();
  });
});

describe("step 4: the pin", () => {
  it("draws GRIDGO's consent word for word and sends it with the pin", async () => {
    givenSignup(signup({ steps: { eligibility: ELIGIBILITY, shop: SHOP }, nextStep: "location" }));
    useSignupDraft.setState({ draft: { ...EMPTY_SIGNUP_DRAFT, pin: PIN }, hydrated: true });
    await render(<SignupPinStep />);
    expect(screen.getByText(TERMS.locationConsentWording)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: /Use this pin/ }));
    await waitFor(() =>
      expect(mocked.saveGuidedSignupStep).toHaveBeenCalledWith(3, "location", {
        point: PIN,
        consent: { accepted: true, wording: TERMS.locationConsentWording },
      }),
    );
  });
});

describe("step 5: the shop's own prices", () => {
  beforeEach(() => {
    givenSignup(signup({ steps: { eligibility: ELIGIBILITY, shop: SHOP, location: { point: PIN } }, nextStep: "prints" }));
  });

  it("shows GRIDGO's area guide and says honestly that GRIDGO checks first", async () => {
    await render(<SignupPrintsStep />);
    expect(screen.getByText(/Most shops near Sample District charge ₱2–₱4 B&W\./)).toBeTruthy();
    expect(screen.getByText(/GRIDGO checks your shop, then you're ready/)).toBeTruthy();
    expect(screen.getByText("EXPRESS ON")).toBeTruthy();
  });

  it("sends whole-peso tier prices for Short, A4 and Long, and A3 once turned on", async () => {
    mocked.saveGuidedSignupStep.mockImplementation(async (_version, step, value) => ({
      signup: signup({ version: 4, steps: { eligibility: ELIGIBILITY, shop: SHOP, location: { point: PIN }, [step]: value } }),
      ...TERMS,
    }));
    await render(<SignupPrintsStep />);
    await fireEvent.press(screen.getByLabelText("Raise A4 · Short B&W"));
    await fireEvent.press(screen.getByLabelText("Lower Long Full colour"));
    await fireEvent.press(screen.getByText("I also print A3"));
    await fireEvent.press(screen.getByRole("button", { name: /Continue/ }));
    await waitFor(() =>
      expect(mocked.saveGuidedSignupStep).toHaveBeenCalledWith(3, "prints", {
        groups: ["documents"],
        documents: {
          papers: ["short", "a4", "long", "a3"],
          colours: ["bw", "colour"],
          duplex: true,
          finishing: {},
          pricesMinor: {
            short: { bw: 400, light: 500, full: 800 },
            a4: { bw: 400, light: 500, full: 800 },
            long: { bw: 400, light: 600, full: 900 },
            a3: { bw: 1000, light: 1500, full: 2000 },
          },
        },
      }),
    );
    expect(mockRouter.push).toHaveBeenCalledWith("/(auth)/signup/hours");
  });
});

describe("step 6: hours, then the shop opens", () => {
  const enrollSupplier = jest.fn();

  beforeEach(() => {
    givenSignup(signup({ steps: { eligibility: ELIGIBILITY, shop: SHOP, location: { point: PIN } }, nextStep: "enroll" }));
    mocked.listLegalDocuments.mockRejectedValue(new api.ApiError(404, { error: "not_found" }));
    useLegalLibrary.setState({ documents: [], status: "idle", readAt: null });
    useSession.setState({ enrollSupplier, error: null });
    enrollSupplier.mockResolvedValue(true);
  });

  it("saves Manila hours, then enrolls with the saved draft", async () => {
    await render(<SignupHoursStep />);
    await waitFor(() => expect(useLegalLibrary.getState().status).toBe("unsupported"));
    await fireEvent.press(screen.getByLabelText("Saturday"));
    await fireEvent.press(screen.getByRole("button", { name: /Continue/ }));
    await waitFor(() =>
      expect(mocked.saveGuidedSignupStep).toHaveBeenCalledWith(3, "hours", {
        schedule: {
          utcOffsetMinutes: 480,
          week: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, opensMinute: 480, closesMinute: 1020 })),
        },
      }),
    );
    await waitFor(() =>
      expect(enrollSupplier).toHaveBeenCalledWith({ signupVersion: 4, jobsHandledBy: "just_me" }, expect.any(String)),
    );
    expect(mockRouter.replace).toHaveBeenCalledWith("/setup");
  });
});

describe("step 7: payout QR and the finish", () => {
  const ENROLLED = signup({
    version: 6,
    supplierId: "sup_1",
    steps: {
      eligibility: ELIGIBILITY,
      shop: SHOP,
      location: { point: PIN },
      prints: { groups: ["documents"], documents: { papers: ["short", "a4", "long"], colours: ["bw", "colour"], duplex: true, pricesMinor: { a4: { bw: 300 } } } },
    },
    nextStep: "payout",
  });

  beforeEach(() => {
    useSession.setState({ user: { id: "sup_1", role: "supplier", shopRole: "owner" } as never });
    useGuidedSignup.setState({ mode: "guided", signup: ENROLLED, terms: TERMS });
    mocked.getMySupplierSignup.mockResolvedValue({ signup: ENROLLED, payoutStatus: null });
    mocked.getPayoutAccount.mockResolvedValue({
      supplierId: "sup_1",
      provider: "other",
      accountName: "",
      accountNumber: null,
      institution: null,
      qr: { fileId: "file_qr", ready: true },
      version: 2,
    } as never);
    mocked.updatePayoutAccount.mockImplementation(async (_v, patch) => ({ ...patch, version: 3 }) as never);
  });

  it("needs the name on the QR and GRIDGO's consent, then finishes and says what GRIDGO said", async () => {
    mocked.finishSupplierSignup.mockResolvedValue({ signup: { ...ENROLLED, nextStep: "complete" }, live: false });
    await render(<SetupPayoutStep />);
    await waitFor(() => expect(screen.getByText("QR added")).toBeTruthy());
    await fireEvent.press(screen.getByRole("button", { name: /Finish setup/ }));
    expect(screen.getByText("Enter the name on this QR.")).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText("Name on this QR"), "Sample Holder");
    await fireEvent.press(screen.getByText("Business · Negosyo"));
    await fireEvent.press(screen.getByText(TERMS.payoutConsentWording));
    await fireEvent.press(screen.getByRole("button", { name: /Finish setup/ }));
    await waitFor(() =>
      expect(mocked.updatePayoutAccount).toHaveBeenCalledWith(2, {
        accountName: "Sample Holder",
        holder: "business",
        consent: { accepted: true, wording: TERMS.payoutConsentWording },
      }),
    );
    await waitFor(() => expect(mocked.finishSupplierSignup).toHaveBeenCalledWith(6));
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: "/setup-ready", params: { live: "0" } });
  });
});

describe("step 8: the finish", () => {
  beforeEach(() => {
    useGuidedSignup.setState({
      signup: signup({
        supplierId: "sup_1",
        steps: {
          shop: SHOP,
          location: { point: PIN },
          hours: { schedule: { utcOffsetMinutes: 480, week: [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensMinute: 480, closesMinute: 1020 })) } },
        },
        nextStep: "complete",
      }),
    });
    useSession.setState({
      user: { id: "sup_1", verification: { verified: false, daysLeft: 30, payoutCapMinor: 500000 } } as never,
    });
  });

  it("says You're live only when GRIDGO published the shop", async () => {
    mockParams = { live: "1" };
    await render(<SetupReadyScreen />);
    expect(screen.getByText("You're live!")).toBeTruthy();
    expect(screen.getByText("Sample Prints is on the student map. Orders will ring here.")).toBeTruthy();
    expect(screen.getByText("Hours · Mon–Sat, 8 AM–5 PM")).toBeTruthy();
    expect(screen.getByText("Verify your business permit within 30 days to remove the ₱5,000 payout limit.")).toBeTruthy();
  });

  it("says GRIDGO checks the shop first when the release switches are off", async () => {
    mockParams = { live: "0" };
    await render(<SetupReadyScreen />);
    expect(screen.queryByText("You're live!")).toBeNull();
    expect(screen.getByText(/GRIDGO checks your shop, then Sample Prints goes on the student map/)).toBeTruthy();
  });
});
