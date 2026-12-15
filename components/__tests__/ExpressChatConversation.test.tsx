import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { router } from "expo-router";

import { ExpressChatConversation } from "@/components/ExpressChatConversation";
import { parsePriceDiscussion } from "@/lib/priceDiscussion";
import * as api from "@/lib/api";
import { useSession } from "@/store/session";
import { resetServerClock } from "@/lib/serverClock";

/**
 * One Express chat from the shop's side (report 2F969819 screen S6): every
 * shop reply carries its teammate's name, GRIDGO's lines stand on their own,
 * a hidden number is a chip, someone typing is said, and the composer names
 * who the reply goes out as.
 */

jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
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
  // A phone that has read GRIDGO's time (lib/serverClock.ts).
  resetServerClock();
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

describe("price discussion (report 14BC3220)", () => {
  const discussion = (overrides: Record<string, unknown> = {}) =>
    parsePriceDiscussion({
      status: "discussing",
      startedAt: new Date(Date.now() - 30_000).toISOString(),
      deadlineAt: new Date(Date.now() + 4 * 60_000 + 12_000).toISOString(),
      listedPrintingMinor: 3600,
      product: { unit: "page", unitCount: 12 },
      offer: null,
      destination: null,
      ...overrides,
    });
  const opening = { ...base, id: "p1", senderLabel: "Print shop" as const, senderFirstName: "Bea", systemEvent: "price_discussion_started" as const, body: "The shop wants to discuss the price.", createdAt: "2026-12-03T00:00:15.000Z" };
  const sentOffer = {
    id: "p2", sentAt: "2026-12-03T00:02:00.000Z", reason: "heavy_ink_or_photos" as const, note: "8 pages are full-page photos",
    oldPrice: { printingMinor: 3600, perUnitMinor: 300, gridgoFeeMinor: 750 },
    newPrice: { printingMinor: 5400, perUnitMinor: 450, gridgoFeeMinor: 1100 },
  };

  it("holds the listed price and the five minutes in a yellow bar, opens with the shop's line, and offers Send agreed price", async () => {
    jest.mocked(api.getClientChat).mockResolvedValue({ chat: { ...chat, priceDiscussion: discussion() }, messages: [opening], nextAfter: null });
    await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} />);
    expect(await screen.findByTestId("price-discussion-bar")).toHaveTextContent(/^Discussing price · Your listed price ₱36\.00 \(₱3\.00 per page\)/);
    expect(screen.getByTestId("price-discussion-clock-time").props.children).toMatch(/^4:1\d$/);
    expect(screen.getByTestId("express-chat-system")).toHaveTextContent("Sample Print Hub wants to discuss the price");
    await fireEvent.press(screen.getByTestId("express-chat-send-price"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/express-price", params: { orderId: "ord_1" } });
  });

  it("shows the one card once sent, and Send agreed price is gone", async () => {
    jest.mocked(api.getClientChat).mockResolvedValue({
      chat: { ...chat, priceDiscussion: discussion({ status: "price_sent", offer: { ...sentOffer } }) },
      messages: [opening, { ...base, id: "p2", senderLabel: "Print shop" as const, senderFirstName: "Bea", systemEvent: "price_offer" as const, priceOffer: sentOffer, body: "The shop sent an agreed price for you to review.", createdAt: "2026-12-03T00:02:00.000Z" }],
      nextAfter: null,
    });
    await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} />);
    const card = await screen.findByTestId("price-offer-card");
    expect(card).toHaveTextContent(/NEW PRICE FROM SAMPLE PRINT HUB/);
    expect(card).toHaveTextContent(/Heavy ink or photos\. “8 pages are full-page photos”/);
    expect(card).toHaveTextContent(/Printing · 12 pages/);
    expect(card).toHaveTextContent(/₱3\.00 → ₱4\.50 per page/);
    expect(screen.getByTestId("price-offer-new")).toHaveTextContent("₱54.00");
    expect(screen.getByTestId("price-offer-status")).toHaveTextContent("Sent. Waiting for the client to agree.");
    // The client's money is never on the shop's screen.
    expect(card).not.toHaveTextContent(/GRIDGO fee|total/i);
    expect(screen.queryByTestId("express-chat-send-price")).toBeNull();
  });

  it("says the result when the discussion ends: agreed, or no deal", async () => {
    jest.mocked(api.getClientChat).mockResolvedValue({ chat: { ...chat, priceDiscussion: discussion({ status: "agreed" }) }, messages: [opening], nextAfter: null });
    const first = await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} />);
    expect(await screen.findByTestId("price-discussion-result")).toHaveTextContent("Client agreed. It's on To do.");
    await first.unmount();

    jest.mocked(api.getClientChat).mockResolvedValue({
      chat: { ...chat, status: "read_only", priceDiscussion: discussion({ status: "timed_out", destination: "another_shop" }) },
      messages: [opening],
      nextAfter: null,
    });
    const second = await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} />);
    expect(await screen.findByTestId("price-discussion-result")).toHaveTextContent("No deal. It went to another shop.");
    expect(screen.queryByTestId("express-chat-send-price")).toBeNull();
    await second.unmount();

    // The client is still choosing, or took the map: no next shop is claimed.
    jest.mocked(api.getClientChat).mockResolvedValue({
      chat: { ...chat, status: "read_only", priceDiscussion: discussion({ status: "disagreed", destination: null }) },
      messages: [opening],
      nextAfter: null,
    });
    await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} />);
    expect(await screen.findByTestId("price-discussion-result")).toHaveTextContent(/^No deal\.$/);
  });

  it("draws report 14BC3220's chat while discussing: plain opening line, no team strip or quick replies, a Message composer", async () => {
    const client = { ...base, id: "c1", senderLabel: "Client" as const, senderFirstName: null, mine: false, body: "Can it be ₱4.50?", createdAt: "2026-12-03T00:01:00.000Z" };
    const mate = { ...base, id: "s1", senderLabel: "Print shop" as const, senderFirstName: "Cora", mine: false, body: "Sure.", createdAt: "2026-12-03T00:01:30.000Z" };
    jest.mocked(api.getClientChat).mockResolvedValue({
      chat: { ...chat, quickReplies: [{ code: "ready", text: "Ready na po" }], priceDiscussion: discussion() },
      messages: [opening, client, mate],
      nextAfter: null,
    });
    await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} />);
    expect(await screen.findByTestId("price-discussion-bar")).toBeTruthy();
    expect(screen.queryByTestId("express-chat-shared")).toBeNull();
    expect(screen.queryByText("Ready na po")).toBeNull();
    expect(screen.getByPlaceholderText("Message")).toBeTruthy();
    // A teammate's name stays over their line on a shared phone.
    expect(screen.getByText("Cora")).toBeTruthy();
    expect(screen.getByText("Can it be ₱4.50?")).toBeTruthy();
  });

  it("Send agreed price goes away when the five minutes run out, with nobody touching the chat", async () => {
    jest.mocked(api.getClientChat).mockResolvedValue({
      chat: { ...chat, priceDiscussion: discussion({ deadlineAt: new Date(Date.now() + 1200).toISOString() }) },
      messages: [opening],
      nextAfter: null,
    });
    await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} />);
    expect(await screen.findByTestId("express-chat-send-price")).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("express-chat-send-price")).toBeNull(), { timeout: 3000 });
  });

  it("Staff see that the price is being discussed, without the shop's price or the button", async () => {
    useSession.setState({ user: { id: "u2", email: "j@example.test", name: "Jo", role: "supplier", supplierName: "Sample Print Hub", shopRole: "staff", shopStatus: "active", shopId: "shop" } as api.User });
    jest.mocked(api.getClientChat).mockResolvedValue({ chat: { ...chat, priceDiscussion: discussion() }, messages: [opening], nextAfter: null });
    await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} />);
    expect(await screen.findByTestId("price-discussion-bar")).toHaveTextContent(/^Discussing price/);
    expect(screen.getByTestId("price-discussion-bar")).not.toHaveTextContent(/₱/);
    expect(screen.queryByTestId("express-chat-send-price")).toBeNull();
  });

  it("Staff read the sent card's reason and status, never its amounts", async () => {
    useSession.setState({ user: { id: "u2", email: "j@example.test", name: "Jo", role: "supplier", supplierName: "Sample Print Hub", shopRole: "staff", shopStatus: "active", shopId: "shop" } as api.User });
    jest.mocked(api.getClientChat).mockResolvedValue({
      chat: { ...chat, priceDiscussion: discussion({ status: "price_sent", offer: sentOffer }) },
      messages: [opening, { ...base, id: "p2", senderLabel: "Print shop" as const, senderFirstName: "Bea", systemEvent: "price_offer" as const, priceOffer: sentOffer, body: "The shop sent an agreed price for you to review.", createdAt: "2026-12-03T00:02:00.000Z" }],
      nextAfter: null,
    });
    await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} />);
    const card = await screen.findByTestId("price-offer-card");
    expect(card).toHaveTextContent(/Heavy ink or photos/);
    expect(card).not.toHaveTextContent(/₱/);
    expect(screen.queryByTestId("price-offer-new")).toBeNull();
  });
});

describe("lowering the price (report 7E79F1DC)", () => {
  const later = (ms: number) => new Date(Date.now() + ms).toISOString();
  const unpaidJob = {
    id: "ord_1", orderType: "express", state: "awaiting_initial_payment", supplierPriceMinor: 3000,
    shopAcceptance: { status: "accepted" },
    payments: { initial: { amountMinor: 3650, status: "not_submitted", submittedAt: null } },
    expressOrder: { acceptFlow: 2, payBy: later(4 * 60_000), printSettings: [{ fileId: "f1" }] },
  } as unknown as api.Order;
  const lowered = {
    ...base, id: "l1", senderLabel: "Print shop" as const, senderFirstName: "Dana", systemEvent: "price_lowered" as const,
    body: "The shop lowered the price.", createdAt: "2026-12-03T00:03:00.000Z",
    priceChange: { id: "l1", at: "2026-12-03T00:03:00.000Z", direction: "lowered" as const, oldPrintingMinor: 3600, newPrintingMinor: 3000 },
  };
  const settings = jest.fn();

  beforeEach(() => {
    settings.mockResolvedValue({ expressPriceLoweringEnabled: true });
    jest.spyOn(api, "getSettings").mockImplementation(settings);
    jest.mocked(api.getClientChat).mockResolvedValue({ chat, messages: [...messages, lowered], nextAfter: null });
  });

  it("keeps regular messages and lowering but hides stale discussion and offer data on fixed jobs", async () => {
    const job = { ...unpaidJob, expressOrder: { ...unpaidJob.expressOrder as object, priceMode: "fixed" } };
    const priceDiscussion = parsePriceDiscussion({ status: "discussing", deadlineAt: later(60_000), listedPrintingMinor: 3000 });
    jest.mocked(api.getClientChat).mockResolvedValue({
      chat: { ...chat, priceDiscussion },
      messages: [...messages, lowered, {
        ...lowered, id: "offer", systemEvent: "price_offer", body: "Old offer",
        priceOffer: { id: "offer", note: null, reason: null, sentAt: null,
          oldPrice: { printingMinor: 3000, perUnitMinor: null, gridgoFeeMinor: null },
          newPrice: { printingMinor: 4000, perUnitMinor: null, gridgoFeeMinor: null } },
      }],
      nextAfter: null,
    });
    await render(<ExpressChatConversation orderId="ord_1" shopName="Print shop" onOpenJob={jest.fn()} job={job} />);
    expect(await screen.findByTestId("express-chat-send-price")).toHaveTextContent("Lower the price");
    expect(screen.queryByTestId("price-discussion-bar")).toBeNull();
    expect(screen.queryByTestId("price-offer-new")).toBeNull();
    expect(screen.getByText(/^You lowered the price/)).toBeTruthy();
    expect(screen.getByText("Ready na po")).toBeTruthy();
  });

  it("says the lower price as the shop's own line, and offers Lower the price in the Pay window", async () => {
    await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} job={unpaidJob} />);
    expect(await screen.findByText(/^You lowered the price to ₱30\.00 · /)).toBeTruthy();
    const button = await screen.findByTestId("express-chat-send-price");
    expect(button).toHaveTextContent("Lower the price");
    await fireEvent.press(button);
    expect(router.push).toHaveBeenCalledWith({ pathname: "/express-price", params: { orderId: "ord_1" } });
  });

  it("offers nothing with the switch off, after a receipt, or for Staff (who see no figure)", async () => {
    settings.mockResolvedValue({});
    const off = await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} job={unpaidJob} />);
    await screen.findByText(/^You lowered the price/);
    await waitFor(() => expect(settings).toHaveBeenCalled());
    expect(screen.queryByTestId("express-chat-send-price")).toBeNull();
    await off.unmount();

    settings.mockResolvedValue({ expressPriceLoweringEnabled: true });
    const paid = { ...unpaidJob, payments: { initial: { amountMinor: 3650, status: "pending_confirmation", submittedAt: later(-1000) } } } as unknown as api.Order;
    const receipt = await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} job={paid} />);
    await screen.findByText(/^You lowered the price/);
    await waitFor(() => expect(settings).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("express-chat-send-price")).toBeNull();
    await receipt.unmount();

    useSession.setState({ user: { id: "u2", email: "j@example.test", name: "Jo", role: "supplier", shopRole: "staff", shopStatus: "active", shopId: "shop" } as api.User });
    await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} job={unpaidJob} />);
    expect(await screen.findByText(/^The shop lowered the price\. · /)).toBeTruthy();
    expect(screen.queryByTestId("express-chat-send-price")).toBeNull();
  });

  it("a card a lower price replaced says so", async () => {
    const card = {
      id: "p2", sentAt: "2026-12-03T00:02:00.000Z", reason: "other" as const, note: null,
      oldPrice: { printingMinor: 3600, perUnitMinor: 300, gridgoFeeMinor: 750 },
      newPrice: { printingMinor: 5400, perUnitMinor: 450, gridgoFeeMinor: 1100 },
    };
    const closed = parsePriceDiscussion({
      status: "lowered", deadlineAt: later(60_000), listedPrintingMinor: 3600, product: { unit: "page", unitCount: 12 }, offer: card,
      priceChanges: [{ id: "l1", direction: "lowered", newPrintingMinor: 3000 }],
    });
    jest.mocked(api.getClientChat).mockResolvedValue({
      chat: { ...chat, priceDiscussion: closed },
      messages: [{ ...base, id: "p2", senderLabel: "Print shop" as const, senderFirstName: "Dana", systemEvent: "price_offer" as const, priceOffer: card, body: "", createdAt: "2026-12-03T00:02:00.000Z" }, lowered],
      nextAfter: null,
    });
    await render(<ExpressChatConversation orderId="ord_1" shopName="Sample Print Hub" onOpenJob={jest.fn()} job={unpaidJob} />);
    expect(await screen.findByTestId("price-offer-status")).toHaveTextContent("You lowered the price instead. No need for the client to agree.");
    expect(screen.getByTestId("price-discussion-result")).toHaveTextContent("You lowered the price to ₱30.00. It's on To do.");
  });
});
