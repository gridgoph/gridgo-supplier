import * as api from "@/lib/api";
import { rootStackKey } from "@/lib/launch";
import { useSession } from "@/store/session";
import { liveGeneration } from "@/lib/live";

const owner = { id: "A", name: "Jo", role: "supplier" as const, email: "", verificationStatus: "approved" as const };
const staff = { id: "B", name: "Print Shop", status: "active", role: "staff" };
const response = (data: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(data) }) as Response;

afterEach(() => {
  jest.restoreAllMocks();
  useSession.getState().clearClerkIdentity();
  api.setToken(null);
});

it("switches from owner to staff, pins shop reads, then follows the saved choice on a fresh login", async () => {
  api.setToken("session");
  useSession.getState().adoptClerkUser(owner);
  const generation = liveGeneration();
  const fetch = jest.spyOn(global, "fetch")
    .mockResolvedValueOnce(response({ shops: [staff, { ...staff, id: "C", status: "pending" }, { ...staff, id: "D", status: "removed" }] }))
    .mockResolvedValueOnce(response({ lastUsedShopId: "B", shop: staff }))
    .mockResolvedValueOnce(response({ user: owner, shop: staff }))
    .mockResolvedValueOnce(response({ jobs: [] }))
    .mockResolvedValueOnce(response({ user: owner, shop: staff }));
  expect(await api.activeShops()).toEqual([staff]);
  await useSession.getState().switchShop("B");
  expect(fetch.mock.calls[1][0]).toEqual(expect.stringMatching(/\/me\/shop-memberships\/selected$/));
  expect(fetch.mock.calls[1][1]).toMatchObject({ method: "PATCH", body: JSON.stringify({ shopId: "B" }) });
  expect(useSession.getState().user).toMatchObject({ id: "A", shopId: "B", shopRole: "staff" });
  expect(rootStackKey(useSession.getState().user)).not.toBe(rootStackKey(owner));
  expect(liveGeneration()).toBeGreaterThan(generation);
  await api.listJobs();
  for (const index of [2, 3]) expect(fetch.mock.calls[index][1]?.headers).toMatchObject({ "X-GRIDGO-Shop-Id": "B" });
  useSession.getState().clearClerkIdentity();
  api.setToken("next-session");
  expect(await api.me()).toMatchObject({ shopId: "B", shopRole: "staff" });
  expect(fetch.mock.calls[4][1]?.headers).not.toHaveProperty("X-GRIDGO-Shop-Id");
});

it("rejects a mismatched projection and keeps the current shop", async () => {
  useSession.getState().adoptClerkUser(owner);
  jest.spyOn(api, "selectShop").mockResolvedValue();
  jest.spyOn(api, "me").mockResolvedValue(owner);
  await expect(useSession.getState().switchShop("B")).rejects.toThrow();
  expect(useSession.getState().user).toEqual(owner);
});

it("a removed target does not revoke access to the current shop", async () => {
  api.setToken("session");
  useSession.getState().adoptClerkUser(owner);
  jest.spyOn(global, "fetch").mockResolvedValue({
    ok: false, status: 403, text: async () => JSON.stringify({ error: "shop_access_removed" }),
  } as Response);
  await expect(useSession.getState().switchShop("B")).rejects.toBeInstanceOf(api.ApiError);
  expect(useSession.getState().user).toEqual(owner);
});
