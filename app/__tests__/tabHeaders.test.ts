import fs from "node:fs";
import path from "node:path";

import { SECTION_TABS, TAB_SECTION, TABS } from "@/constants/tabs";

const ROOT = path.resolve(__dirname, "../..");

function source(file: string): string {
  return fs.readFileSync(path.join(ROOT, file), "utf8");
}

const TAB_SCREENS = [
  "app/(tabs)/home.tsx",
  "app/(tabs)/messages.tsx",
  "app/(tabs)/money.tsx",
  "app/(tabs)/team.tsx",
  "app/(tabs)/jobs.tsx",
  "app/(tabs)/schedule.tsx",
];

/**
 * The masthead element itself, from its opening tag to the line that closes it.
 *
 * Scoped deliberately: `SectionHeader` on the alerts screen has a `right` slot
 * of its own for "Mark all read", and that is an in-page control rather than
 * anything in the corner of a header.
 */
function masthead(file: string): string {
  const lines = source(file).split("\n");
  const opens = lines.findIndex((line) => line.includes("<ScreenHeader"));
  if (opens < 0) return "";
  if (lines[opens].includes("/>")) return lines[opens];

  const closes = lines.findIndex((line, at) => at > opens && line.trim() === "/>");
  return lines.slice(opens, closes + 1).join("\n");
}

/**
 * Where alerts live, and where the shop's catalogue lives.
 *
 * Two corrections are pinned here, because both were got wrong on the way to
 * this layout. A pill counting today's jobs sat in Home's corner and read as an
 * inbox; replacing it with a picture of the board fixed the wrong half, moving
 * the shortcut into the corner and leaving the inbox in the bar. The captain
 * wants the opposite, and it is the ordinary shape: an inbox is a bell you
 * glance at while you work, and the bar is for places you stand.
 */
describe("the four places and the one inbox", () => {
  /** gridgo-supplier#269: the same four on phone and web, in plain words. */
  /** Report 628471C9: the Owner's bar is Jobs · Messages · Money · Leaderboards · Team. */
  it("gives the bar to Jobs, Messages, Money, Leaderboards and Team", () => {
    expect(TABS.map((tab) => [tab.name, tab.label])).toEqual([
      ["home", "Jobs"],
      ["messages", "Messages"],
      ["money", "Money"],
      // The Owner's (report 862A3564); guarded out for Staff.
      ["leaderboards", "Leaderboards"],
      ["team", "Team"],
    ]);
  });

  /** Moved, not deleted: remaining section pages stay tab routes inside a place; My shop and Products are pushed root stack screens. */
  it("keeps All jobs, Schedule and Your score as pages inside a place, and pushes My shop and Products on the root stack", () => {
    expect([...SECTION_TABS]).toEqual(["jobs", "schedule", "score"]);
    expect(TAB_SECTION.jobs).toBe("home");
    expect(TAB_SECTION.schedule).toBe("home");
    expect(TAB_SECTION.score).toBe("leaderboards");
    // "Your score" draws the report's arrow beside its title (862A3564, 6.1).
    expect(source("app/(tabs)/score.tsx")).toContain('accessibilityLabel="Back to Leaderboard"');
    for (const page of SECTION_TABS.filter((name) => name !== "score")) {
      expect(masthead(`app/(tabs)/${page}.tsx`)).toMatch(/back=\{\{/);
    }

    // My shop and Products live on the root stack with standard stack headers, not fake ScreenHeader back links (issue #365).
    expect(fs.existsSync(path.join(ROOT, "app/(tabs)/account.tsx"))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, "app/(tabs)/catalogues.tsx"))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, "app/account.tsx"))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, "app/catalogues.tsx"))).toBe(true);
    const root = source("app/_layout.tsx");
    expect(root).toMatch(/name="account"[\s\S]*?title: "My shop"[\s\S]*?headerRight: renderHeaderActions/);
    expect(root).toMatch(/name="catalogues"[\s\S]*?title: "Products"[\s\S]*?headerRight: renderHeaderActions/);
    expect(source("app/account.tsx")).not.toContain("<ScreenHeader");
    expect(source("app/catalogues.tsx")).not.toContain("<ScreenHeader");
  });

  /** The page is the board, now called Products. */
  it("mounts the shop's own board on the Products page", () => {
    const board = source("app/catalogues.tsx");

    expect(board).toContain("useBoard");
    expect(board).toContain("<ListingCard");
    expect(fs.existsSync(path.join(ROOT, "app/shop/index.tsx"))).toBe(false);
  });

  it("keeps alerts off the bar and on the root stack", () => {
    expect(fs.existsSync(path.join(ROOT, "app/(tabs)/notifications.tsx"))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, "app/alerts.tsx"))).toBe(true);
    expect(source("app/_layout.tsx")).toContain('name="alerts"');
  });

  /**
   * Alerts are one tap from wherever the shop is standing, which is the whole
   * argument for taking them out of the bar.
   */
  /**
   * The title already names the place. A second line under Jobs, Schedule or
   * Catalogues was a restatement the captain asked off the masthead.
   */
  it("does not restate Jobs or Schedule under the title", () => {
    for (const file of [
      "app/(tabs)/jobs.tsx",
      "app/(tabs)/schedule.tsx",
    ]) {
      expect({ file, subtitle: masthead(file).includes("subtitle=") }).toEqual({
        file,
        subtitle: false,
      });
    }
  });

  it("puts the bell in every tab's masthead and in the pushed shop header actions", () => {
    for (const file of TAB_SCREENS) {
      expect({ file, bell: masthead(file).includes("<AlertsBell") }).toEqual({
        file,
        bell: true,
      });
    }
    expect(source("components/HeaderActions.tsx")).toContain("<AlertsBell");
    expect(source("components/HeaderActions.tsx")).toContain("<ChatButton");
  });

  /** Not on the screen it opens — the shop is already standing in it. */
  it("draws no bell on the alerts screen itself", () => {
    expect(source("app/alerts.tsx")).not.toContain("AlertsBell");
  });

  /**
   * The alerts' unread mark belongs to the bell, and to nothing else. The bar's
   * one number is the shared inbox's unread client messages on Messages
   * (report 2F969819, screen S4), never an alert count.
   */
  it("counts unread alerts on the bell alone", () => {
    expect(source("components/AlertsBell.tsx")).toContain("unreadCount");
    expect(source("components/GridgoTabBar.tsx")).not.toContain("useAlertsStore");
    expect(source("components/GridgoTabBar.tsx")).toContain("useShopInboxStore");
    // Messages marks its own unread conversations; that is its job, not an alert count.
    for (const file of TAB_SCREENS.filter((file) => !file.endsWith("messages.tsx"))) {
      expect({ file, counts: source(file).includes("unreadCount") }).toEqual({
        file,
        counts: false,
      });
    }
  });

  /** One closed outline per place, and never a bell. */
  it("draws one glyph per place and no bell in the bar", () => {
    const bar = source("components/GridgoTabBar.tsx");

    expect(bar).toContain("home: FileText");
    expect(bar).toContain("team: Users");
    expect(bar).toContain("money: Wallet");
    expect(bar).not.toContain("Bell");
  });

  /**
   * A pill counting today's jobs is what started all of this. Due and late are
   * said on Home's own obligations and again on Schedule.
   */
  it("leaves counting jobs to the screens built for it", () => {
    const home = source("app/(tabs)/home.tsx");

    expect(home).not.toContain("buildSchedule");
    expect(home).not.toContain("Nothing due today");
  });

  /** Anything that used to open the Alerts tab has to open the screen. */
  it("sends every route that opened the Alerts tab to the alerts screen", () => {
    for (const file of ["lib/push.ts", "components/ToastHost.tsx"]) {
      expect({ file, stale: source(file).includes("(tabs)/notifications") }).toEqual({
        file,
        stale: false,
      });
      expect({ file, opens: source(file).includes('"/alerts"') }).toEqual({ file, opens: true });
    }
  });
});
