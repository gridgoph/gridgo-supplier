import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AppState } from "react-native";
import { router } from "expo-router";
import MessagesScreen from "@/app/(tabs)/messages";
import TeamChat from "@/app/team-chat";
import { useShopInboxBadge } from "@/hooks/useShopInboxBadge";
import * as api from "@/lib/api";
import { online, readTeamInbox, type TeamInbox, type TeamMessage } from "@/lib/teamChats";
import { useSession } from "@/store/session";
import { useShopInboxStore } from "@/store/shopInbox";

let mockParams: { threadId: string; epoch: string };
jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  Stack: { Screen: () => null },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (fn: () => void) => jest.requireActual("react").useEffect(fn, [fn]),
}));
jest.mock("expo-router/react-navigation", () => ({
  HeaderHeightContext: jest.requireActual("react").createContext(0),
}));
jest.mock("react-native-keyboard-controller", () => ({
  KeyboardAvoidingView: jest.requireActual("react-native").View,
}));

const owner: api.User = {
  id: "owner",
  role: "supplier",
  name: "",
  email: "",
  verificationStatus: "approved",
  designPreview: { enabled: true, minimumBuilds: { ios: 0, android: 0 } },
};
const time = new Date(Date.now() - 30000).toISOString();
const dm = "peer1";
const message: TeamMessage = {
  id: "m1",
  senderFirstName: "Helper",
  body: "Paper is ready",
  mine: false,
  createdAt: time,
};
const group = {
  type: "team",
  kind: "group",
  threadId: "group",
  lastMessage: message,
  updatedAt: time,
  unread: 2,
} as const;
const peer = {
  threadId: dm,
  firstName: "Press",
  role: "staff",
  photoFileId: null,
  online: true,
  lastActiveAt: time,
  unread: 0,
} as const;
const client = {
  type: "client",
  orderId: "job",
  orderNumber: "EX-10",
  status: "production",
  clientFirstName: "Buyer",
  open: true,
  updatedAt: time,
  unread: 1,
  needsReply: true,
  unansweredSince: time,
  owner: { firstName: "Helper", mine: true },
  followedUpBy: [],
  lastMessage: null,
} as const;
const data: TeamInbox = {
  group: { threadId: "group", unread: 2 },
  members: [peer],
  threads: [{ ...client, followedUpBy: [] }, group],
  nextOffset: null,
  clientUnreadCount: 1,
  teamUnreadCount: 2,
  unreadCount: 3,
};
beforeEach(() => {
  AppState.currentState = "active";
  jest.clearAllMocks();
  useSession.getState().adoptClerkUser(owner);
  mockParams = { threadId: "group", epoch: String(useShopInboxStore.getState().teamEpoch) };
  jest.spyOn(api, "listJobs").mockResolvedValue([]);
  jest.spyOn(api, "getShopChats").mockResolvedValue({ threads: [], nextOffset: null, unreadCount: 1 });
  jest
    .spyOn(api.teamChats, "inbox")
    .mockImplementation(async (filter) => ({
      ...data,
      threads: data.threads.filter((t) => filter === "all" || (filter === "clients") === (t.type === "client")),
    }));
  jest.spyOn(api.teamChats, "page").mockResolvedValue({ threadId: "group", messages: [message], nextAfter: null });
  jest.spyOn(api.teamChats, "presence").mockResolvedValue({ lastActiveAt: time });
  jest.spyOn(api.teamChats, "read").mockResolvedValue({ ok: true });
  jest.spyOn(api.teamChats, "send").mockResolvedValue({ message });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  useSession.getState().clearClerkIdentity();
});
it("keeps server priority, job assignment and total across All, Clients and Team", async () => {
  const view = await render(<MessagesScreen />);
  expect(await screen.findByText("CLIENT")).toBeTruthy();
  expect(screen.getByTestId("needs-reply")).toBeTruthy();
  expect(screen.getByText(/Helper accepted/)).toBeTruthy();
  expect(screen.getByTestId("peer-online")).toBeTruthy();
  expect(screen.getByTestId("messages-gridgo-team")).toBeTruthy();
  await fireEvent.press(screen.getByText("Buyer"));
  expect(router.push).toHaveBeenCalledWith({
    pathname: "/job/[id]/client-messages",
    params: { id: "job", client: "Buyer" },
  });
  await fireEvent.press(screen.getByLabelText("Clients"));
  expect(await screen.findByText("Buyer")).toBeTruthy();
  expect(screen.queryByText(/Paper is ready/)).toBeNull();
  await fireEvent.press(screen.getByLabelText("Team"));
  expect(await screen.findByText("Team group")).toBeTruthy();
  expect(screen.queryByText("Buyer")).toBeNull();
  expect(screen.queryByTestId("messages-gridgo-team")).toBeNull();
  await fireEvent.press(screen.getByText("New message to a team member"));
  await fireEvent.press(screen.getByText("Press · Staff"));
  expect(router.push).toHaveBeenCalledWith({ pathname: "/team-chat", params: { ...mockParams, threadId: dm } });
  await fireEvent.press(screen.getByLabelText("Team, Group, 2 unread"));
  expect(router.push).toHaveBeenCalledWith({ pathname: "/team-chat", params: mockParams });
  expect(useShopInboxStore.getState().unreadCount).toBe(3);
  expect(api.getShopChats).not.toHaveBeenCalled();
  expect(api.teamChats.read).not.toHaveBeenCalled();
  await view.unmount();
});
it("checks server time and membership before showing a peer or a direct preview", () => {
  expect(online(peer, new Date(Date.parse(time) + 299999))).toBe(true);
  expect(online(peer, new Date(Date.parse(time) + 300000))).toBe(false);
  expect(online({ ...peer, online: false }, new Date(time))).toBe(false);
  const result = readTeamInbox({
    ...data,
    members: [],
    threads: [client, group, { ...group, threadId: dm, kind: "direct" }],
  });
  expect(result.threads.map((t) => t.type)).toEqual(["client", "team"]);
});
it("discards a late response when permission changes and keeps the ordinary inbox", async () => {
  let finish!: (v: TeamInbox) => void;
  jest.mocked(api.teamChats.inbox).mockReturnValueOnce(
    new Promise((r) => {
      finish = r;
    }),
  );
  const view = await render(<MessagesScreen />);
  await act(async () => useSession.getState().adoptClerkUser({ ...owner, designPreview: undefined }));
  await act(async () => finish(data));
  expect(await screen.findByText("Mine")).toBeTruthy();
  expect(screen.queryByText(/Paper is ready/)).toBeNull();
  expect(useShopInboxStore.getState().unreadCount).toBe(1);
  await view.unmount();
});
it("falls back when enrollment is withdrawn on the next inbox request", async () => {
  jest.mocked(api.teamChats.inbox).mockRejectedValueOnce(new api.ApiError(404, {}));
  const view = await render(<MessagesScreen />);
  expect(await screen.findByText("Mine")).toBeTruthy();
  expect(screen.queryByText("Clients")).toBeNull();
  await view.unmount();
});
it("reads forward, acknowledges only visible messages and catches up after sending", async () => {
  const last = { ...message, id: "m2", body: "Second" };
  jest
    .mocked(api.teamChats.page)
    .mockResolvedValueOnce({ threadId: "group", messages: [message], nextAfter: "m1" })
    .mockResolvedValueOnce({ threadId: "group", messages: [last], nextAfter: null })
    .mockResolvedValue({
      threadId: "group",
      messages: [{ ...message, id: "m3", mine: true, body: "Done" }],
      nextAfter: null,
    });
  const view = await render(<TeamChat />);
  expect(await screen.findByText("Second")).toBeTruthy();
  expect(api.teamChats.page).toHaveBeenCalledWith("group", "m1");
  expect(api.teamChats.read).not.toHaveBeenCalled();
  await fireEvent(screen.getByTestId("team-transcript"), "viewableItemsChanged", {
    viewableItems: [{ item: message, isViewable: true, index: 1 }],
  });
  expect(api.teamChats.read).toHaveBeenCalledWith("group", "m1");
  await fireEvent.changeText(screen.getByLabelText("Team message"), " Done ");
  await fireEvent.press(screen.getByLabelText("Send team message"));
  expect(api.teamChats.send).toHaveBeenCalledWith("group", "Done");
  expect(api.teamChats.page).toHaveBeenLastCalledWith("group", "m2");
  expect(await screen.findByText("Done")).toBeTruthy();
  await view.unmount();
});
it("keeps a rate-limited draft but immediately closes a revoked direct chat", async () => {
  mockParams.threadId = dm;
  jest.mocked(api.teamChats.page).mockResolvedValue({ threadId: dm, messages: [message], nextAfter: null });
  jest
    .mocked(api.teamChats.send)
    .mockRejectedValueOnce(new api.ApiError(429, {}))
    .mockRejectedValueOnce(new api.ApiError(404, {}));
  const view = await render(<TeamChat />);
  await fireEvent.changeText(await screen.findByLabelText("Team message"), "Private");
  await fireEvent.press(screen.getByLabelText("Send team message"));
  expect(await screen.findByText(/Too many messages/)).toBeTruthy();
  expect(screen.getByDisplayValue("Private")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Send team message"));
  expect(await screen.findByText(/unavailable/)).toBeTruthy();
  expect(screen.queryByText(message.body)).toBeNull();
  expect(screen.queryByDisplayValue("Private")).toBeNull();
  expect(useShopInboxStore.getState().teamDenied).toBe(false);
  await view.unmount();
});
it("does not carry a group or composer through a role change", async () => {
  const view = await render(<TeamChat />);
  await fireEvent.changeText(await screen.findByLabelText("Team message"), "Private");
  await act(async () => useSession.getState().adoptClerkUser({ ...owner, shopRole: "staff" }));
  expect(screen.queryByText(message.body)).toBeNull();
  expect(screen.queryByDisplayValue("Private")).toBeNull();
  expect(api.teamChats.page).toHaveBeenCalledTimes(1);
  await view.unmount();
});
function Badge() {
  useShopInboxBadge();
  return null;
}
it("updates the cross-filter badge and only posts presence while active", async () => {
  jest.useFakeTimers();
  const change = jest.spyOn(AppState, "addEventListener");
  const view = await render(<Badge />);
  await waitFor(() => expect(useShopInboxStore.getState().unreadCount).toBe(3));
  expect(api.teamChats.presence).toHaveBeenCalledTimes(1);
  await act(async () => jest.advanceTimersByTimeAsync(60000));
  expect(api.teamChats.presence).toHaveBeenCalledTimes(2);
  const listener = change.mock.calls.find(([event]) => event === "change")![1];
  await act(async () => {
    AppState.currentState = "background";
    listener("background");
    await jest.advanceTimersByTimeAsync(60000);
  });
  expect(api.teamChats.presence).toHaveBeenCalledTimes(2);
  await act(async () => {
    AppState.currentState = "active";
    listener("active");
  });
  expect(api.teamChats.presence).toHaveBeenCalledTimes(3);
  await view.unmount();
});
