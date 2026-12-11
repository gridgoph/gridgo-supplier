import {
  chatStatusLabel,
  firstNameOf,
  handledLine,
  handlers,
  lastMessageLine,
  parseShopInbox,
  threadReference,
  unansweredLine,
  waitedFor,
} from "@/lib/shopInbox";

const now = new Date("2026-11-30T06:57:00.000Z");

const raw = {
  threads: [
    {
      orderId: "ord_a1b2c3d4e5f6",
      orderNumber: "EX-1045",
      status: "production",
      clientFirstName: "Mika",
      chat: { status: "open", closesAt: null },
      updatedAt: "2026-11-30T06:57:00.000Z",
      unread: 2,
      needsReply: true,
      unansweredSince: "2026-11-30T06:56:00.000Z",
      owner: null,
      followedUpBy: [],
      lastMessage: {
        id: "m1", senderLabel: "Client", body: "Is it ready? Naa nako sa gawas.", mine: false,
        createdAt: "2026-11-30T06:56:00.000Z", attachments: [],
      },
    },
    {
      orderId: "ord_b",
      orderNumber: "EX-1042",
      status: "ready_for_dispatch",
      clientFirstName: "Lia",
      chat: { status: "open" },
      updatedAt: "2026-11-30T06:56:00.000Z",
      unread: 0,
      needsReply: false,
      unansweredSince: null,
      owner: { firstName: "Bea", mine: true },
      followedUpBy: [{ firstName: "Cora" }],
      lastMessage: {
        id: "m2", senderLabel: "Bea · Sample Print Hub", senderFirstName: "Bea", senderShop: "Sample Print Hub",
        body: "Ready na po, naa sa counter. Call [number hidden]", mine: false,
        createdAt: "2026-11-30T06:56:00.000Z", attachments: [],
      },
    },
    { orderNumber: "no id" },
  ],
  unreadCount: 2,
  nextOffset: null,
};

describe("the shared shop inbox", () => {
  it("reads GRIDGO's rows and drops what is not one", () => {
    const inbox = parseShopInbox(raw);
    expect(inbox.unreadCount).toBe(2);
    expect(inbox.threads).toHaveLength(2);
    expect(inbox.threads[1]).toMatchObject({
      orderNumber: "EX-1042",
      clientFirstName: "Lia",
      open: true,
      owner: { firstName: "Bea", mine: true },
      followedUpBy: ["Cora"],
    });
    expect(inbox.threads[1].lastMessage).toMatchObject({ senderLabel: "Print shop", senderFirstName: "Bea" });
    expect(parseShopInbox(null)).toEqual({ threads: [], unreadCount: 0, nextOffset: null });
  });

  it("says how long a client has waited, and only while they wait", () => {
    const [waiting, answered] = parseShopInbox(raw).threads;
    expect(unansweredLine(waiting, now)).toBe("No reply yet · 1 min");
    expect(unansweredLine(answered, now)).toBeNull();
    expect(waitedFor("2026-11-30T06:56:40.000Z", now)).toBe("now");
    expect(waitedFor("2026-11-30T04:50:00.000Z", now)).toBe("2 h");
  });

  it("names who accepted and who followed up", () => {
    const [, thread] = parseShopInbox(raw).threads;
    expect(handledLine(thread)).toBe("Bea accepted · Cora followed up");
    expect(handlers(thread)).toEqual(["Bea", "Cora"]);
    expect(handledLine({ owner: null, followedUpBy: [] })).toBeNull();
  });

  it("leads a teammate's last message with their name, never a hidden number's marker", () => {
    const [client, shop] = parseShopInbox(raw).threads;
    expect(lastMessageLine(client.lastMessage)).toEqual({ sender: null, text: "Is it ready? Naa nako sa gawas." });
    expect(lastMessageLine(shop.lastMessage)).toEqual({
      sender: "Bea",
      text: "Ready na po, naa sa counter. Call number hidden",
    });
  });

  it("speaks order states in the inbox's words", () => {
    expect(chatStatusLabel("awaiting_initial_payment")).toBe("Waiting for payment");
    expect(chatStatusLabel("initial_payment_review")).toBe("Checking payment");
    expect(chatStatusLabel("production")).toBe("Printing");
    expect(chatStatusLabel("ready_for_dispatch")).toBe("Ready");
    expect(chatStatusLabel("completed")).toBe("Picked up");
    expect(chatStatusLabel("something_new")).toBe("Open");
  });

  it("prefers GRIDGO's order number and takes a first name", () => {
    expect(threadReference({ orderId: "ord_x", orderNumber: "EX-1" })).toBe("EX-1");
    expect(threadReference({ orderId: "ord_a1b2c3d4e5f6", orderNumber: "ord_a1b2c3d4e5f6" })).toBe("A1B2-C3D4-E5F6");
    expect(firstNameOf("Bea Santos")).toBe("Bea");
    expect(firstNameOf("  ")).toBeNull();
  });
});
