/**
 * Date/time display helpers. Times are shown in the device locale; deadlines
 * from the API already carry +08:00 (Asia/Manila) for the pilot.
 */

export function formatDeadlineLabel(iso: string | null | undefined): string {
  if (!iso) return "No deadline";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "No deadline";
  return d.toLocaleDateString("en-PH", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatDeadlineTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-PH", {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** The shop's local clock, in the same locale every other time on this app uses. */
export function formatClockTime(date: Date, opts?: { seconds?: boolean }): string {
  return date.toLocaleTimeString("en-PH", {
    hour: "numeric",
    minute: "2-digit",
    ...(opts?.seconds === false ? {} : { second: "2-digit" }),
  });
}

/** The shops' zone. Manila keeps no daylight saving, so its day is UTC+8 all year. */
const SHOP_TIME_ZONE = "Asia/Manila";
const SHOP_OFFSET_MS = 8 * 3_600_000;

/** The Manila calendar day an instant falls on, whatever zone the phone is set to. */
export function shopDayKey(at: Date): string {
  return new Date(at.getTime() + SHOP_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * A promised time with its day when that is not today: "9:38 PM",
 * "9:38 PM tomorrow", or the full date further out. A bare clock time read
 * the evening before meant the next morning (e2e dev run, 6 Dec).
 *
 * Said in Manila time, with Manila's today and tomorrow, whatever zone the
 * phone is set to: a phone left on another zone turned 12:10 AM tomorrow into
 * "4:10 PM" (proved under other zones by `lib/zoneChecks`).
 */
export function formatDueTime(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const time = at.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", timeZone: SHOP_TIME_ZONE });
  const day = shopDayKey(at);
  if (day === shopDayKey(now)) return time;
  if (day === shopDayKey(new Date(now.getTime() + 86_400_000))) return `${time} tomorrow`;
  return formatDueFull(iso);
}

/**
 * A promised time with its date, in Manila time: "Mon, Dec 7, 12:10 AM". The
 * job docket's "Ready by" uses it so it names the same time as the tracker's
 * estimate beside it, whatever zone the phone is set to.
 */
export function formatDueFull(iso: string | null | undefined): string {
  if (!iso) return "Not set";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "Not set";
  return at.toLocaleString("en-PH", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: SHOP_TIME_ZONE,
  });
}

export function formatDeadlineFull(iso: string | null | undefined): string {
  if (!iso) return "Not set";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Not set";
  return d.toLocaleString("en-PH", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatRelativeDay(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "No date";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "No date";

  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const target = new Date(d);
  target.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - start.getTime()) / 86_400_000);

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Tomorrow";
  if (diffDays === -1) return "Yesterday";
  if (diffDays < 0) return `${Math.abs(diffDays)} days overdue`;
  return formatDeadlineLabel(iso);
}

/**
 * A notification's own stamp: the date and the time of day, both.
 *
 * An alert is a thing that happened at a moment, and a shop reading a list of
 * them wants to know which day as well as which hour — "3:45 PM" alone is
 * ambiguous the morning after.
 */
export function formatNotificationAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const time = d.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
  return `${date} · ${time}`;
}

export function formatTimelineAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * The date a shop is held to: its own `readyBy`, and nothing else.
 *
 * `deadline` is the client's, and GRIDGO fills `promisedDate` from it when
 * `readyBy` is missing, so neither may stand in for it. A job without
 * `readyBy` is undated on every shop screen, never dated by the client.
 */
export function shopDueAt(job: { readyBy?: string | null }): string | null {
  return job.readyBy || null;
}
