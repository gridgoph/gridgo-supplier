import * as api from "@/lib/api";
import { setCurrentShop } from "@/lib/shopContext";

afterEach(() => {
  setCurrentShop(null);
  api.setToken(null);
  jest.restoreAllMocks();
});

it("pins team inbox, presence and exact read receipts to the signed-in selected shop", async () => {
  const reply = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) }) as Response;
  const fetch = jest
    .spyOn(global, "fetch")
    .mockResolvedValue(reply({ ok: true }))
    .mockResolvedValueOnce(
      reply({
        group: { threadId: "group", unread: 3 },
        members: [],
        threads: [],
        nextOffset: null,
        unreadCount: 3,
      }),
    );
  setCurrentShop("active-shop");
  api.setToken("synthetic");
  await api.teamChats.inbox("clients", 50);
  await api.teamChats.presence();
  await api.teamChats.page("group", "last");
  await api.teamChats.send("private", "  Sent  ");
  await api.teamChats.read("private", "seen");
  expect(
    fetch.mock.calls.map(([url, init]) => {
      expect(init?.headers).toMatchObject({ "X-GRIDGO-Shop-Id": "active-shop", "X-GRIDGO-Role": "supplier" });
      return [String(url).split("/me/")[1], init?.method ?? "GET", init?.body];
    }),
  ).toEqual([
    ["team-chats?filter=clients&limit=50&offset=50", "GET", undefined],
    ["team-chats/presence", "POST", "{}"],
    ["team-chats/group?limit=100&after=last", "GET", undefined],
    ["team-chats/private/messages", "POST", JSON.stringify({ body: "Sent" })],
    ["team-chats/private/read", "POST", JSON.stringify({ messageId: "seen" })],
  ]);
});
