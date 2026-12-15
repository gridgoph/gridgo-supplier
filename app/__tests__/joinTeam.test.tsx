import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { router } from "expo-router";
import AccountScreen from "@/app/account";
import JoinProfileScreen from "@/app/join-profile";
import JoinTeamScreen from "@/app/join-team";
import TeamWaitingScreen from "@/app/team-waiting";
import { JobTimeline } from "@/components/JobTimeline";
import * as api from "@/lib/api";
import { enterJoinedShop } from "@/lib/teamJoinFlow";
import { useSession } from "@/store/session";
import { useTeamJoin } from "@/store/teamJoin";

let mockSignedIn = true;
jest.mock("@clerk/expo", () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: mockSignedIn }),
  useUser: () => ({ user: { firstName: "Sam", lastName: "Santos", primaryEmailAddress: { emailAddress: "sam@example.com" } } }),
}));
jest.mock("expo-linking", () => ({ useLinkingURL: () => null }));
const mockRequestCamera = jest.fn(async () => ({ granted: true, canAskAgain: true }));
let mockCamera: { granted: boolean; canAskAgain: boolean } | null = { granted: false, canAskAgain: true };
jest.mock("expo-camera", () => ({
  useCameraPermissions: () => [mockCamera, mockRequestCamera],
  CameraView: () => null,
}));
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn() },
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual("react");
    useEffect(() => callback(), [callback]);
  },
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/store/sheets", () => ({ askConfirm: jest.fn(async () => true) }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  discoverShopInvites: jest.fn(),
  claimShopInvite: jest.fn(),
  selectShop: jest.fn(),
  previewShopInvite: jest.fn(),
  updateTeamSelf: jest.fn(async () => undefined),
  me: jest.fn(),
}));

const TOKEN = "tokenTOKENtoken_tokenTOKENtoken_tokenTOKEN1";
const inTwoDays = () => new Date(Date.now() + 47.5 * 3_600_000).toISOString();
const pendingBootstrap = {
  id: "user_456",
  email: "",
  name: "Sam Santos",
  role: "supplier" as const,
  supplierName: "Print Shop",
  shopId: "supplier_123",
  shopRole: "staff" as const,
  shopStatus: "pending" as const,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockSignedIn = true;
  mockCamera = { granted: false, canAskAgain: true };
  useTeamJoin.getState().clear();
  (api.discoverShopInvites as jest.Mock).mockResolvedValue([]);
  useSession.setState({ user: null, identity: { kind: "unassigned" }, authSource: "clerk", sessionWait: null });
});

describe("joining a team (report 628471C9)", () => {
  it("asks a signed-out person for their own mobile login first", async () => {
    mockSignedIn = false;
    await render(<JoinTeamScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText("Continue with my mobile"));
    });
    expect(router.push).toHaveBeenCalledWith("/(auth)/join-account");
    await act(async () => {
      fireEvent.press(screen.getByText("Sign in with email"));
    });
    expect(router.push).toHaveBeenCalledWith("/(auth)/login");
    expect(useTeamJoin.getState().joining).toBe(true);
  });

  it("step 1: scan your shop's QR, then the camera on the tap that asks", async () => {
    await render(<JoinTeamScreen />);
    expect(screen.getByText("Step 1 of 3")).toBeTruthy();
    expect(screen.getByText("Scan your shop's QR")).toBeTruthy();
    expect(screen.getByText("No email, no password. The QR connects you to the shop.")).toBeTruthy();
    expect(screen.getByText("Ang camera gamiton ra para i-scan ang code.")).toBeTruthy();
    expect(mockRequestCamera).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getByText("Allow camera"));
    });
    expect(mockRequestCamera).toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith("/scan-team");
  });

  it("reads a role QR back without using it, and opens the profile step", async () => {
    (api.previewShopInvite as jest.Mock).mockResolvedValue({ role: "staff", shopName: "Print Shop" });
    useTeamJoin.getState().holdToken(TOKEN);
    await render(<JoinTeamScreen />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(api.previewShopInvite).toHaveBeenCalledWith(TOKEN);
    expect(api.claimShopInvite).not.toHaveBeenCalled();
    expect(useTeamJoin.getState().preview).toEqual({ role: "staff", shopName: "Print Shop" });
    expect(router.replace).toHaveBeenCalledWith("/join-profile");
  });

  it("joins with an older invite link only when the person taps Join, then waits for the Owner", async () => {
    (api.previewShopInvite as jest.Mock).mockResolvedValue(null);
    (api.claimShopInvite as jest.Mock).mockResolvedValue(null);
    (api.me as jest.Mock).mockResolvedValue(pendingBootstrap);
    useTeamJoin.getState().holdToken(TOKEN);
    await render(<JoinTeamScreen />);
    const join = await screen.findByLabelText("Join with this invite");
    expect(api.claimShopInvite).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(join);
    });
    expect(api.claimShopInvite).toHaveBeenCalledWith({ token: TOKEN }, undefined);
    expect(router.replace).toHaveBeenCalledWith("/team-waiting");
  });

  it("says a used code changed, in words", async () => {
    (api.previewShopInvite as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "shop_invite_used" }));
    useTeamJoin.getState().holdToken(TOKEN);
    await render(<JoinTeamScreen />);
    expect(await screen.findByText("This code changed. Scan the new one on the owner's phone.")).toBeTruthy();
    expect(useTeamJoin.getState().token).toBeNull();
  });

  it("still finds an invite an older owner app sent to the person's email", async () => {
    (api.discoverShopInvites as jest.Mock).mockResolvedValue([
      {
        id: "shi_1",
        shopId: "supplier_123",
        kind: "email",
        identity: "sam@example.com",
        createdAt: "",
        expiresAt: inTwoDays(),
        status: "open",
        shop: { id: "supplier_123", name: "Print Shop" },
      },
    ]);
    (api.claimShopInvite as jest.Mock).mockResolvedValue({ id: "supplier_123", name: "Print Shop", role: "staff", status: "pending" });
    (api.me as jest.Mock).mockResolvedValue(pendingBootstrap);
    await render(<JoinTeamScreen />);
    await act(async () => {
      fireEvent.press(await screen.findByLabelText("Join Print Shop"));
    });
    expect(api.claimShopInvite).toHaveBeenCalledWith({ inviteId: "shi_1" }, undefined);
    expect(useSession.getState().identity).toEqual({ kind: "team_pending", shopName: "Print Shop" });
    expect(router.replace).toHaveBeenCalledWith("/team-waiting");
  });
});

describe("step 3: the staff profile", () => {
  beforeEach(() => {
    useTeamJoin.getState().holdToken(TOKEN);
    useTeamJoin.getState().holdPreview({ role: "staff", shopName: "Print Shop" });
  });

  it("says which shop and role before joining, and joins with the name typed", async () => {
    (api.claimShopInvite as jest.Mock).mockResolvedValue({ id: "supplier_123", name: "Print Shop", role: "staff", status: "active" });
    (api.me as jest.Mock).mockResolvedValue({ ...pendingBootstrap, shopStatus: "active", verificationStatus: "approved" });
    await render(<JoinProfileScreen />);
    expect(screen.getByText("Step 3 of 3")).toBeTruthy();
    expect(screen.getByText("Your staff profile")).toBeTruthy();
    expect(screen.getByText("Print Shop · as Staff")).toBeTruthy();
    expect(screen.getByText("Optional · Pwede ra wala")).toBeTruthy();
    expect(screen.getByLabelText("Your name").props.value).toBe("Sam");
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Your name"), "Joan");
    });
    await act(async () => {
      fireEvent.press(screen.getByText("Join the team"));
    });
    expect(api.claimShopInvite).toHaveBeenCalledWith({ token: TOKEN }, "Joan");
    expect(api.selectShop).toHaveBeenCalledWith("supplier_123");
    expect((api.selectShop as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan((api.me as jest.Mock).mock.invocationCallOrder[0]);
    expect(api.updateTeamSelf).not.toHaveBeenCalled();
    expect(useSession.getState().identity.kind).toBe("supplier");
    expect(router.replace).toHaveBeenCalledWith("/");
    expect(useTeamJoin.getState().token).toBeNull();
  });

  it("opens the invited shop over the owner’s shop or a previous selection, retrying only selection", async () => {
    useSession.getState().adoptClerkUser({ ...pendingBootstrap, shopId: "previous", shopRole: "owner", shopStatus: "active" });
    (api.claimShopInvite as jest.Mock).mockResolvedValue({ id: "supplier_123", name: "Print Shop", role: "staff", status: "active" });
    (api.selectShop as jest.Mock).mockRejectedValueOnce(new Error("offline"));
    (api.me as jest.Mock).mockResolvedValue({ ...pendingBootstrap, shopStatus: "active" });
    await render(<JoinProfileScreen />);
    await act(async () => { fireEvent.press(screen.getByText("Join the team")); });
    expect(screen.getByText(/You joined Print Shop/)).toBeTruthy();
    expect(api.me).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(useSession.getState().user?.shopId).toBe("previous");
    await act(async () => { fireEvent.press(screen.getByText("Open shop")); });
    expect(api.claimShopInvite).toHaveBeenCalledTimes(1);
    expect(api.selectShop).toHaveBeenCalledTimes(2);
    expect(api.me).toHaveBeenCalledWith({ shopId: "supplier_123" });
    expect(useSession.getState().user).toMatchObject({ shopId: "supplier_123", shopRole: "staff" });
  });

  it("names a Manager's profile as a Manager's", async () => {
    useTeamJoin.getState().holdPreview({ role: "manager", shopName: "Print Shop" });
    await render(<JoinProfileScreen />);
    expect(screen.getByText("Your manager profile")).toBeTruthy();
    expect(screen.getByText("Print Shop · as Manager")).toBeTruthy();
  });

  it("asks for a name before joining", async () => {
    await render(<JoinProfileScreen />);
    await act(async () => {
      fireEvent.changeText(screen.getByLabelText("Your name"), " ");
    });
    await act(async () => {
      fireEvent.press(screen.getByText("Join the team"));
    });
    expect(api.claimShopInvite).not.toHaveBeenCalled();
  });

  it("sends the person back to the camera when the code changed while they typed", async () => {
    (api.claimShopInvite as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "shop_invite_expired" }));
    await render(<JoinProfileScreen />);
    await act(async () => {
      fireEvent.press(screen.getByText("Join the team"));
    });
    expect(screen.getByText("This code changed. Scan the new one on the owner's phone.")).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText("Scan the new code"));
    });
    expect(router.replace).toHaveBeenCalledWith("/scan-team");
    expect(useTeamJoin.getState().name).toBe("Sam");
  });
});

describe("waiting for the Owner", () => {
  it("opens the shop by itself once the Owner approves", async () => {
    jest.useFakeTimers();
    useSession.setState({ identity: { kind: "team_pending", shopName: "Print Shop" } });
    (api.me as jest.Mock).mockResolvedValue({ ...pendingBootstrap, shopStatus: "active", verificationStatus: "approved" });
    await render(<TeamWaitingScreen />);
    expect(screen.getByText("Waiting for the owner")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });
    jest.useRealTimers();
    expect(useSession.getState().user?.shopRole).toBe("staff");
    expect(useSession.getState().identity.kind).toBe("supplier");
  });
});

describe("who did it", () => {
  it("names the teammate and their role on each step of the order history", async () => {
    await render(
      <JobTimeline
        timeline={[
          { at: "2026-11-08T08:00:00.000Z", state: "payment_authorized", note: "", actor: { userId: "u", name: "Sam Santos", role: "staff" } },
          { at: "2026-11-08T09:00:00.000Z", state: "in_production", note: "", by: "user_ana" },
          { at: "2026-11-08T09:00:00.000Z", state: "awaiting_checkout", note: "", by: "system" },
        ]}
        actions={[{ id: "a2", at: "2026-11-08T09:00:00.000Z", action: "order.transition", actor: { userId: "user_ana", name: "Ana Cruz", role: "owner" } }]}
      />,
    );
    expect(screen.getByText(/· Sam Santos \(Staff\)$/)).toBeTruthy();
    expect(screen.getAllByText(/· Ana Cruz \(Owner\)$/)).toHaveLength(1);
    expect(screen.getByText(/· GRIDGO$/)).toBeTruthy();
  });
});

describe("a Staff member's account", () => {
  it("shows who they are and whose shop, with none of the Owner's settings", async () => {
    useSession.setState({
      user: { ...pendingBootstrap, shopStatus: "active", verificationStatus: "approved" },
      identity: { kind: "supplier" },
    });
    await render(<AccountScreen />);
    expect(screen.getByText("Sam Santos")).toBeTruthy();
    expect(screen.getByText("Print Shop")).toBeTruthy();
    expect(screen.getByText("Staff")).toBeTruthy();
    // Back to Team now lives in the native stack header, not a fake text link.
    expect(screen.queryByText("Team")).toBeNull();
    for (const ownerOnly of ["Earnings", "Your board", "Shop hours & closures", "Where you get paid", "Report a problem"]) {
      expect(screen.queryByText(ownerOnly)).toBeNull();
    }
  });
});

it("enters the shop before the optional photo sends and never redirects on completion", async () => {
  (api.me as jest.Mock).mockResolvedValue({ ...pendingBootstrap, shopStatus: "active" });
  useTeamJoin.getState().holdToken(TOKEN);
  let finish!: () => void;
  const upload = new Promise<void>((resolve) => { finish = resolve; });
  let started!: () => void;
  const uploading = new Promise<void>((resolve) => { started = resolve; });
  const photo = () => { started(); return upload; };
  const joining = enterJoinedShop({ id: "supplier_123", name: "Print Shop", role: "staff", status: "active" }, photo);
  await uploading;
  expect(router.replace).toHaveBeenCalledWith("/");
  expect(useTeamJoin.getState().token).toBeNull();
  finish();
  await joining;
  expect(router.replace).toHaveBeenCalledTimes(1);
});
