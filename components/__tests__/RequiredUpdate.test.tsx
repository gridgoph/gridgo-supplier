import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";

import { RequiredUpdate } from "@/components/RequiredUpdate";
import { me, type User } from "@/lib/api";
import { openAlertStream } from "@/lib/alertStream";
import { useSession } from "@/store/session";

jest.mock("@/lib/buildDistribution", () => ({ installChannel: () => "play" }));
jest.mock("@/lib/alertStream", () => ({
  openAlertStream: jest.fn(() => ({ close: jest.fn(), wake: jest.fn() })),
}));
jest.mock("@/components/SupportChatConversation", () => ({
  UpdateSupportConversation: () => null,
}));

const initial = useSession.getState();
afterEach(() => {
  jest.restoreAllMocks();
  useSession.setState(initial);
});

it("blocks jobs, opens the installed channel and scopes chat to the current shop", async () => {
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  const owner: User = { id: "owner", name: "", email: "", role: "supplier", verificationStatus: "approved" };
  const refresh = jest.fn(async () => {});
  useSession.setState({ user: owner, refresh });
  await render(<RequiredUpdate />);
  expect(screen.queryByText("Later")).toBeNull();
  await fireEvent.press(screen.getByText("Update now"));
  expect(open).toHaveBeenCalledWith("market://details?id=ph.gridgo.supplier");
  await fireEvent.press(screen.getByText("Chat with GRIDGO"));
  await fireEvent.press(screen.getByText("Back to update"));
  expect(screen.queryByText("Back to update")).toBeNull();
  await fireEvent.press(screen.getByText("Chat with GRIDGO"));
  await act(() => useSession.setState({ user: { ...owner, shopId: "other" } }));
  expect(screen.queryByText("Back to update")).toBeNull();
  await fireEvent.press(screen.getByText("Check again"));
  expect(refresh).toHaveBeenCalled();
  expect(screen.getByText(/Couldn’t check for updates/)).toBeTruthy();
  open.mockRestore();
});

it.each(["staff", "manager"] as const)("drops an original owner's chat on an incoming %s change before the read finishes", async (role) => {
  const user: User = { id: "shop", name: "", email: "", role: "supplier", verificationStatus: "approved" };
  useSession.getState().adoptClerkUser(user);
  let finish!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => { finish = resolve; });
  const fetch = jest.spyOn(global, "fetch").mockReturnValue(response);
  await render(<RequiredUpdate />);
  await fireEvent.press(screen.getByText("Chat with GRIDGO"));
  expect(screen.getByText("Back to update")).toBeTruthy();
  const stream = jest.mocked(openAlertStream).mock.calls.at(-1)![0];
  await act(() => stream.onInvalidate?.({ resource: "identity" }));
  expect(screen.queryByText("Back to update")).toBeNull();
  expect(screen.queryByText("Chat with GRIDGO")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => {
    finish({ ok: true, status: 200, text: async () => JSON.stringify({
      user, shop: { id: user.id, name: "Shop", role, status: "active" },
      memberships: [{ role: "supplier" }], approvalCases: [],
    }) } as Response);
    await response;
  });
  expect(useSession.getState().user).toMatchObject({ shopId: user.id, shopRole: role });
  expect(screen.getByText("Contact GRIDGO support")).toBeTruthy();
  expect((await me()).shopRole).toBe(role);
});

it("drops access immediately on a remote removal and ignores job offers", async () => {
  const user: User = { id: "member", shopId: "shop", name: "", email: "", role: "supplier", verificationStatus: "approved" };
  const refresh = jest.fn(async () => {});
  const teamAccessRemoved = jest.fn(() => useSession.setState({ user: null }));
  useSession.setState({ user, refresh, teamAccessRemoved });
  await render(<RequiredUpdate />);
  await fireEvent.press(screen.getByText("Chat with GRIDGO"));
  const stream = jest.mocked(openAlertStream).mock.calls.at(-1)![0];
  await act(() => stream.onInvalidate?.({ resource: "jobs" }));
  expect(screen.getByText("Back to update")).toBeTruthy();
  expect(refresh).not.toHaveBeenCalled();
  await act(() => stream.onAccessRevoked?.());
  expect(teamAccessRemoved).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Back to update")).toBeNull();
});

it.each(["staff", "manager"] as const)("routes %s to public support and drops the owner's chat", async (shopRole) => {
  const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  const owner: User = { id: "member", shopId: "shop", name: "", email: "", role: "supplier", verificationStatus: "approved" };
  useSession.setState({ user: owner });
  await render(<RequiredUpdate />);
  await fireEvent.press(screen.getByText("Chat with GRIDGO"));
  expect(screen.getByText("Back to update")).toBeTruthy();
  await act(() => useSession.setState({ user: { ...owner, shopRole } }));
  expect(screen.queryByText("Back to update")).toBeNull();
  expect(screen.queryByText("Chat with GRIDGO")).toBeNull();
  const link = screen.getByRole("link", { name: "Contact GRIDGO support" });
  await fireEvent.press(link);
  expect(open).toHaveBeenCalledWith("https://gridgo.talasora.com/support");
  open.mockRejectedValueOnce(new Error("no browser"));
  await fireEvent.press(link);
  expect(screen.getByText(/in your browser/)).toBeTruthy();
  await act(() => useSession.setState({ user: owner }));
  expect(screen.queryByText("Back to update")).toBeNull();
  expect(screen.getByText("Chat with GRIDGO")).toBeTruthy();
  open.mockRestore();
});
