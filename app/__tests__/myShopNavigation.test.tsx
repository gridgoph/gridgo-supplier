import fs from "node:fs";
import path from "node:path";
import { StyleSheet } from "react-native";
import { fireEvent, render, screen } from "@testing-library/react-native";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn() },
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = require("react");
    useEffect(() => callback(), [callback]);
  },
}));

jest.mock("@clerk/expo", () => ({
  useUser: () => ({ user: { firstName: "Alex", lastName: "Rivera", imageUrl: null, primaryEmailAddress: { emailAddress: "alex@example.test" } } }),
}));

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 24, left: 0, right: 0 }),
}));

jest.mock("@/store/sheets", () => ({
  askConfirm: jest.fn(async () => true),
}));

jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  getSettings: jest.fn(async () => ({})),
  me: jest.fn(),
  getSupplierProfile: jest.fn(async () => ({ contactName: "Alex Rivera" })),
  getShopStatus: jest.fn(async () => null),
  getShopHours: jest.fn(async () => ({ hours: { version: 1, schedule: { week: [], closures: [] }, temporarilyClosed: false } })),
  getShopTeam: jest.fn(async () => ({
    members: [
      { userId: "u_owner", name: "Alex Rivera", role: "owner", status: "active", createdAt: "", updatedAt: "" },
      { userId: "u_staff", name: "Sam Cruz", role: "staff", status: "active", createdAt: "", updatedAt: "" },
    ],
    invites: [],
  })),
  getMyReviews: jest.fn(async () => ({ summary: null, ranking: null })),
  listCatalogItems: jest.fn(async () => ({ items: [], nextCursor: null, total: 0 })),
  getTaxonomy: jest.fn(async () => ({ categories: [], materials: [], finishes: [] })),
  getSupplierReadiness: jest.fn(async () => null),
}));

jest.mock("@/hooks/useBoard", () => ({
  ...jest.requireActual("@/hooks/useBoard"),
  loadServiceLines: jest.fn(async () => []),
}));

import { router } from "expo-router";
import AccountScreen from "@/app/account";
import { HeaderActions } from "@/components/HeaderActions";
import { touchTarget } from "@/constants/theme";
import * as api from "@/lib/api";
import { useAlertsStore } from "@/store/alerts";
import { useSession } from "@/store/session";
import { askConfirm } from "@/store/sheets";
import { useShopStatus } from "@/store/shopStatus";
import { useShopWorker } from "@/store/shopWorker";
import { useSupportChatStore } from "@/store/supportChat";

const ROOT = path.resolve(__dirname, "../..");

const ownerUser = {
  id: "u_owner",
  email: "alex@example.test",
  name: "Alex Rivera",
  role: "supplier" as const,
  supplierName: "Test Print Shop",
  verificationStatus: "approved" as const,
};

const managerUser = {
  ...ownerUser,
  id: "u_mgr",
  shopId: "u_owner",
  shopRole: "manager" as const,
  shopStatus: "active" as const,
};

const staffUser = {
  ...ownerUser,
  id: "u_staff",
  shopId: "u_owner",
  shopRole: "staff" as const,
  shopStatus: "active" as const,
};

const sharedWorkerUser = {
  ...staffUser,
  worker: { pinStaffId: "shp_1", name: "Sam" },
};

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__tests__" || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) out.push(full);
  }
  return out;
}

describe("My shop and Products stack header and navigation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.me as jest.Mock).mockResolvedValue(ownerUser);
    useAlertsStore.setState({ unreadCount: 0 });
    useSupportChatStore.setState({ unreadCount: 0 });
    useShopStatus.getState().reset();
    useSession.setState({
      user: ownerUser,
      identity: { kind: "supplier" },
      authSource: "clerk",
      logout: jest.fn(async () => undefined),
    });
  });

  afterEach(() => {
    useSession.setState({ user: null, identity: { kind: "signed_out" }, authSource: "none" });
  });

  it("wires HeaderActions with inline layout tokens for native stack headers", async () => {
    const view = await render(<HeaderActions />);

    const row = screen.getByTestId("stack-header-actions");
    expect(StyleSheet.flatten(row.props.style)).toEqual(
      expect.objectContaining({ flexDirection: "row", alignItems: "center" }),
    );

    const chat = screen.getByRole("button", { name: "Chat" });
    const alerts = screen.getByRole("button", { name: "Alerts" });
    expect(StyleSheet.flatten(chat.props.style)).toEqual(
      expect.objectContaining({ minWidth: touchTarget, minHeight: touchTarget }),
    );
    expect(StyleSheet.flatten(alerts.props.style)).toEqual(
      expect.objectContaining({ minWidth: touchTarget, minHeight: touchTarget }),
    );

    await fireEvent.press(chat);
    expect(router.push).toHaveBeenCalledWith("/chat");
    await fireEvent.press(alerts);
    expect(router.push).toHaveBeenCalledWith("/alerts");
    await view.unmount();
  });

  it.each([
    ["manager", managerUser],
    ["staff", staffUser],
  ])("shows only Alerts in HeaderActions for %s", async (_role, user) => {
    useSession.setState({ user });
    const view = await render(<HeaderActions />);

    expect(screen.queryByRole("button", { name: /Chat/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Alerts" })).toBeTruthy();
    await view.unmount();
  });

  it("hides both Chat and Alerts in HeaderActions on a shared shop phone", async () => {
    useSession.setState({ user: sharedWorkerUser });
    const view = await render(<HeaderActions />);

    expect(screen.queryByRole("button", { name: /Chat/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Alerts/ })).toBeNull();
    await view.unmount();
  });

  it("leaves no stale /(tabs)/account or /(tabs)/catalogues links in app source", () => {
    const stale: string[] = [];
    for (const dir of ["app", "components", "lib", "constants", "hooks", "store"]) {
      for (const file of sourceFiles(path.join(ROOT, dir))) {
        const text = fs.readFileSync(file, "utf8");
        if (/\/\(tabs\)\/(account|catalogues)\b/.test(text)) {
          stale.push(path.relative(ROOT, file));
        }
      }
    }
    expect(stale).toEqual([]);
  });

  it("keeps Sign out in My shop and unwinds the Team row cleanly to the Team tab", async () => {
    const logout = jest.fn(async () => undefined);
    useSession.setState({ user: ownerUser, logout });
    (askConfirm as jest.Mock).mockResolvedValueOnce(true);

    const view = await render(<AccountScreen />);
    expect(await screen.findByText("Test Print Shop")).toBeTruthy();
    // Standard stack header owns the back control; no fake in-page back link.
    expect(screen.queryByTestId("screen-header-back")).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "Team" }));
    expect(router.navigate).toHaveBeenCalledWith("/(tabs)/team");

    await fireEvent.press(screen.getByRole("button", { name: /See all/ }));
    expect(router.push).toHaveBeenCalledWith("/catalogues");

    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));
    expect(logout).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it("keeps Sign out and Products navigation working for a Manager in My shop", async () => {
    const logout = jest.fn(async () => undefined);
    useSession.setState({ user: managerUser, logout });
    (askConfirm as jest.Mock).mockResolvedValueOnce(true);

    const view = await render(<AccountScreen />);
    expect(await screen.findByText("Test Print Shop")).toBeTruthy();
    expect(screen.queryByTestId("screen-header-back")).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "Products" }));
    expect(router.push).toHaveBeenCalledWith("/catalogues");

    await fireEvent.press(screen.getByRole("button", { name: "Sign out" }));
    expect(logout).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it("keeps Switch person working in My shop on a shared shop phone", async () => {
    const lock = jest.fn(async () => undefined);
    useSession.setState({ user: sharedWorkerUser });
    useShopWorker.setState({ lock });

    const view = await render(<AccountScreen />);
    expect(await screen.findByText("Test Print Shop")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "Switch person" }));
    expect(lock).toHaveBeenCalledTimes(1);
    await view.unmount();
  });
});
