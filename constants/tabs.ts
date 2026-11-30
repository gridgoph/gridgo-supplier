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
 * Team is the shop's people; My shop (products, hours, account) is a page
 * inside it, opened from the Team tab.
 *
 * Alerts are not one of them. An inbox is something a shop glances at while it
 * works, so it lives on a bell in every masthead.
 *
 * All jobs, Schedule, Products, My shop and Your score are still tab routes, so
 * every address that opens them still works, but they are not drawn in the
 * bar: each belongs to one place (`TAB_SECTION`), and the bar lights that place
 * while one of them is open.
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
  | "account"
  | "jobs"
  | "schedule"
  | "catalogues"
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
export const SECTION_TABS: readonly TabName[] = ["account", "jobs", "schedule", "catalogues", "score"];

/** Which place in the bar a page belongs to. */
export const TAB_SECTION: Record<TabName, BarTabName> = {
  home: "home",
  messages: "messages",
  money: "money",
  leaderboards: "leaderboards",
  team: "team",
  account: "team",
  jobs: "home",
  schedule: "home",
  catalogues: "team",
  score: "leaderboards",
};

/**
 * What a shop's Staff member reaches: the work, its conversations, the team
 * and their own account. Money (earnings), Schedule (the shop's hours) and
 * Catalogues (prices and products) are not theirs — GRIDGO refuses their
 * routes to Staff.
 */
export const STAFF_TABS: readonly TabName[] = ["home", "messages", "team", "account", "jobs"];

/**
 * A Manager's tabs: Staff's, plus Schedule and Catalogues — the shop's hours
 * and products are theirs to change. Money stays the Owner's
 * (gridgo-api `docs/SHOP_TEAM_API.md`, report 628471C9).
 */
export const MANAGER_TABS: readonly TabName[] = [...STAFF_TABS, "schedule", "catalogues"];
