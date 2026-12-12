import { act, renderHook } from "@testing-library/react-native";

import { knockFromPush, usePushNotifications } from "@/hooks/usePushNotifications";
import * as api from "@/lib/api";
import { pushTargetRoute } from "@/lib/push";
import { useSession } from "@/store/session";

/**
 * A knock's push (gridgo-api docs/EXPRESS_API.md#knock-a-closed-shop) carries
 * only `notificationId`, `type` and `at`. The knock comes from the owner's
 * own inbox row; Not today answers it before the screen opens.
 */
const mockPush = jest.fn();
const mockLast = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }), useRootNavigationState: () => ({ key: "root" }) }));
jest.mock("expo-notifications", () => ({
  setNotificationHandler: jest.fn(),
  getLastNotificationResponseAsync: () => mockLast(),
  clearLastNotificationResponseAsync: jest.fn(async () => {}),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addPushTokenListener: jest.fn(() => ({ remove: jest.fn() })),
}));
jest.mock("@/store/push", () => ({ usePush: { getState: () => ({ registerIfGranted: jest.fn(), adoptToken: jest.fn() }) } }));
jest.mock("@/lib/api", () => ({ ...jest.requireActual("@/lib/api"), listNotifications: jest.fn(), declineKnock: jest.fn() }));

const owner = { id: "owner", role: "supplier" as const, name: "Owner", email: "owner@test", verificationStatus: "approved" as const };
const tap = (action?: string) => ({
  actionIdentifier: action,
  notification: { request: { identifier: "push_knock", content: { data: { notificationId: "ntf_k", type: "express_knock", at: "2026-12-12T00:00:00Z" } } } },
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  useSession.setState({ user: owner as never, loading: false, sessionWait: null });
});
afterEach(() => jest.useRealTimers());

async function tapped(response: unknown) {
  mockLast.mockResolvedValue(response);
  await renderHook(() => usePushNotifications());
  await act(async () => { jest.advanceTimersByTime(100); });
}

it("opens the knock its inbox row names", async () => {
  (api.listNotifications as jest.Mock).mockResolvedValue([{ id: "ntf_k", userId: "owner", type: "express_knock", knockId: "knk_1", title: "", body: "", read: false, at: "" }]);
  await tapped(tap("knock_see"));
  expect(mockPush).toHaveBeenCalledWith("/knock/knk_1");
  expect(api.declineKnock).not.toHaveBeenCalled();
});

it("answers Not today from the notification, then opens the knock saying so", async () => {
  (api.listNotifications as jest.Mock).mockResolvedValue([{ id: "ntf_k", userId: "owner", type: "express_knock", knockId: "knk_1", title: "", body: "", read: false, at: "" }]);
  (api.declineKnock as jest.Mock).mockResolvedValue({ id: "knk_1", status: "declined" });
  await tapped(tap("knock_not_today"));
  expect(api.declineKnock).toHaveBeenCalledWith("knk_1");
  expect(mockPush).toHaveBeenCalledWith("/knock/knk_1?said=not_today");
});

it("opens the waiting knocks from a grouped notice", async () => {
  (api.listNotifications as jest.Mock).mockResolvedValue([{ id: "ntf_k", userId: "owner", type: "express_knock", knockCount: 3, title: "", body: "", read: false, at: "" }]);
  await tapped(tap());
  expect(mockPush).toHaveBeenCalledWith("/knocks");
});

it("opens the inbox for a knock push this account does not own", async () => {
  (api.listNotifications as jest.Mock).mockResolvedValue([]);
  await tapped(tap("knock_not_today"));
  expect(api.declineKnock).not.toHaveBeenCalled();
  expect(mockPush).toHaveBeenCalledWith("/alerts");
});

describe("knockFromPush", () => {
  it("opens the knock as it stands when Not today is refused (already answered, expired, offline)", async () => {
    (api.declineKnock as jest.Mock).mockRejectedValue(new api.ApiError(409, { error: "knock_expired" }));
    await expect(knockFromPush("knk_1", "knock_not_today")).resolves.toBe("/knock/knk_1");
  });
});

it("routes an express_knock push without an inbox row to the waiting knocks", () => {
  expect(pushTargetRoute({ notificationId: "n", type: "express_knock", orderId: null, at: null })).toBe("/knocks");
});
