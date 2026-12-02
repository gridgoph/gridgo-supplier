/**
 * The iPhone build's Firebase token source (`lib/firebaseMessaging.ios.ts`).
 *
 * What it must never do is throw: Expo Go has no Firebase, and a build made
 * without GoogleService-Info.plist has the module but no configured app. Both
 * must read as "no Firebase", so push falls back to what it did before.
 */

type Loaded = typeof import("../firebaseMessaging.ios");

const getApps = jest.fn<unknown[], []>(() => []);
const messagingInstance = { name: "messaging" };
const apnsToken = "a".repeat(64);
const readExpoToken = jest.fn(async (): Promise<string | null> => apnsToken);
const native = {
  getMessaging: jest.fn(() => messagingInstance),
  isDeviceRegisteredForRemoteMessages: jest.fn(() => true),
  getAPNSToken: jest.fn<Promise<string | null>, []>(async () => null),
  setAPNSToken: jest.fn(async (): Promise<void> => undefined),
  getToken: jest.fn(async () => "fcm-ios-token"),
  onTokenRefresh: jest.fn(() => () => undefined),
};

function load(): Loaded {
  let loaded: Loaded | undefined;
  jest.isolateModules(() => {
    jest.doMock("@react-native-firebase/app", () => ({ getApps }));
    jest.doMock("@react-native-firebase/messaging", () => native);
    loaded = require("../firebaseMessaging.ios") as Loaded;
  });
  return loaded!;
}

beforeEach(() => {
  jest.clearAllMocks();
  getApps.mockReturnValue([]);
  native.getAPNSToken.mockResolvedValue(null);
});

it("is absent when the build has no configured Firebase app", () => {
  expect(load().getFirebaseMessaging()).toBeNull();
  expect(native.getMessaging).not.toHaveBeenCalled();
});

it("is absent, not thrown, when the native module will not load", () => {
  getApps.mockImplementation(() => {
    throw new Error("Native module RNFBAppModule not found");
  });
  expect(load().getFirebaseMessaging()).toBeNull();
});

it("hands Firebase this launch's APNs token before asking for FCM, even on an already registered phone", async () => {
  getApps.mockReturnValue([{ name: "[DEFAULT]" }]);
  let finishHandoff!: () => void;
  let startHandoff!: () => void;
  const handoffStarted = new Promise<void>((resolve) => {
    startHandoff = resolve;
  });
  native.setAPNSToken.mockImplementationOnce(() => new Promise<void>((resolve) => {
    finishHandoff = resolve;
    startHandoff();
  }));
  const firebase = load().getFirebaseMessaging();
  const issued = firebase?.getToken(readExpoToken);

  await handoffStarted;
  const fcmCallsDuringHandoff = native.getToken.mock.calls.length;
  finishHandoff();
  await expect(issued).resolves.toBe("fcm-ios-token");

  expect(fcmCallsDuringHandoff).toBe(0);
  expect(native.getAPNSToken).toHaveBeenCalledWith(messagingInstance);
  expect(readExpoToken).toHaveBeenCalledTimes(1);
  expect(native.setAPNSToken).toHaveBeenCalledWith(messagingInstance, apnsToken);
  expect(native.getToken).toHaveBeenCalledWith(messagingInstance);
});

it("reuses the token when Firebase already has it", async () => {
  getApps.mockReturnValue([{ name: "[DEFAULT]" }]);
  native.getAPNSToken.mockResolvedValue(apnsToken);

  await expect(load().getFirebaseMessaging()?.getToken(readExpoToken)).resolves.toBe("fcm-ios-token");

  expect(readExpoToken).not.toHaveBeenCalled();
  expect(native.setAPNSToken).not.toHaveBeenCalled();
});

it("passes Apple's own registration refusal through unchanged", async () => {
  getApps.mockReturnValue([{ name: "[DEFAULT]" }]);
  native.getAPNSToken.mockRejectedValueOnce(new Error("unregistered"));
  const refusal = new Error("no valid aps-environment entitlement");
  readExpoToken.mockRejectedValueOnce(refusal);

  await expect(load().getFirebaseMessaging()?.getToken(readExpoToken)).rejects.toBe(refusal);

  expect(native.setAPNSToken).not.toHaveBeenCalled();
  expect(native.getToken).not.toHaveBeenCalled();
});

it("does not ask for an FCM token when Expo has no APNs token", async () => {
  getApps.mockReturnValue([{ name: "[DEFAULT]" }]);
  readExpoToken.mockResolvedValueOnce(null);

  await expect(load().getFirebaseMessaging()?.getToken(readExpoToken)).resolves.toBeNull();

  expect(native.getToken).not.toHaveBeenCalled();
});

it("passes token refreshes through", () => {
  getApps.mockReturnValue([{ name: "[DEFAULT]" }]);
  const listener = jest.fn();
  load().getFirebaseMessaging()?.onTokenRefresh(listener);
  expect(native.onTokenRefresh).toHaveBeenCalledWith(messagingInstance, listener);
});
