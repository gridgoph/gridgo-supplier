/**
 * The supplier tab bar, per shop role (report 628471C9, gridgo-api
 * `docs/SHOP_TEAM_API.md#role-qr-joins-report-628471c9`):
 *
 * - Staff: Jobs · Messages · Team
 * - Manager: Jobs · Messages · Team (Leaderboards when GRIDGO opens the board to Managers)
 * - Owner: Jobs · Messages · Money · Leaderboards · Team
 *
 * Jobs is the floor: today's work with Express on top, and the doors to every
 * job and the week. Messages is every conversation. Money is the Owner's.
 * Team is the shop's people, with the shop icon in its masthead pushing My shop
 * onto the root stack (issue #365).
 *
 * Alerts are not one of them. An inbox is something a shop glances at while it
 * works, so it lives on a bell in every masthead.
 *
 * All jobs, Schedule and Your score remain tab routes inside a place
 * (`TAB_SECTION`), so the bar lights that place while one of them is open.
 * My shop (`account`) and Products (`catalogues`) are pushed root stack screens
 * so they carry the standard stack header and native back gestures.
 *
 * Leaderboards: the report gives it to Managers too, but GRIDGO's board still
 * refuses every session but the Owner's (`docs/SHOP_LEADERBOARDS_API.md`), so
 * it stays guarded to the Owner until the API opens it.
 */

export type TabName =
  | "home"
  | "messages"
  | "money"
  | "leaderboards"
  | "team"
  | "jobs"
  | "schedule"
  | "score";

export type BarTabName = "home" | "messages" | "money" | "leaderboards" | "team";

export type TabDefinition = {
  name: BarTabName;
  label: string;
};

/** The bar, in order. A role sees the ones its guards mount. */
export const TABS: readonly TabDefinition[] = [
  { name: "home", label: "Jobs" },
  { name: "messages", label: "Messages" },
  { name: "money", label: "Money" },
  { name: "leaderboards", label: "Leaderboards" },
  { name: "team", label: "Team" },
];

/** Tab routes that are pages inside one of the places, not places of their own. */
export const SECTION_TABS: readonly TabName[] = ["jobs", "schedule", "score"];

/** Which place in the bar a page belongs to. */
export const TAB_SECTION: Record<TabName, BarTabName> = {
  home: "home",
  messages: "messages",
  money: "money",
  leaderboards: "leaderboards",
  team: "team",
  jobs: "home",
  schedule: "home",
  score: "leaderboards",
};

/**
 * What a shop's Staff member reaches in the tab shell: the work, its
 * conversations and the team. Money (earnings) and Schedule (the shop's hours)
 * are not theirs — GRIDGO refuses their routes to Staff.
 */
export const STAFF_TABS: readonly TabName[] = ["home", "messages", "team", "jobs"];

/**
 * A Manager's tabs: Staff's, plus Schedule — the shop's hours are theirs to
 * change. Money stays the Owner's
 * (gridgo-api `docs/SHOP_TEAM_API.md`, report 628471C9).
 */
export const MANAGER_TABS: readonly TabName[] = [...STAFF_TABS, "schedule"];
