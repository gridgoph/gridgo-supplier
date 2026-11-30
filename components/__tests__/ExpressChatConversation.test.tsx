import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { ExpressChatConversation } from "@/components/ExpressChatConversation";
import * as api from "@/lib/api";
import { useSession } from "@/store/session";

/**
 * One Express chat from the shop's side (report 2F969819 screen S6): every
 * shop reply carries its teammate's name, GRIDGO's lines stand on their own,
 * a hidden number is a chip, someone typing is said, and the composer names
 * who the reply goes out as.
 */

jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("react").useEffect(effect, []);
  },
}));

jest.mock("react-native-keyboard-controller", () => {
  const { View } = require("react-native");
  return { KeyboardAvoidingView: (props: Record<string, unknown>) => <View {...props} /> };
});

jest.mock("@/hooks/useLiveRefresh", () => ({ useLiveRefresh: jest.fn() }));
jest.mock("@/hooks/useShopTeam", () => ({
  useShopTeam: () => ({
    team: {
      people: [
        { key: "a", name: "Bea Santos", role: "staff", status: "active" },
        { key: "o", name: "Dana Cruz", role: "owner", status: "active" },
        { key: "g", name: "Gone Person", role: "staff", status: "removed" },
      ],
    },
  }),
}));

jest.mock("@/components/Screen", () => {
  const { View } = require("react-native");
  return { Screen: ({ children }: { children: React.ReactNode }) => <View>{children}</View> };
});

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getClientChat: jest.fn(),
  sendClientChatMessage: jest.fn(),
  sendClientChatQuickReply: jest.fn(),
  setClientChatTyping: jest.fn(async () => undefined),
  reportClientChatMessage: jest.fn(async () => undefined),
  getDownloadUrl: jest.fn(async () => ({ url: "https://example.test/file" })),
}));

jest.mock("@/store/sheets", () => ({ askPick: jest.fn() }));

const chat = {
  status: "open" as const,
  closesAt: null,
  unread: 0,
  warned: false,
  quickReplies: [
    { code: "ready_now", text: "Ready na po" },
    { code: "printing_now", text: "Printing na" },
    { code: "almost_done", text: "Gamay nalang" },
  ],
  typing: [{ firstName: "Cora", role: "supplier" as const }],
};

const base = { senderFirstName: null, systemEvent: null, hiddenAttachments: 0, mine: false, attachments: [] };
const messages = [
  { ...base, id: "m1", senderLabel: "Client" as const, body: "Pwede ba i-staple by set? Text me [number hidden]", createdAt: "2026-11-30T06:41:00.000Z" },
  { ...base, id: "m2", senderLabel: "Print shop" as const, senderFirstName: "Bea", body: "Yes po, ₱1 per set.", mine: true, createdAt: "2026-11-30T06:41:30.000Z" },
  { ...base, id: "m3", senderLabel: "Print shop" as const, senderFirstName: "Bea", systemEvent: "accepted" as const, body: "Bea accepted the order", createdAt: "2026-11-30T06:42:00.000Z" },
  { ...base, id: "m4", senderLabel: "Print shop" as const, senderFirstName: "Elle", body: "Ready na po, naa sa counter.", createdAt: "2026-11-30T06:56:00.000Z" },
];

beforeEach(() => {
  jest.clearAllMocks();
  useSession.setState({ user: { id: "u1", email: "b@example.test", name: "Bea Santos", role: "supplier", supplierName: "Sample Print Hub" } as api.User });
  jest.mocked(api.getClientChat).mockResolvedValue({ chat, messages, nextAfter: null });
});

it("names each teammate on their replies and says who is typing", async () => {
  await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} />);
  expect(await screen.findByText("Bea · You")).toBeTruthy();
  expect(screen.getByText("Elle")).toBeTruthy();
  expect(screen.getByText("Shared chat · the whole Sample Print Hub team sees this")).toBeTruthy();
  expect(screen.getByText(/^Bea accepted the order · /)).toBeTruthy();
  expect(screen.getByText("Cora is typing…")).toBeTruthy();
  expect(screen.getAllByTestId("number-hidden-chip")).toHaveLength(1);
  expect(screen.queryByText(/\[number hidden\]/)).toBeNull();
  expect(screen.getByPlaceholderText("Reply as Bea")).toBeTruthy();
  // The owner leads the shared chip; a removed teammate is not on it.
  expect(screen.queryByText("G", { includeHiddenElements: true })).toBeNull();
});

it("sends a one-tap reply by its code", async () => {
  jest.mocked(api.sendClientChatQuickReply).mockResolvedValue({
    chat,
    message: { ...base, id: "m5", senderLabel: "Print shop", senderFirstName: "Bea", body: "Printing na", mine: true, createdAt: "2026-11-30T06:58:00.000Z" },
  });
  await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} />);
  await fireEvent.press(await screen.findByTestId("express-chat-quick-printing_now"));
  await waitFor(() => expect(api.sendClientChatQuickReply).toHaveBeenCalledWith("ord_1", "printing_now"));
  // The chip, and now the reply in the transcript.
  await waitFor(() => expect(screen.getAllByText("Printing na")).toHaveLength(2));
});

it("tells the team it is typing, then sends under this person's name", async () => {
  jest.mocked(api.sendClientChatMessage).mockResolvedValue({
    chat,
    message: { ...base, id: "m6", senderLabel: "Print shop", senderFirstName: "Bea", body: "Sige po", mine: true, createdAt: "2026-11-30T06:59:00.000Z" },
  });
  await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} />);
  await fireEvent.changeText(await screen.findByTestId("express-chat-input"), "Sige po");
  expect(api.setClientChatTyping).toHaveBeenCalledWith("ord_1", true);
  await fireEvent.press(screen.getByTestId("express-chat-send"));
  await waitFor(() => expect(api.sendClientChatMessage).toHaveBeenCalledWith("ord_1", "Sige po"));
  expect(await screen.findByText("Sige po")).toBeTruthy();
});

it("offers no composer once the chat has closed", async () => {
  jest.mocked(api.getClientChat).mockResolvedValue({ chat: { ...chat, status: "read_only", quickReplies: [], typing: [] }, messages, nextAfter: null });
  await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} />);
  expect(await screen.findByTestId("express-chat-closed")).toBeTruthy();
  expect(screen.queryByTestId("express-chat-input")).toBeNull();
  expect(screen.queryByText("Cora is typing…")).toBeNull();
});
