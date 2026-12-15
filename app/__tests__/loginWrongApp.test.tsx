import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { emailUnavailableMessage } from "@/lib/afterClerkAuth";

let mockSignInStatus = "needs_first_factor";
let mockIsSignedIn = false;

const mockPassword = jest.fn(async () => {
  mockSignInStatus = "needs_client_trust";
  return { error: null };
});
const mockSendEmailCode = jest.fn(async () => ({ error: null }));
const mockGetToken = jest.fn(async (): Promise<string | null> => "clerk-jwt");
const mockSignOut = jest.fn(async () => undefined);
const mockSetActive = jest.fn(async () => undefined);
const mockStartSSOFlow = jest.fn();
const mockFinalize = jest.fn(async (): Promise<{ error: unknown }> => ({ error: null }));

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() },
  Redirect: () => null,
}));

jest.mock("@clerk/expo", () => ({
  useAuth: () => ({ isSignedIn: mockIsSignedIn, getToken: mockGetToken }),
  useClerk: () => ({ setActive: mockSetActive, signOut: mockSignOut }),
  useUser: () => ({ user: null }),
  useSignIn: () => ({
    signIn: {
      get status() {
        return mockSignInStatus;
      },
      password: mockPassword,
      finalize: mockFinalize,
      mfa: {
        sendEmailCode: mockSendEmailCode,
        verifyEmailCode: jest.fn(),
      },
    },
    fetchStatus: "idle",
  }),
}));

jest.mock("@clerk/expo/experimental", () => ({
  useSSO: () => ({ startSSOFlow: mockStartSSOFlow }),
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

import LoginScreen from "@/app/(auth)/login";
import * as api from "@/lib/api";
import { authDoorOpen, launchHref } from "@/lib/launch";
import { useTeamJoin } from "@/store/teamJoin";
import { useSignInNotice } from "@/store/signInNotice";
import { useSession } from "@/store/session";

const mockRouter = jest.requireMock("expo-router").router as {
  dismissTo: jest.Mock;
  push: jest.Mock;
  replace: jest.Mock;
};

const clientUser = {
  id: "c1",
  email: "mark@example.com",
  name: "Mark",
  role: "client" as const,
};

async function submitClientPassword() {
  await render(<LoginScreen />);
  await fireEvent.changeText(screen.getByLabelText("Email"), "mark@example.com");
  await fireEvent.changeText(screen.getByLabelText("Password"), "client-password");
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });
  await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));
}

describe("Sign in with another GRIDGO membership", () => {
  beforeEach(() => {
    mockSignInStatus = "needs_first_factor";
    mockIsSignedIn = false;
    useTeamJoin.getState().clear();
    useSignInNotice.getState().clear();
    mockRouter.dismissTo.mockClear();
    mockRouter.replace.mockClear();
    mockRouter.push.mockClear();
    mockPassword.mockReset().mockImplementation(async () => {
      mockSignInStatus = "needs_client_trust";
      return { error: null };
    });
    mockSendEmailCode.mockReset().mockResolvedValue({ error: null });
    mockFinalize.mockReset().mockResolvedValue({ error: null });
    mockGetToken.mockReset().mockResolvedValue("clerk-jwt");
    mockSignOut.mockReset().mockResolvedValue(undefined);
    mockStartSSOFlow.mockReset();
    mockSetActive.mockReset().mockResolvedValue(undefined);
    useSession.setState({
      user: null,
      loading: false,
      error: null,
      authSource: "none",
      identity: { kind: "signed_out" },
      sessionWait: null,
    });
    (api.me as jest.Mock).mockResolvedValue({ ...clientUser, role: "rider" });
  });

  it("does not mail a code or leave Sign in when Clerk asks for email next", async () => {
    await submitClientPassword();

    await waitFor(() => {
      expect(screen.getByText(emailUnavailableMessage)).toBeTruthy();
    });
    expect(mockSendEmailCode).not.toHaveBeenCalled();
    expect(screen.queryByText("Check your email")).toBeNull();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockSignOut).toHaveBeenCalled();
  });

  it("mails a new-device code when Clerk has not issued a JWT yet", async () => {
    mockGetToken.mockResolvedValue(null);
    mockFinalize.mockResolvedValue({ error: { message: "needs client trust" } });

    await submitClientPassword();

    await waitFor(() => {
      expect(mockSendEmailCode).toHaveBeenCalled();
      expect(screen.getByText("Check your email")).toBeTruthy();
    });
    expect(screen.queryByText(emailUnavailableMessage)).toBeNull();
  });

  it.each(["apply", "join"])("keeps the Google client identity for %s without granting shop access", async (intent) => {
    (api.me as jest.Mock).mockResolvedValue(clientUser);
    useSignInNotice.setState({ existingEmail: "client@example.com" });
    if (intent === "join") useTeamJoin.getState().holdToken("invite-token");
    mockStartSSOFlow.mockResolvedValue({
      createdSessionId: "sess_google",
      authSessionResult: { type: "success" },
    });
    await render(<LoginScreen />);
    expect(screen.getByDisplayValue("client@example.com")).toBeTruthy();
    expect(screen.getByLabelText("Password").props.value).toBe("");
    await fireEvent.press(screen.getByLabelText("Continue with Google"));
    await waitFor(() => expect(mockSetActive).toHaveBeenCalledWith({ session: "sess_google" }));
    if (intent === "join") {
      expect(mockRouter.dismissTo).toHaveBeenCalledWith("/join-team");
      expect(useTeamJoin.getState().token).toBe("invite-token");
    } else {
      expect(mockRouter.replace).toHaveBeenCalledWith("/(auth)/signup/start");
    }
    expect(mockPassword).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(useSession.getState()).toMatchObject({ user: null, identity: { kind: "unassigned" }, sessionWait: null });
  });

  it("stays on Sign in after a complete password, never the closed-shop screen", async () => {
    mockPassword.mockImplementation(async () => {
      mockSignInStatus = "complete";
      return { error: null };
    });

    await submitClientPassword();

    await waitFor(() => {
      expect(screen.getByText(emailUnavailableMessage)).toBeTruthy();
    });
    expect(mockRouter.replace).not.toHaveBeenCalledWith("/access");
    expect(mockRouter.replace).not.toHaveBeenCalledWith("/(tabs)/home");
    expect(mockSignOut).toHaveBeenCalled();
  });

  // On a phone the Clerk session flips the door guard while it is refused,
  // so the stack remounts on launch. The refusal has to outlive Sign in's
  // own state and bring the person back to it, not to Welcome.
  it("keeps the refusal on Sign in when the stack remounts it", async () => {
    mockPassword.mockImplementation(async () => {
      mockSignInStatus = "complete";
      return { error: null };
    });
    mockSignOut.mockImplementation(async () => {
      // What the Clerk bridge does when Clerk reports signed out.
      useSession.getState().clearClerkIdentity();
    });

    await submitClientPassword();
    await waitFor(() => {
      expect(screen.getByText(emailUnavailableMessage)).toBeTruthy();
      expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    });
    expect(mockSignOut).toHaveBeenCalled();

    const { identity, user } = useSession.getState();
    expect(identity).toEqual({ kind: "signed_out", reason: "refused" });
    expect(launchHref(identity, user)).toBe("/(auth)/login");
    expect(authDoorOpen(identity, user)).toBe(true);

    // A new key is a new mount: Sign in's own state is gone, as on a phone.
    await screen.rerender(<LoginScreen key="remounted" />);
    expect(screen.queryByDisplayValue("mark@example.com")).toBeNull();
    expect(screen.getByText(emailUnavailableMessage)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
  });

  it("drops the old refusal when the next sign-in starts", async () => {
    useSession.setState({ identity: { kind: "signed_out", reason: "refused" } });
    (api.me as jest.Mock).mockResolvedValue({ ...clientUser, role: "supplier" });
    mockPassword.mockImplementation(async () => {
      mockSignInStatus = "complete";
      return { error: null };
    });

    await render(<LoginScreen />);
    expect(screen.getByText(emailUnavailableMessage)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Email"), "shop@example.com");
    await fireEvent.changeText(screen.getByLabelText("Password"), "shop-password");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
    });
    await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(mockRouter.replace).toHaveBeenCalledWith("/(tabs)/home");
    });
    expect(useSession.getState().identity.kind).toBe("supplier");
  });
});
