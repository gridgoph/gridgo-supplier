import { hiddenSegments, parseClientChatMessage, parseClientChatThread } from "@/lib/clientChat";
import { typingLine } from "@/lib/expressChat";

describe("an Express chat", () => {
  it("keeps a teammate's first name on a shop message and marks GRIDGO's system lines", () => {
    const reply = parseClientChatMessage({
      id: "m1", senderLabel: "Bea · Sample Print Hub", senderFirstName: "Bea", senderShop: "Sample Print Hub",
      body: "Yes po", mine: true, createdAt: "2026-11-30T06:41:00.000Z", attachments: [],
    });
    expect(reply).toMatchObject({ senderLabel: "Print shop", senderFirstName: "Bea", systemEvent: null, mine: true });
    const line = parseClientChatMessage({
      id: "m2", senderLabel: "Bea · Sample Print Hub", senderFirstName: "Bea", systemEvent: "accepted",
      body: "Bea accepted the order", mine: false, createdAt: "2026-11-30T06:42:00.000Z", attachments: [],
    });
    expect(line?.systemEvent).toBe("accepted");
    const client = parseClientChatMessage({
      id: "m3", senderLabel: "Client", body: "", mine: false, createdAt: "2026-11-30T06:43:00.000Z",
      attachments: [], hiddenAttachments: [{ marker: "number hidden" }],
    });
    expect(client).toMatchObject({ senderLabel: "Client", senderFirstName: null, hiddenAttachments: 1 });
  });

  it("reads the one-tap replies and who is typing", () => {
    const chat = parseClientChatThread({
      status: "open",
      unread: 0,
      quickReplies: [{ code: "ready_now", text: "Ready na po" }, { code: "", text: "x" }],
      typing: [{ firstName: "Cora", role: "supplier", expiresAt: "2026-11-30T06:43:08.000Z" }],
    });
    expect(chat?.quickReplies).toEqual([{ code: "ready_now", text: "Ready na po" }]);
    expect(chat?.typing).toEqual([{ firstName: "Cora", role: "supplier" }]);
  });

  it("draws a hidden number as its own piece", () => {
    expect(hiddenSegments("Text me at [number hidden] ok")).toEqual([
      { text: "Text me at ", hidden: false },
      { text: "number hidden", hidden: true },
      { text: " ok", hidden: false },
    ]);
  });

  it("puts a teammate first in the typing line", () => {
    expect(typingLine([])).toBeNull();
    expect(typingLine([{ firstName: "Cora", role: "supplier" }])).toEqual({ name: "Cora", client: false, text: "Cora is typing…" });
    expect(
      typingLine([
        { firstName: "Mika", role: "client" },
        { firstName: "Cora", role: "supplier" },
      ]),
    ).toEqual({ name: "Cora", client: false, text: "Cora and Mika are typing…" });
  });
});
