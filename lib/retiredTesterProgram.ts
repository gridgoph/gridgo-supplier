import AsyncStorage from "@react-native-async-storage/async-storage";

import { getNotificationsNative } from "@/lib/expoNotifications";

export const RETIRED_TESTER_REMINDER_TYPE = "tester_reminder";
const REMINDER_PREFIX = "gridgo-tester-";
const STORAGE_KEY = "gridgo.supplier.testerProgram.v1";

async function cancelRetiredReminders(): Promise<void> {
  const notifications = getNotificationsNative();
  if (!notifications) return;

  const scheduled = await notifications.getAllScheduledNotificationsAsync();
  await Promise.allSettled(
    scheduled
      .filter(({ identifier }) => identifier.startsWith(REMINDER_PREFIX))
      .map(({ identifier }) => notifications.cancelScheduledNotificationAsync(identifier)),
  );
}

export async function clearRetiredTesterProgram(): Promise<void> {
  // Run on every launch so someone upgrading from an older build still gets
  // cleanup, and a failed native call can be retried on their next launch.
  await Promise.allSettled([
    cancelRetiredReminders(),
    AsyncStorage.removeItem(STORAGE_KEY),
  ]);
}
