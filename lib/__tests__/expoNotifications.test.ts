import * as Notifications from "expo-notifications";

import { getPushTokenManagerNative, launchedFromNotification } from "@/lib/expoNotifications";

type WithLast = { getLastNotificationResponse?: () => unknown };
const mocked = Notifications as unknown as WithLast;

describe("launchedFromNotification", () => {
  const original = mocked.getLastNotificationResponse;
  afterEach(() => {
    mocked.getLastNotificationResponse = original;
  });

  it("is true when a tapped notification opened the app", () => {
    mocked.getLastNotificationResponse = () => ({ actionIdentifier: "default" });
    expect(launchedFromNotification()).toBe(true);
  });

  it("is false on an ordinary launch", () => {
    mocked.getLastNotificationResponse = () => null;
    expect(launchedFromNotification()).toBe(false);
  });

  it("is false when the native read is missing or refuses", () => {
    mocked.getLastNotificationResponse = undefined;
    expect(launchedFromNotification()).toBe(false);
    mocked.getLastNotificationResponse = () => {
      throw new Error("ExpoNotifications unavailable");
    };
    expect(launchedFromNotification()).toBe(false);
  });
});

describe("getPushTokenManagerNative", () => {
  it("never throws where the native module is absent", () => {
    expect(() => getPushTokenManagerNative()).not.toThrow();
  });
});
