import { act, renderHook, waitFor } from "@testing-library/react-native";
import * as Notifications from "expo-notifications";
import { AppState, Platform, type AppStateStatus } from "react-native";

import { usePushNotifications } from "@/hooks/usePushNotifications";
import * as api from "@/lib/api";
import { DEVICE_CAPABILITIES } from "@/lib/push";
import { usePush } from "@/store/push";
import { useSession } from "@/store/session";

/**
 * `POST /devices` reports `capabilities` on every registration and refresh
 * (app start, sign-in, token rotation, foreground return) so GRIDGO only offers
 * Knock (`express_knock`) to shops running a build that can open and answer it,
 * and picks up an updated install on its next launch without signing out.
 */

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn() }),
  useRootNavigationState: () => ({ key: "root" }),
}));

const mocked = Notifications as jest.Mocked<typeof Notifications>;
const granted = { status: "granted", granted: true, canAskAgain: false };
const realOS = Platform.OS;

const shop = {
  id: "supplier-1",
  role: "supplier" as const,
  name: "Shop Owner",
  email: "shop@example.test",
  verificationStatus: "approved" as const,
};

type DeviceRequest = {
  body: Record<string, unknown>;
  authorization: string | null;
};

let fetchMock: jest.Mock;
let onAppState: ((next: AppStateStatus) => void) | null = null;
let onPushToken: ((token: { type: string; data: string }) => void) | null = null;

function deviceRequests(): DeviceRequest[] {
  return fetchMock.mock.calls
    .filter(([url, init]) => String(url).endsWith("/devices") && (init as RequestInit | undefined)?.method === "POST")
    .map(([, init]) => {
      const headers = ((init as RequestInit | undefined)?.headers ?? {}) as Record<string, string>;
      return {
        body: JSON.parse(String((init as RequestInit).body)),
        authorization: headers.Authorization ?? headers.authorization ?? null,
      };
    });
}

beforeAll(() => {
  Object.defineProperty(Platform, "OS", { value: "android", configurable: true });
});

afterAll(() => {
  Object.defineProperty(Platform, "OS", { value: realOS, configurable: true });
});

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.EXPO_PUBLIC_APP_DISTRIBUTION;
  onAppState = null;
  onPushToken = null;

  fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    headers: { get: () => "application/json" },
    text: async () => JSON.stringify({ device: {}, created: false, reassigned: false }),
    json: async () => ({ device: {}, created: false, reassigned: false }),
  });
  global.fetch = fetchMock as unknown as typeof fetch;

  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    onAppState = listener as (next: AppStateStatus) => void;
    return { remove: jest.fn() } as never;
  });

  mocked.getPermissionsAsync.mockResolvedValue(granted as never);
  mocked.getDevicePushTokenAsync.mockResolvedValue({ type: "android", data: "fcm-token-1" } as never);
  mocked.addPushTokenListener.mockImplementation((listener) => {
    onPushToken = listener as (token: { type: string; data: string }) => void;
    return { remove: jest.fn() };
  });

  usePush.setState({
    supported: true,
    permission: "unknown",
    channel: "unknown",
    token: null,
    claimed: false,
    busy: false,
    error: null,
  });
  useSession.setState({ user: null, loading: false, sessionWait: null });
  api.setToken(null);
});

afterEach(() => {
  api.setToken(null);
  jest.restoreAllMocks();
});

it("lists express_knock in the single DEVICE_CAPABILITIES constant", () => {
  expect(DEVICE_CAPABILITIES).toEqual(["express_knock"]);
});

it("sends capabilities on app start for an already signed-in shop without signing out", async () => {
  api.setToken("session-bearer");
  useSession.setState({ user: shop });

  await renderHook(() => usePushNotifications());

  await waitFor(() => expect(deviceRequests()).toHaveLength(1));
  expect(deviceRequests()[0]).toEqual({
    authorization: "Bearer session-bearer",
    body: {
      token: "fcm-token-1",
      platform: "android",
      appRole: "supplier",
      tokenProvider: "fcm",
      capabilities: ["express_knock"],
      installChannel: "apk",
    },
  });
});

it("sends capabilities at signed-out start and again on sign-in with nothing else changed", async () => {
  await renderHook(() => usePushNotifications());

  await waitFor(() => expect(deviceRequests()).toHaveLength(1));
  expect(deviceRequests()[0]).toEqual({
    authorization: null,
    body: {
      token: "fcm-token-1",
      platform: "android",
      appRole: "supplier",
      tokenProvider: "fcm",
      capabilities: ["express_knock"],
      installChannel: "apk",
    },
  });

  api.setToken("session-bearer");
  await act(async () => {
    useSession.setState({ user: shop });
  });

  await waitFor(() => expect(deviceRequests()).toHaveLength(2));
  expect(deviceRequests()[1]).toEqual({
    authorization: "Bearer session-bearer",
    body: {
      token: "fcm-token-1",
      platform: "android",
      appRole: "supplier",
      tokenProvider: "fcm",
      capabilities: ["express_knock"],
      installChannel: "apk",
    },
  });
});

it("sends capabilities on token refresh and on return to the foreground", async () => {
  api.setToken("session-bearer");
  useSession.setState({ user: shop });

  await renderHook(() => usePushNotifications());
  await waitFor(() => expect(deviceRequests()).toHaveLength(1));

  mocked.getDevicePushTokenAsync.mockResolvedValue({ type: "android", data: "fcm-token-rotated" } as never);
  expect(onPushToken).not.toBeNull();
  await act(async () => {
    onPushToken?.({ type: "android", data: "fcm-token-rotated" });
  });

  await waitFor(() => expect(deviceRequests()).toHaveLength(2));
  expect(deviceRequests()[1]).toEqual({
    authorization: "Bearer session-bearer",
    body: {
      token: "fcm-token-rotated",
      platform: "android",
      appRole: "supplier",
      tokenProvider: "fcm",
      capabilities: ["express_knock"],
      installChannel: "apk",
    },
  });

  expect(onAppState).not.toBeNull();
  await act(async () => {
    onAppState?.("active");
  });

  await waitFor(() => expect(deviceRequests()).toHaveLength(3));
  expect(deviceRequests()[2]).toEqual({
    authorization: "Bearer session-bearer",
    body: {
      token: "fcm-token-rotated",
      platform: "android",
      appRole: "supplier",
      tokenProvider: "fcm",
      capabilities: ["express_knock"],
      installChannel: "apk",
    },
  });
});
