import { Text } from "react-native";

import { act, render, waitFor } from "@testing-library/react-native";

import { ClerkSessionBridge } from "@/components/ClerkSessionBridge";
import * as api from "@/lib/api";
import { launchHref } from "@/lib/launch";
import { setClerkSignOutHandler, useSession } from "@/store/session";
import { useShopWorker } from "@/store/shopWorker";

let mockRole = "supplier";
let mockIsSignedIn = true;
let mockSessionId: string | null = "sess_current";
let mockClerkUser: {
  primaryEmailAddress?: { emailAddress: string };
  publicMetadata?: Record<string, unknown>;
} | null = {
  primaryEmailAddress: { emailAddress: "shop@example.com" },
  publicMetadata: { gridgoRole: "supplier" },
};
const mockGetToken = jest.fn(async () => "clerk-token");
const mockSignOut = jest.fn(async () => undefined);

jest.mock("@clerk/expo", () => ({
  useAuth: () => ({
    isLoaded: true,
    isSignedIn: mockIsSignedIn,
    sessionId: mockIsSignedIn ? mockSessionId : null,
    getToken: mockGetToken,
  }),
  useClerk: () => ({ signOut: mockSignOut }),
  useUser: () => ({
    user: mockClerkUser
      ? { ...mockClerkUser, publicMetadata: { gridgoRole: mockRole, ...mockClerkUser.publicMetadata } }
      : null,
  }),
}));

describe("ClerkSessionBridge supplier projection", () => {
  beforeEach(() => {
    mockRole = "supplier";
    mockIsSignedIn = true;
    mockSessionId = "sess_current";
    mockClerkUser = {
      primaryEmailAddress: { emailAddress: "shop@example.com" },
      publicMetadata: { gridgoRole: "supplier" },
    };
    useSession.setState({
      user: null,
      loading: false,
      error: null,
      authSource: "none",
      identity: { kind: "signed_out" },
    });
    api.setToken(null);
    api.setTokenProvider(null);
    setClerkSignOutHandler(null);
    jest.clearAllMocks();
  });

  afterEach(() => {
    api.setToken(null);
    api.setTokenProvider(null);
    setClerkSignOutHandler(null);
    jest.restoreAllMocks();
  });

  it("drops a tester when Clerk switches sessions without signing out first", async () => {
    const user = { id: "first", role: "supplier" as const, name: "", email: "" };
    useSession.getState().adoptClerkUser({
      ...user, designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } },
    });
    jest.spyOn(api, "me").mockResolvedValue({ ...user, id: "second" });
    const tree = () => <ClerkSessionBridge><Text>Shell</Text></ClerkSessionBridge>;
    const view = await render(tree());
    expect(useSession.getState().user?.designPreview?.enabled).toBe(true);
    api.setWorkerToken("previous-worker");
    useShopWorker.setState({ shared: true, shopName: "Previous shop" });
    mockSessionId = "sess_next";
    await view.rerender(tree());
    await waitFor(() => expect(useSession.getState().user?.id).toBe("second"));
    expect(useSession.getState().user?.designPreview).toBeUndefined();
    expect(api.currentWorkerToken()).toBeNull();
    expect(useShopWorker.getState()).toMatchObject({ shared: false, shopName: null });
    expect(useSession.getState().identity.kind).toBe("supplier");
    await view.unmount();
  });

  it("keeps a signed-in client on application and team routes only", async () => {
    jest.spyOn(api, "me").mockResolvedValue({
      id: "client", name: "Client", email: "client@example.com", role: "client",
    });
    const view = await render(<ClerkSessionBridge><Text>Shell</Text></ClerkSessionBridge>);
    await waitFor(() => expect(useSession.getState().identity.kind).toBe("unassigned"));
    expect(useSession.getState().user).toBeNull();
    expect(mockSignOut).not.toHaveBeenCalled();
    await view.unmount();
  });

  it.each(["forbidden", "supplier_account_not_found", "membership_required"])(
    "explains withdrawn supplier access after a 403 %s",
    async (error) => {
      jest
        .spyOn(api, "me")
        .mockRejectedValue(new api.ApiError(403, { error }));

      const view = await render(
        <ClerkSessionBridge>
          <Text>Supplier shell</Text>
        </ClerkSessionBridge>,
      );

      await waitFor(() => {
        expect(useSession.getState().identity.kind).toBe("error");
      });
      const identity = useSession.getState().identity;
      expect(identity).toMatchObject({ kind: "error", email: "shop@example.com" });
      if (identity.kind === "error") {
        expect(identity.message).toMatch(/access was withdrawn/i);
        expect(identity.message).toMatch(/Operations/);
      }

      view.unmount();
    },
  );

  it("keeps an expired restored session on sign-in across Clerk user updates", async () => {
    jest.spyOn(api, "me").mockRejectedValue(new api.ApiError(401, { error: "unauthorized" }));
    const view = await render(<ClerkSessionBridge><Text>Shell</Text></ClerkSessionBridge>);
    await waitFor(() => {
      const { identity, user } = useSession.getState();
      expect(launchHref(identity, user)).toBe("/(auth)/login");
    });
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    mockClerkUser = { ...mockClerkUser };
    await view.rerender(<ClerkSessionBridge><Text>Updated shell</Text></ClerkSessionBridge>);
    expect(api.me).toHaveBeenCalledTimes(1);
    mockIsSignedIn = false;
    await view.rerender(<ClerkSessionBridge><Text>Signed out shell</Text></ClerkSessionBridge>);
    const { identity, user } = useSession.getState();
    expect(launchHref(identity, user)).toBe("/(auth)/login");
    await view.unmount();
  });

  it("refreshes a rejected bearer through Clerk's cache-bypassing option", async () => {
    useSession.getState().adoptClerkUser({
      id: "u1", email: "shop@example.com", name: "Shop", role: "supplier", verificationStatus: "approved",
    });
    const fetch = jest.spyOn(global, "fetch")
      .mockResolvedValueOnce({ ok: false, status: 401, text: async () => JSON.stringify({ error: "unauthorized" }) } as Response)
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => JSON.stringify({ jobs: [] }) } as Response);
    const view = await render(<ClerkSessionBridge><Text>Shell</Text></ClerkSessionBridge>);
    await act(async () => { await expect(api.listJobs()).resolves.toEqual([]); });
    expect(mockGetToken.mock.calls).toEqual([[undefined], [{ skipCache: true }]]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(useSession.getState().identity.kind).toBe("supplier");
    await view.unmount();
  });

  it("does not re-ask /auth/me when the shop is already adopted", async () => {
    const shop = {
      id: "u1",
      email: "shop@example.com",
      name: "Ben",
      role: "supplier" as const,
      verificationStatus: "approved" as const,
    };
    useSession.setState({
      user: shop,
      loading: false,
      error: null,
      authSource: "clerk",
      identity: { kind: "supplier" },
    });
    const me = jest.spyOn(api, "me").mockResolvedValue(shop);

    const view = await render(
      <ClerkSessionBridge>
        <Text>Supplier shell</Text>
      </ClerkSessionBridge>,
    );

    await waitFor(async () => {
      await expect(api.getAuthToken()).resolves.toBe("clerk-token");
    });
    expect(me).not.toHaveBeenCalled();
    expect(useSession.getState().identity.kind).toBe("supplier");

    view.unmount();
  });

  it("does not drop an adopted shop when Clerk is signed in but useUser has not arrived", async () => {
    mockClerkUser = null;
    const shop = {
      id: "u1",
      email: "shop@example.com",
      name: "Ben",
      role: "supplier" as const,
      verificationStatus: "approved" as const,
    };
    useSession.setState({
      user: shop,
      loading: false,
      error: null,
      authSource: "clerk",
      identity: { kind: "supplier" },
    });
    jest.spyOn(api, "me").mockImplementation(() => new Promise(() => {}));

    const view = await render(
      <ClerkSessionBridge>
        <Text>Supplier shell</Text>
      </ClerkSessionBridge>,
    );

    expect(useSession.getState().user?.id).toBe("u1");
    expect(useSession.getState().identity.kind).toBe("supplier");

    view.unmount();
  });

  it("adopts from /auth/me when Clerk is signed in before useUser arrives", async () => {
    mockClerkUser = null;
    const shop = {
      id: "u1",
      email: "shop@example.com",
      name: "Ben",
      role: "supplier" as const,
      verificationStatus: "approved" as const,
    };
    jest.spyOn(api, "me").mockResolvedValue(shop);

    const view = await render(
      <ClerkSessionBridge>
        <Text>Supplier shell</Text>
      </ClerkSessionBridge>,
    );

    await waitFor(() => {
      expect(useSession.getState().user?.id).toBe("u1");
    });
    expect(useSession.getState().identity.kind).toBe("supplier");

    view.unmount();
  });
});

it("probes supplier membership when Clerk's primary role is client",async()=>{
  mockRole="client";
  mockIsSignedIn=true;
  mockClerkUser={
    primaryEmailAddress:{emailAddress:"dual@test"},
    publicMetadata:{gridgoRole:"client"},
  };
  useSession.setState({
    user:null,
    loading:false,
    error:null,
    authSource:"none",
    identity:{kind:"signed_out"},
  });
  const member={id:"dual",role:"supplier" as const,name:"Dual",email:"dual@test",verificationStatus:"approved" as const};
  jest.spyOn(api,"me").mockResolvedValue(member);
  const view=await render(<ClerkSessionBridge><Text>Shell</Text></ClerkSessionBridge>);
  await waitFor(()=>expect(useSession.getState().user?.id).toBe("dual"));
  expect(mockSignOut).not.toHaveBeenCalled();
  await view.unmount();jest.restoreAllMocks();api.setTokenProvider(null);

});

it("keeps the off-team notice while Clerk lets go, and gives way to a new sign-in", async () => {
  mockIsSignedIn = true;
  mockSessionId = "sess_current";
  api.setTokenProvider(null);
  const me = jest.spyOn(api, "me").mockRejectedValue(new api.ApiError(403, { error: "shop_access_removed" }));
  // Removed while signed in on sess_current: Clerk still reports it.
  useSession.setState({ authSource: "none", identity: { kind: "signed_out", reason: "team_removed" } });
  const view = await render(
    <ClerkSessionBridge>
      <Text>Supplier shell</Text>
    </ClerkSessionBridge>,
  );
  expect(me).not.toHaveBeenCalled();
  expect(useSession.getState().identity).toEqual({ kind: "signed_out", reason: "team_removed" });

  // The same person signs in again: a different Clerk session.
  mockSessionId = "sess_new";
  await act(async () => {
    view.rerender(
      <ClerkSessionBridge>
        <Text>Supplier shell</Text>
      </ClerkSessionBridge>,
    );
  });
  await waitFor(() => expect(me).toHaveBeenCalled());
});
