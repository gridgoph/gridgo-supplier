import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import * as api from "@/lib/api";
import type { GuidedSignup } from "@/lib/guidedSignup";
import { useGuidedSignup } from "@/store/guidedSignup";
import { EMPTY_SIGNUP_DRAFT, useSignupDraft } from "@/store/signupDraft";

import SignupAccountStep from "@/app/(auth)/signup/account";
import SignupPickupStep from "@/app/(auth)/signup/pickup";
import SignupPinStep from "@/app/(auth)/signup/pin";
import SignupPrintsStep from "@/app/(auth)/signup/prints";
import SignupStartStep from "@/app/(auth)/signup/start";

let mockSignedIn = false;
const mockGetToken = async () => "token";
const mockPhoneSetting = jest.fn();
const mockCreatePhone = jest.fn();

jest.mock("expo-router", () => {
  const { useEffect } = jest.requireActual("react");
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
    useFocusEffect: (effect: () => void) => useEffect(() => effect(), [effect]),
    useLocalSearchParams: () => ({}),
    // The step label sits in the header; drawn here so it can be read.
    Stack: {
      Screen: ({ options }: { options?: { headerRight?: () => React.ReactNode } }) => options?.headerRight?.() ?? null,
    },
  };
});

jest.mock("@clerk/expo", () => ({
  useAuth: () => ({ isSignedIn: mockSignedIn, getToken: mockGetToken }),
  useUser: () => ({ user: { phoneNumbers: [], createPhoneNumber: mockCreatePhone } }),
  getClerkInstance: () => ({ loaded: true, environment: { userSettings: { attributes: { phone_number: { enabled: mockPhoneSetting() } } } } }),
  useClerk: () => ({ publishableKey: "", setActive: jest.fn() }),
  useSignUp: () => ({ signUp: null }),
}));

jest.mock("react-native-safe-area-context", () => {
  const { View } = jest.requireActual("react-native");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children: React.ReactNode }) => <View>{children}</View>,
  };
});

jest.mock("@/components/onboarding/PinMap", () => ({ PinMap: () => null }));

// The map is a WebView: a tap here stands in for a tap on it.
jest.mock("@/components/ShopLocationPicker", () => {
  const { Pressable, Text } = jest.requireActual("react-native");
  return {
    ShopLocationPicker: ({ onChange }: { onChange: (pin: { lat: number; lng: number; label: string }) => void }) => (
      <Pressable onPress={() => onChange({ lat: 7.07, lng: 125.61, label: "Pinned street" })}>
        <Text>Drop the pin</Text>
      </Pressable>
    ),
  };
});

jest.mock("@/lib/api", () => {
  const actual = jest.requireActual("@/lib/api");
  return {
    ...actual,
    setTokenProvider: jest.fn(),
    getGuidedSignup: jest.fn(),
    saveGuidedSignupStep: jest.fn(),
    getHomePrinterOffered: jest.fn(),
  };
});

const mocked = api as jest.Mocked<typeof api>;
const mockRouter = jest.requireMock("expo-router").router as { push: jest.Mock; back: jest.Mock };

const HOME_CONSENT =
  "I agree that clients see only my barangay and approximate distance, paid home-pickup clients see my street, and the assigned rider sees my exact pin only during an active job.";
const TERMS = {
  printGroups: ["documents", "marketing"],
  locationConsentWording: HOME_CONSENT,
  payoutConsentWording: "I authorize GRIDGO to send payouts to this QR account.",
  documentRates: { bwMinor: 300, colourMinor: 500 },
  homePickupPointConsentWording: "A client sees this pickup point only after I accept the job.",
  homeFilePrivacyWording: "I will keep client files private and delete them after the job.",
  areaPriceGuides: [],
  onboardingSettings: { autoApproveDocuments: false, unverifiedShopsEnabled: false },
};
const HOME = { shopKind: "home_printer", registrantRole: "owner", adult: true } as const;

function signup(partial: Partial<GuidedSignup>): GuidedSignup {
  return { version: 3, supplierId: null, steps: {}, nextStep: "eligibility", ...partial };
}

function givenSignup(row: GuidedSignup) {
  useGuidedSignup.setState({ mode: "guided", signup: row, terms: TERMS, error: null });
  mocked.getGuidedSignup.mockResolvedValue({ signup: row, ...TERMS });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSignedIn = false;
  useGuidedSignup.getState().reset();
  useSignupDraft.setState({ draft: { ...EMPTY_SIGNUP_DRAFT }, hydrated: true });
  mocked.saveGuidedSignupStep.mockImplementation(async (_version, step, value) => ({
    signup: signup({ version: 4, steps: { eligibility: HOME, [step]: value }, nextStep: "prints" }),
    ...TERMS,
  }));
});

describe("step 1", () => {
  it("does not offer home printing on a GRIDGO without it", async () => {
    mocked.getHomePrinterOffered.mockResolvedValue(false);
    await render(<SignupStartStep />);
    await waitFor(() => expect(mocked.getHomePrinterOffered).toHaveBeenCalled());
    expect(screen.getByText("Print shop")).toBeTruthy();
    expect(screen.queryByText("Home printer")).toBeNull();
  });

  it("offers Home printer and goes on to the account", async () => {
    mocked.getHomePrinterOffered.mockResolvedValue(true);
    await render(<SignupStartStep />);
    await fireEvent.press(await screen.findByText("Home printer"));
    await fireEvent.press(screen.getByRole("button", { name: /Continue/ }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(auth)/signup/account");
    expect(useSignupDraft.getState().draft.eligibility?.shopKind).toBe("home_printer");
  });
});

it("offers retry when the phone setting is unknown and uses the older steps when it is off", async () => {
  mockSignedIn = true;
  givenSignup(signup({}));
  useSignupDraft.getState().patch({ contactName: "Sam", phone: "09175550123" });
  mockPhoneSetting.mockReturnValueOnce(undefined).mockReturnValueOnce(false);
  await render(<SignupAccountStep />);
  await fireEvent.press(screen.getByTestId("account-send-code"));
  expect(await screen.findByText("Try again")).toBeTruthy();
  expect(screen.queryByText(/Sent to|Resend code/)).toBeNull();
  await fireEvent.press(screen.getByTestId("account-send-code"));
  await waitFor(() => expect(useGuidedSignup.getState().mode).toBe("legacy"));
  expect(mockCreatePhone).not.toHaveBeenCalled();
  expect(mockPhoneSetting).toHaveBeenCalledTimes(2);
});

describe("the home pin", () => {
  it("says who sees what beside GRIDGO's consent, and sends the private pin shape", async () => {
    givenSignup(signup({ steps: { eligibility: HOME, shop: { shopName: "Night prints", contactName: "A", phone: "+639170000412" } }, nextStep: "location" }));
    await render(<SignupPinStep />);
    expect(screen.getByText("Step 4 of 7 · Home printer")).toBeTruthy();
    expect(screen.getByText(HOME_CONSENT)).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: /Use this pin/ }));
    expect(screen.getByText("Enter your barangay.")).toBeTruthy();
    expect(mocked.saveGuidedSignupStep).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText("Drop the pin"));
    await fireEvent.changeText(screen.getByLabelText("Barangay"), "Example barangay");
    await fireEvent.changeText(screen.getByLabelText("Street"), "Example street");
    await fireEvent.press(screen.getByText("Boarding house"));
    await fireEvent.press(screen.getByText(HOME_CONSENT));
    await fireEvent.press(screen.getByRole("button", { name: /Use this pin/ }));

    await waitFor(() =>
      expect(mocked.saveGuidedSignupStep).toHaveBeenCalledWith(3, "location", {
        point: { lat: 7.07, lng: 125.61 },
        barangay: "Example barangay",
        street: "Example street",
        propertyType: "boarding_house",
        consent: { accepted: true, wording: HOME_CONSENT },
      }),
    );
  });
});

describe("the pickup point", () => {
  const PIN = { lat: 7.07, lng: 125.61, label: "Sample barangay" };

  it("starts at the home pin and sends GRIDGO's two wordings with the chosen place", async () => {
    givenSignup(signup({ steps: { eligibility: HOME, location: { point: PIN } }, nextStep: "pickup" }));
    await render(<SignupPickupStep />);
    await fireEvent.press(screen.getByText("A landmark nearby"));
    await fireEvent.press(screen.getByRole("button", { name: /Continue/ }));
    await waitFor(() =>
      expect(mocked.saveGuidedSignupStep).toHaveBeenCalledWith(3, "pickup", {
        mode: "landmark",
        point: { lat: PIN.lat, lng: PIN.lng },
        description: "A landmark nearby",
        consent: { accepted: true, wording: TERMS.homePickupPointConsentWording },
        privacyAgreement: { accepted: true, wording: TERMS.homeFilePrivacyWording },
      }),
    );
  });

  it("needs no point for delivery only", async () => {
    givenSignup(signup({ steps: { eligibility: HOME, location: { point: PIN } }, nextStep: "pickup" }));
    await render(<SignupPickupStep />);
    await fireEvent.press(screen.getByText("Delivery only"));
    await fireEvent.press(screen.getByRole("button", { name: /Continue/ }));
    await waitFor(() =>
      expect(mocked.saveGuidedSignupStep).toHaveBeenCalledWith(3, "pickup", {
        mode: "delivery_only",
        privacyAgreement: { accepted: true, wording: TERMS.homeFilePrivacyWording },
      }),
    );
  });
});

describe("what you print", () => {
  it("has no A3 for a home printer, and prices Short, A4 and Long", async () => {
    givenSignup(signup({ steps: { eligibility: HOME }, nextStep: "prints" }));
    await render(<SignupPrintsStep />);
    expect(screen.queryByText("I also print A3")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: /Continue/ }));
    await waitFor(() =>
      expect(mocked.saveGuidedSignupStep).toHaveBeenCalledWith(
        3,
        "prints",
        expect.objectContaining({
          documents: expect.objectContaining({
            papers: ["short", "a4", "long"],
            pricesMinor: {
              short: { bw: 300, light: 500, full: 800 },
              a4: { bw: 300, light: 500, full: 800 },
              long: { bw: 400, light: 600, full: 1000 },
            },
          }),
        }),
      ),
    );
  });
});
