import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import LoginScreen from "@/app/(auth)/login";
import { spacing, touchTarget } from "@/constants/theme";
import * as api from "@/lib/api";
import { EMPTY_SIGNUP_DRAFT, useSignupDraft } from "@/store/signupDraft";
import { useSession } from "@/store/session";

let mockSignInStatus = "needs_first_factor";
const mockPassword = jest.fn();
const mockFinalize = jest.fn(async () => ({ error: null }));
const mockGetToken = jest.fn(async () => "clerk-jwt");
const mockSignOut = jest.fn(async () => undefined);

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  Redirect: () => null,
}));

jest.mock("@clerk/expo", () => ({
  useAuth: () => ({ isSignedIn: false, getToken: mockGetToken }),
  useClerk: () => ({ setActive: jest.fn(), signOut: mockSignOut }),
  useUser: () => ({
    user: { primaryEmailAddress: { emailAddress: "shop@example.com" } },
  }),
  useSignIn: () => ({
    signIn: {
      get status() {
        return mockSignInStatus;
      },
      password: mockPassword,
      finalize: mockFinalize,
      mfa: {
        sendEmailCode: jest.fn(),
        verifyEmailCode: jest.fn(),
      },
    },
    fetchStatus: "idle",
  }),
}));

jest.mock("@clerk/expo/experimental", () => ({
  useSSO: () => ({ startSSOFlow: jest.fn() }),
}));

jest.mock("@/lib/api", () => {
  const actual = jest.requireActual("@/lib/api") as typeof import("@/lib/api");
  return {
    ...actual,
    getApiBase: () => "https://gridgo.example",
    health: jest.fn().mockResolvedValue({ ok: true }),
    me: jest.fn(),
  };
});

const mockRouter = jest.requireMock("expo-router").router as {
  push: jest.Mock;
  replace: jest.Mock;
};

describe("Sign in of an unmapped Clerk identity", () => {
  beforeEach(() => {
    mockSignInStatus = "needs_first_factor";
    mockRouter.replace.mockClear();
    mockPassword.mockReset();
    mockFinalize.mockClear();
    mockGetToken.mockReset().mockResolvedValue("clerk-jwt");
    useSession.setState({
      user: null,
      loading: false,
      error: null,
      authSource: "none",
      identity: { kind: "signed_out" },
    });
    (api.me as jest.Mock).mockReset().mockRejectedValue(new api.ApiError(401, { error: "unmapped_identity" }));
    useSignupDraft.setState({
      draft: {
        ...EMPTY_SIGNUP_DRAFT,
        shopName: "Mark Prints",
        contactName: "Mark David",
        email: "shop@example.com",
        phone: "09975643866",
      },
      hydrated: true,
    });
  });

  it("clears Sign in above the keyboard and keeps sign-up ahead of help after rejection", async () => {
    mockPassword.mockResolvedValue({ error: { message: "Check your password." } });
    await render(<LoginScreen />);

    const actions = screen.getAllByText(/^(Password|Sign in|New shop|Recover Password|Staff:)/);
    expect(actions.map((node) => node.props.children)).toEqual([
      "Password",
      "Sign in",
      "New shop? Sign up",
      "Recover Password",
      "Staff: sign in with your mobile",
    ]);
    const password = screen.getByLabelText("Password");
    let scroll = password.parent;
    while (scroll && scroll.props.bottomOffset == null) scroll = scroll.parent;
    expect(scroll?.props.bottomOffset).toBe(spacing.lg + touchTarget + spacing.xl);
    expect(scroll?.props.keyboardShouldPersistTaps).toBe("handled");

    await fireEvent.changeText(screen.getByLabelText("Email"), "shop@example.com");
    await fireEvent.changeText(password, "incorrect");
    await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Check your password.")).toBeTruthy();
    expect(screen.getByLabelText("Email").props.value).toBe("shop@example.com");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    await fireEvent.press(screen.getByText("New shop? Sign up"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(auth)/signup/start");
  });

  it("opens apply at step 0, which resumes it, not Home and not a fresh password", async () => {
    mockPassword.mockImplementation(async () => {
      mockSignInStatus = "complete";
      return { error: null };
    });

    await render(<LoginScreen />);
    await fireEvent.changeText(screen.getByLabelText("Email"), "shop@example.com");
    await fireEvent.changeText(screen.getByLabelText("Password"), "shop-password");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    });
    await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      // Step 0 resumes the sign-up wherever it stands (gridgo-supplier#265).
      expect(mockRouter.replace).toHaveBeenCalledWith("/(auth)/signup/start");
    });
    expect(mockRouter.replace).not.toHaveBeenCalledWith("/(tabs)/home");
    expect(mockRouter.replace).not.toHaveBeenCalledWith("/(auth)/signup");
  });
});
