import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import MessagesScreen from "@/app/(tabs)/messages";
import * as api from "@/lib/api";
import { parseShopInbox } from "@/lib/shopInbox";
import { useSession } from "@/store/session";
import { useShopInboxStore } from "@/store/shopInbox";

/**
 * The shared shop inbox (report 2F969819 screen S5): the whole team's Express
 * chats, filtered by GRIDGO, with who wrote last, how long a client has
 * waited, and who handled it.
 */

jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  useFocusEffect: (effect: () => void | (() => void)) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(effect, [effect]);
  },
}));
jest.mock("@/hooks/useLiveRefresh", () => ({ useLiveRefresh: jest.fn() }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getShopChats: jest.fn(),
  listJobs: jest.fn(),
}));

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const everything = () =>
  parseShopInbox({
    threads: [
      {
        orderId: "ord_1", orderNumber: "EX-1045", status: "production", clientFirstName: "Mika",
        chat: { status: "open" }, updatedAt: minutesAgo(1), unread: 2, needsReply: true, unansweredSince: minutesAgo(1.5),
        owner: null, followedUpBy: [],
        lastMessage: { id: "m1", senderLabel: "Client", body: "Is it ready? Naa nako sa gawas.", mine: false, createdAt: minutesAgo(1), attachments: [] },
      },
      {
        orderId: "ord_2", orderNumber: "EX-1042", status: "ready_for_dispatch", clientFirstName: "Lia",
        chat: { status: "open" }, updatedAt: minutesAgo(5), unread: 0, needsReply: false, unansweredSince: null,
        owner: { firstName: "Bea", mine: true }, followedUpBy: [{ firstName: "Elle" }],
        lastMessage: { id: "m2", senderLabel: "Elle · Sample Print Hub", senderFirstName: "Elle", body: "Ready na po, naa sa counter.", mine: false, createdAt: minutesAgo(5), attachments: [] },
      },
    ],
    unreadCount: 2,
    nextOffset: null,
  });

const expressJob = {
  id: "ord_2", title: "Express print", state: "ready_for_dispatch", orderType: "express",
  expressOrder: { printSettings: [{ fileId: "f", pages: { total: 12, printed: 12 }, copies: 1, colour: "bw", paper: "a4" }] },
} as unknown as api.Order;

beforeEach(() => {
  jest.clearAllMocks();
  useSession.setState({ user: { id: "u1", email: "b@example.test", name: "Bea Santos", role: "supplier", supplierName: "Sample Print Hub" } as api.User });
  jest.mocked(api.getShopChats).mockImplementation(async (filter) =>
    filter === "needs_reply" ? { ...everything(), threads: everything().threads.slice(0, 1) } : everything(),
  );
  jest.mocked(api.listJobs).mockResolvedValue([expressJob]);
});

it("shows every chat the shop shares, with who wrote, who waits and who handled it", async () => {
  await render(<MessagesScreen />);
  expect(await screen.findByText("Mika")).toBeTruthy();
  expect(screen.getByText("Shared with your team · Sample Print Hub")).toBeTruthy();
  expect(screen.getByText("Needs reply · 1")).toBeTruthy();
  expect(screen.getByText("EX-1045 · Printing")).toBeTruthy();
  expect(screen.getByText("EX-1042 · 12 pages · Ready")).toBeTruthy();
  expect(screen.getByText("No reply yet · 1 min")).toBeTruthy();
  expect(screen.getByText("Elle:", { exact: false })).toBeTruthy();
  expect(screen.getByText("Bea accepted · Elle followed up")).toBeTruthy();
  expect(screen.getByTestId("shop-chat-unread")).toBeTruthy();
  expect(
    screen.getByText("Every staff and the owner see every chat. Your name shows on your replies. Chats close 24 h after pickup."),
  ).toBeTruthy();
  // The tab bar's badge reads the same count.
  expect(useShopInboxStore.getState().unreadCount).toBe(2);
});

it("asks GRIDGO for the chats that need a reply, and opens one with the client's name", async () => {
  await render(<MessagesScreen />);
  await screen.findByText("Lia");
  await fireEvent.press(screen.getByTestId("messages-filter-needs_reply"));
  await waitFor(() => expect(api.getShopChats).toHaveBeenCalledWith("needs_reply"));
  await waitFor(() => expect(screen.queryByText("Lia")).toBeNull());
  await fireEvent.press(screen.getByText("Mika"));
  expect(router.push).toHaveBeenCalledWith({ pathname: "/job/[id]/client-messages", params: { id: "ord_1", client: "Mika" } });
});

it("reads the inbox again when a reply the shop sent lands after it went back", async () => {
  // QA 6 Dec 2026: Back was tapped while the reply was still sending, so the
  // list read before GRIDGO had it and kept showing the client's message.
  await render(<MessagesScreen />);
  expect(await screen.findByText("No reply yet · 1 min")).toBeTruthy();

  const answered = everything();
  answered.threads[0] = {
    ...answered.threads[0],
    needsReply: false,
    unansweredSince: null,
    lastMessage: { ...answered.threads[0].lastMessage!, body: "Ready na po.", senderLabel: "Print shop", senderFirstName: "Bea", mine: true },
  };
  jest.mocked(api.getShopChats).mockResolvedValue(answered);
  await act(async () => useShopInboxStore.getState().markChanged());

  await waitFor(() => expect(screen.queryByText("No reply yet · 1 min")).toBeNull());
  expect(screen.getByText("Ready na po.", { exact: false })).toBeTruthy();
});

it("shows an accepted Express job awaiting payment in the shared inbox with Waiting for payment and opens its chat", async () => {
  const awaitingThread = parseShopInbox({
    threads: [
      {
        orderId: "ord_awaiting",
        orderNumber: "EX-1088",
        status: "awaiting_initial_payment",
        clientFirstName: "Alex",
        chat: { status: "open" },
        updatedAt: minutesAgo(1),
        unread: 0,
        needsReply: false,
        unansweredSince: null,
        owner: { firstName: "Bea", mine: true },
        followedUpBy: [],
        lastMessage: {
          id: "m3",
          senderLabel: "Bea · Sample Print Hub",
          senderFirstName: "Bea",
          systemEvent: "accepted",
          body: "Bea accepted the order",
          mine: true,
          createdAt: minutesAgo(1),
          attachments: [],
        },
      },
    ],
    unreadCount: 0,
    nextOffset: null,
  });
  const awaitingJob = {
    id: "ord_awaiting",
    title: "Express documents",
    state: "awaiting_initial_payment",
    orderType: "express",
    expressOrder: { printSettings: [{ fileId: "f", pages: { total: 20, printed: 20 }, copies: 1, colour: "bw", paper: "a4" }] },
  } as unknown as api.Order;
  jest.mocked(api.getShopChats).mockResolvedValue(awaitingThread);
  jest.mocked(api.listJobs).mockResolvedValue([awaitingJob]);

  await render(<MessagesScreen />);
  expect(await screen.findByText("EX-1088 · 20 pages · Waiting for payment")).toBeTruthy();
  await fireEvent.press(screen.getByText("Alex"));
  expect(router.push).toHaveBeenCalledWith({
    pathname: "/job/[id]/client-messages",
    params: { id: "ord_awaiting", client: "Alex" },
  });
});
