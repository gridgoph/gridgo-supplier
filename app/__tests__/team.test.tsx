import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import TeamScreen from "@/app/(tabs)/team";
import TeamInviteScreen from "@/app/team-invite";
import * as api from "@/lib/api";
import { joinTeamLink } from "@/lib/shopTeam";
import { useSession } from "@/store/session";
import { askConfirm, askPick } from "@/store/sheets";
import { useShopWorker } from "@/store/shopWorker";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual("react");
    useEffect(() => callback(), [callback]);
  },
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/components/AlertsBell", () => ({ AlertsBell: () => null }));
jest.mock("@/store/sheets", () => ({ askPick: jest.fn(), askConfirm: jest.fn(async () => true) }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  activeShops: jest.fn(async () => []),
  selectShop: jest.fn(),
  me: jest.fn(),
  getShopTeam: jest.fn(),
  createRoleQr: jest.fn(),
  updateShopMember: jest.fn(async () => ({})),
  removeShopMember: jest.fn(async () => undefined),
}));

const inTwoDays = () => new Date(Date.now() + 47.5 * 3_600_000).toISOString();

const team = () => ({
  members: [
    { userId: "supplier_123", name: "Ana Cruz", role: "owner", status: "active", createdAt: "", updatedAt: "" },
    { userId: "user_staff", name: "Ben Reyes", role: "staff", status: "active", createdAt: "", updatedAt: "" },
    { userId: "user_new", name: "Sam Santos", role: "staff", status: "pending", createdAt: "", updatedAt: "" },
    { userId: "user_gone", name: "Old Hand", role: "staff", status: "removed", createdAt: "", updatedAt: "" },
  ],
  invites: [
    { id: "shi_open", shopId: "supplier_123", kind: "email", identity: "joy@example.com", createdAt: "", expiresAt: inTwoDays(), status: "open" },
    { id: "shi_used", shopId: "supplier_123", kind: "qr", identity: null, createdAt: "", expiresAt: inTwoDays(), status: "claimed" },
  ],
});

/** The extended contract (report F315793B): PIN staff, the week, settings. */
const teamV2 = (overrides: Record<string, unknown> = {}) => ({
  ...team(),
  shop: { id: "supplier_123", name: "Print Hub" },
  members: [
    ...team().members.map((member) => ({ ...member, kind: "account", jobAlerts: true, photoFileId: null })),
    { userId: "user_mgr", name: "Rey Lim", role: "manager", status: "active", kind: "account", jobAlerts: true, photoFileId: null, createdAt: "", updatedAt: "" },
  ],
  pinStaff: [
    { id: "shp_lito", pinStaffId: "shp_lito", kind: "pin", name: "Lito", role: "staff", status: "active", jobAlerts: true, photoFileId: null, onShift: true, createdAt: "", updatedAt: "" },
  ],
  stats: {
    fastestThisWeek: { pinStaffId: "shp_lito", name: "Lito", badge: "fastest_this_week" },
    mission: { code: "accept_within_five_minutes", targetJobs: 10, acceptedJobs: 6, quickAcceptedJobs: 4, completed: false },
    members: [{ pinStaffId: "shp_lito", name: "Lito", jobsThisWeek: 23, acceptedJobs: 20, averageAcceptSeconds: 38 }],
  },
  settings: { jobsHandledBy: "me_and_staff", showRankingToStaff: true },
  ...overrides,
});

const asTeam = (raw: unknown) => jest.requireActual("@/lib/teamRoster").readShopTeam(raw);

function signInAs(shopRole?: "staff" | "manager") {
  useSession.setState({
    user: {
      id: shopRole ? "user_me" : "supplier_123",
      email: "me@shop.ph",
      name: "Me",
      role: "supplier",
      verificationStatus: "approved",
      ...(shopRole ? { shopRole, shopId: "supplier_123", shopStatus: "active" as const } : {}),
    },
    identity: { kind: "supplier" },
    authSource: "clerk",
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  (api.getShopTeam as jest.Mock).mockResolvedValue(asTeam(team()));
  signInAs();
});

const { router } = jest.requireMock("expo-router") as { router: { push: jest.Mock } };

describe("the Team tab (report 628471C9)", () => {
  it("labels the active choices and switches from owner to staff using the shop picker", async () => {
    (api.activeShops as jest.Mock).mockResolvedValueOnce([
      { id: "supplier_123", name: "Print Hub", role: "owner", status: "active" },
      { id: "other", name: "Studio Five", role: "staff", status: "active" },
    ]);
    (askPick as jest.Mock).mockResolvedValueOnce("other");
    (api.me as jest.Mock).mockResolvedValueOnce({
      ...useSession.getState().user, shopId: "other", shopRole: "staff", shopStatus: "active",
    });
    await render(<TeamScreen />);
    const button = await screen.findByText("Switch shop");
    await act(async () => { fireEvent.press(button); });
    expect(askPick).toHaveBeenCalledWith(expect.objectContaining({
      selected: "supplier_123",
      options: [
        { value: "supplier_123", label: "Print Hub", detail: "Owner" },
        { value: "other", label: "Studio Five", detail: "Staff" },
      ],
    }));
    expect(api.selectShop).toHaveBeenCalledWith("other");
    expect(useSession.getState().user?.shopRole).toBe("staff");
  });

  it("shows the shop with everyone on it, the Owner first and named You", async () => {
    (api.getShopTeam as jest.Mock).mockResolvedValue(asTeam(teamV2()));
    await render(<TeamScreen />);
    expect(await screen.findByText("Print Hub")).toBeTruthy();
    expect(screen.getByLabelText("You, Owner")).toBeTruthy();
    expect(screen.getByLabelText("Rey Lim, Manager")).toBeTruthy();
    expect(screen.getByLabelText("Ben Reyes, Staff")).toBeTruthy();
    expect(screen.getByLabelText("Lito, Staff")).toBeTruthy();
    expect(screen.queryByText("Old Hand")).toBeNull();
  });

  it("offers the Owner the three ways to add someone, Send link held as coming soon", async () => {
    (api.getShopTeam as jest.Mock).mockResolvedValue(asTeam(teamV2()));
    await render(<TeamScreen />);
    await screen.findByText("Print Hub");
    expect(screen.getByText("ADD TO YOUR TEAM")).toBeTruthy();
    expect(screen.getByText("EASIEST")).toBeTruthy();
    expect(screen.getByText("SOON")).toBeTruthy();
    expect(
      screen.getByText(
        "Managers can change prices, hours and staff. Staff accept and print jobs. Only you see Money. Remove anyone any time.",
      ),
    ).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByText("Add a manager or staff"));
    });
    expect(router.push).toHaveBeenLastCalledWith("/team-invite");

    await act(async () => {
      fireEvent.press(screen.getByLabelText("Send link, coming soon"));
    });
    expect(router.push).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.press(screen.getByText("Staff without a phone"));
    });
    expect(router.push).toHaveBeenLastCalledWith("/team-pin");
  });

  it("no longer offers this phone to PIN staff from the Team tab", async () => {
    (api.getShopTeam as jest.Mock).mockResolvedValue(asTeam(teamV2()));
    await render(<TeamScreen />);
    await screen.findByText("Print Hub");
    expect(screen.queryByText("Use this phone for PIN staff")).toBeNull();
    expect(screen.queryByText("Show QR")).toBeNull();
  });

  it("hides Staff without a phone from an older GRIDGO", async () => {
    await render(<TeamScreen />);
    await screen.findByText("Ben Reyes");
    expect(screen.queryByText("Staff without a phone")).toBeNull();
  });

  it("opens a person's card, where they are removed", async () => {
    await render(<TeamScreen />);
    await act(async () => {
      fireEvent.press(await screen.findByLabelText("Ben Reyes, Staff"));
    });
    expect(router.push).toHaveBeenLastCalledWith({ pathname: "/team-person", params: { key: "user_staff" } });
  });

  it("still answers someone an older app version sent to wait", async () => {
    await render(<TeamScreen />);
    await screen.findByText("Sam Santos");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Approve Sam Santos"));
    });
    expect(api.updateShopMember).toHaveBeenCalledWith("user_new", { status: "active" });
    (askConfirm as jest.Mock).mockResolvedValueOnce(false);
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Decline Sam Santos"));
    });
    expect(api.removeShopMember).not.toHaveBeenCalled();
  });

  it("says a refusal in words, never a code", async () => {
    (api.updateShopMember as jest.Mock).mockRejectedValueOnce(new api.ApiError(409, { error: "last_shop_owner" }));
    await render(<TeamScreen />);
    await screen.findByText("Sam Santos");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Approve Sam Santos"));
    });
    expect(await screen.findByText(/at least one owner/)).toBeTruthy();
    expect(screen.queryByText(/last_shop_owner/)).toBeNull();
  });

  it("lets a Manager add staff only, and says Money is the owner's", async () => {
    signInAs("manager");
    (api.getShopTeam as jest.Mock).mockResolvedValue(asTeam(teamV2()));
    await render(<TeamScreen />);
    await screen.findByText("Print Hub");
    expect(screen.getByText("Add staff")).toBeTruthy();
    expect(screen.queryByText("Add a manager or staff")).toBeNull();
    expect(screen.getByText(/Only the owner sees Money\.$/)).toBeTruthy();
  });

  it("shows Staff the team and no way to add or manage", async () => {
    signInAs("staff");
    (api.getShopTeam as jest.Mock).mockResolvedValue(
      asTeam(teamV2({ invites: undefined, members: teamV2().members.filter((m) => m.status === "active") })),
    );
    await render(<TeamScreen />);
    await screen.findByText("Print Hub");
    expect(screen.queryByText("ADD TO YOUR TEAM")).toBeNull();
    expect(screen.queryByText("Sam Santos")).toBeNull();
  });

  it("opens My shop on the root stack from the masthead", async () => {
    await render(<TeamScreen />);
    await screen.findByText("Ben Reyes");
    await fireEvent.press(screen.getByLabelText("My shop"));
    expect(router.push).toHaveBeenLastCalledWith("/account");
  });

  it("lets the Owner sign out from the Team tab after confirming", async () => {
    const logout = jest.fn(async () => undefined);
    useSession.setState({ logout });
    (askConfirm as jest.Mock).mockResolvedValueOnce(true);

    await render(<TeamScreen />);
    await screen.findByText("Ben Reyes");
    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));

    expect(askConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        question: "Sign out of GRIDGO on this phone?",
        consequence: expect.stringContaining("Your jobs and earnings stay with GRIDGO"),
        confirmLabel: "Sign out",
        destructive: true,
      }),
    );
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("keeps the session when the user cancels Sign out on the Team tab", async () => {
    const logout = jest.fn(async () => undefined);
    useSession.setState({ logout });
    (askConfirm as jest.Mock).mockResolvedValueOnce(false);

    await render(<TeamScreen />);
    await screen.findByText("Ben Reyes");
    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));

    expect(askConfirm).toHaveBeenCalledTimes(1);
    expect(logout).not.toHaveBeenCalled();
  });

  it.each(["manager", "staff"] as const)("lets %s sign out from the Team tab without hunting", async (role) => {
    signInAs(role);
    const logout = jest.fn(async () => undefined);
    useSession.setState({ logout });
    (askConfirm as jest.Mock).mockResolvedValueOnce(true);
    (api.getShopTeam as jest.Mock).mockResolvedValue(
      asTeam(teamV2({ invites: undefined, members: teamV2().members.filter((m) => m.status === "active") })),
    );

    await render(<TeamScreen />);
    await screen.findByText("Print Hub");
    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));

    expect(askConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        question: "Sign out of GRIDGO on this phone?",
        consequence: "New order alerts stop reaching this phone until you sign in again.",
        confirmLabel: "Sign out",
        destructive: true,
      }),
    );
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("keeps Sign out reachable on the Team tab even when the team cannot load", async () => {
    const logout = jest.fn(async () => undefined);
    useSession.setState({ logout });
    (api.getShopTeam as jest.Mock).mockRejectedValue(new Error("offline"));
    (askConfirm as jest.Mock).mockResolvedValueOnce(true);

    await render(<TeamScreen />);
    await screen.findByText("Your team is not reachable");
    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));

    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("offers Switch person instead of Sign out to a PIN worker on a shared shop phone", async () => {
    const logout = jest.fn(async () => undefined);
    const lock = jest.fn(async () => undefined);
    useSession.setState({
      user: {
        id: "supplier_123",
        email: "owner@shop.ph",
        name: "Owner",
        role: "supplier",
        verificationStatus: "approved",
        shopRole: "staff",
        shopId: "supplier_123",
        shopStatus: "active",
        worker: { pinStaffId: "shp_lito", name: "Lito" },
      },
      identity: { kind: "supplier" },
      authSource: "clerk",
      logout,
    });
    useShopWorker.setState({ lock });

    await render(<TeamScreen />);
    await screen.findByText("Ben Reyes");
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Switch person" }));

    expect(lock).toHaveBeenCalledTimes(1);
    expect(logout).not.toHaveBeenCalled();
  });
});

describe("Add to your team: the role QR", () => {
  const TOKEN = "tokenTOKENtoken_tokenTOKENtoken_tokenTOKEN1";
  const NEXT = "freshFRESHfresh_freshFRESHfresh_freshFRESH2";
  const made = (role: string, token = TOKEN) => ({
    invite: {
      id: `shi_${role}`,
      shopId: "supplier_123",
      kind: "qr",
      identity: null,
      role,
      refreshSeconds: 60,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      status: "open",
    },
    token,
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("starts on Staff, with its access ticked and a one-minute code that works once", async () => {
    (api.createRoleQr as jest.Mock).mockResolvedValue(made("staff"));
    await render(<TeamInviteScreen />);
    expect(await screen.findByText("Scan to join as Staff")).toBeTruthy();
    expect(api.createRoleQr).toHaveBeenCalledWith("staff");
    expect(screen.getByLabelText("QR code to join your shop's team")).toBeTruthy();
    expect(screen.getByText(/works once/)).toBeTruthy();
    expect(screen.getByText("1:00")).toBeTruthy();
    expect(screen.getByLabelText("Accept and print jobs: yes")).toBeTruthy();
    expect(screen.getByLabelText("Chat with students: yes")).toBeTruthy();
    expect(screen.getByLabelText("Change prices and hours: no")).toBeTruthy();
    expect(screen.getByLabelText("Add or remove staff: no")).toBeTruthy();
    expect(screen.getByLabelText("See Money and pay GRIDGO: no")).toBeTruthy();
    expect(screen.getByText("Send link · Soon")).toBeTruthy();
    expect(
      screen.getByText("Only the owner can make managers. Managers can add staff, not other managers. Money stays with the owner."),
    ).toBeTruthy();
    expect(joinTeamLink(TOKEN)).toContain(TOKEN);
  });

  it("gives the Owner a Manager code with Manager access, never Money", async () => {
    (api.createRoleQr as jest.Mock).mockImplementation(async (role: string) => made(role));
    await render(<TeamInviteScreen />);
    await screen.findByText("Scan to join as Staff");
    await act(async () => {
      fireEvent.press(screen.getByRole("radio", { name: "Manager" }));
    });
    expect(await screen.findByText("Scan to join as Manager")).toBeTruthy();
    expect(api.createRoleQr).toHaveBeenLastCalledWith("manager");
    expect(screen.getByLabelText("Change prices and hours: yes")).toBeTruthy();
    expect(screen.getByLabelText("Add or remove staff: yes")).toBeTruthy();
    expect(screen.getByLabelText("See Money and pay GRIDGO: no")).toBeTruthy();
  });

  it("never lets a Manager take the Manager code", async () => {
    signInAs("manager");
    (api.createRoleQr as jest.Mock).mockResolvedValue(made("staff"));
    await render(<TeamInviteScreen />);
    await screen.findByText("Scan to join as Staff");
    const manager = screen.getByRole("radio", { name: "Manager" });
    expect(manager.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    await act(async () => {
      fireEvent.press(manager);
    });
    expect(api.createRoleQr).not.toHaveBeenCalledWith("manager");
  });

  it("asks GRIDGO for the next code by itself when the minute is up", async () => {
    jest.useFakeTimers();
    (api.createRoleQr as jest.Mock).mockResolvedValueOnce(made("staff")).mockResolvedValueOnce(made("staff", NEXT));
    await render(<TeamInviteScreen />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(api.createRoleQr).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(18_000);
    });
    expect(screen.getByText("0:42")).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(43_000);
    });
    expect(api.createRoleQr).toHaveBeenCalledTimes(2);
  });

  it("says why a code could not be made, in words", async () => {
    (api.createRoleQr as jest.Mock).mockRejectedValue(new api.ApiError(403, { error: "invalid_invite_role" }));
    await render(<TeamInviteScreen />);
    await waitFor(() => expect(screen.queryByText(/Scan to join as/)).toBeNull());
    expect(screen.queryByText(/invalid_invite_role/)).toBeNull();
  });
});
