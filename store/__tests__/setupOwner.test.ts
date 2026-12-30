import type { User } from "@/lib/api";
import { stillSetupOwner } from "@/hooks/useSetupShop";
import { readHomePrinter } from "@/lib/homePrinter";
import { useHomePrinter } from "@/store/homePrinter";
import { setupOwner, useSession } from "@/store/session";

const owner: User = {
  id: "tester", role: "supplier", email: "", name: "", verificationStatus: "approved",
  designPreview: { enabled: true, minimumBuilds: { android: 0, ios: 0 } },
};

afterEach(() => {
  useSession.getState().clearClerkIdentity();
  useHomePrinter.getState().reset();
});

it("requires the authenticated preview owner and a confirmed storefront", () => {
  useSession.getState().adoptClerkUser(owner);
  const state = useSession.getState();
  expect(stillSetupOwner(owner.id)).toBe(false);
  const home = readHomePrinter({ homePrinter: { level: "verified" } });
  expect(home).toBeTruthy();
  useHomePrinter.setState({ home });
  expect(stillSetupOwner(owner.id)).toBe(false);
  useHomePrinter.setState({ home: false });
  expect(stillSetupOwner(owner.id)).toBe(true);
  expect(stillSetupOwner("another")).toBe(false);
  useHomePrinter.setState({ error: "unavailable" });
  expect(stillSetupOwner(owner.id)).toBe(false);
  expect(setupOwner({ ...state, authSource: "legacy" })).toBeNull();
  expect(setupOwner({ ...state, identity: { kind: "device_locked" } })).toBeNull();
  expect(setupOwner({ ...state, user: { ...owner, shopRole: "owner", verificationStatus: "pending", shopId: "selected" } })).toBe("selected");
  for (const change of [
    { designPreview: undefined }, { shopRole: "staff" }, { shopRole: "manager" },
    { worker: { pinStaffId: "pin", name: "" } }, { verificationStatus: "rejected" },
    { verificationStatus: "suspended" }, { shopStatus: "pending" }, { accountStatus: "removed" },
  ]) {
    expect(setupOwner({ ...state, user: { ...owner, ...change } as User })).toBeNull();
  }
});
