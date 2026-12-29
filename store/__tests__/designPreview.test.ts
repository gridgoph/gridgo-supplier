import * as api from "@/lib/api";
import { appHeaders, requiresUpdate } from "@/lib/appIdentity";
import { designPreview, useSession } from "@/store/session";

const preview = { enabled: true as const, minimumBuilds: { android: 130, ios: 42 } };
const owner: api.User = {
  id: "account", role: "supplier", email: "", name: "", verificationStatus: "approved", designPreview: preview,
};
const state = useSession.getState;

afterEach(() => {
  jest.restoreAllMocks();
  state().clearClerkIdentity();
});

it("discards the previous pending teammate's approval while a new login is loading", async () => {
  state().adoptClerkUser({ ...owner, shopStatus: "pending" });
  expect(state().identity.kind).toBe("team_pending");
  jest.spyOn(api, "me").mockResolvedValue(owner);
  const read = state().recheckTeam();
  state().setClerkIdentity({ kind: "loading" });
  await read;
  expect(state().identity.kind).toBe("loading");
  expect(state().user).toBeNull();
  expect(designPreview(state())).toBeNull();
});

it("keeps the supplier counters and header names separate", () => {
  const android = { platform: "android" as const, version: "1.0.129", build: 129 };
  const ios = { platform: "ios" as const, version: "1.0.0", build: 42 };
  expect(appHeaders(android)).toEqual({ "X-GRIDGO-App": "supplier/1.0.129+129" });
  expect(appHeaders(ios)).toEqual({ "X-GRIDGO-App": "supplier-ios/1.0.0+42" });
  expect(appHeaders(null)).toEqual({});
  expect(requiresUpdate(preview, android)).toBe(true);
  expect(requiresUpdate(preview, ios)).toBe(false);
  expect(requiresUpdate(preview, { ...ios, build: 41 })).toBe(true);
  expect(requiresUpdate(preview, null)).toBe(false);
  expect(requiresUpdate(null, android)).toBe(false);
  expect(requiresUpdate({ ...preview, minimumBuilds: { android: 0, ios: 0 } }, android)).toBe(false);
});

it("takes preview only from the signed-in supplier, including a refresh that removes it", async () => {
  state().adoptClerkUser(owner);
  expect(designPreview(state())).toEqual(preview);
  expect(designPreview({ ...state(), authSource: "legacy" })).toBeNull();
  expect(designPreview({ ...state(), identity: { kind: "device_locked" } })).toBeNull();
  jest.spyOn(api, "me").mockResolvedValue({ ...owner, designPreview: undefined });
  await state().refresh();
  expect(designPreview(state())).toBeNull();
  for (const change of [
    { worker: { pinStaffId: "pin" } }, { accountStatus: "removed" }, { role: "client" },
    { designPreview: { enabled: true } }, { designPreview: { ...preview, enabled: "true" } },
  ]) {
    state().adoptClerkUser({ ...owner, ...change } as api.User);
    expect(designPreview(state())).toBeNull();
  }
});

it.each(["refresh", "recheckTeam"] as const)("discards a late %s after a role change or logout", async (method) => {
  state().adoptClerkUser(owner);
  jest.spyOn(api, "me").mockResolvedValue(owner);
  const late = state()[method]();
  state().adoptClerkUser({ ...owner, shopRole: "staff", designPreview: undefined });
  await late;
  expect(designPreview(state())).toBeNull();
  expect(state().user?.shopRole).toBe("staff");
  const last = state()[method]();
  state().clearClerkIdentity();
  await last;
  expect(state().user).toBeNull();
});
