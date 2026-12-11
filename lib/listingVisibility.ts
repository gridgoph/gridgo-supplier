/**
 * The show/hide switch on a product (My shop sheet and the template editor).
 *
 * A switch's label is what switching it **on** means (`SwitchRow`), so it is
 * one fixed question. A label that flipped between "Live" and "Hidden" read
 * as "Hidden · Off" on a hidden product — off meaning not hidden — beside a
 * banner saying clients cannot see it (production QA, 6 Dec 2026).
 */
export const SHOW_LABEL = "Show to clients";

/** Where the product stands, as its chip says it: `live` only when clients can order it. */
export type ShowStanding = { live: boolean; label: string; note?: string | null };

/**
 * Where it stands now, under the switch.
 *
 * On is not the same as Live: a product just saved from Add products is on
 * but not ready (no sample photo yet) or still being checked, and "Live"
 * under it told the shop clients could order something they could not
 * (production switch-on, 11 Dec 2026). Without a standing the switch alone
 * decides, as before.
 */
export function showHint(on: boolean, standing?: ShowStanding | null): string {
  if (!on) return "Hidden. Clients cannot see it.";
  if (standing && !standing.live) {
    const label = standing.label.charAt(0).toLowerCase() + standing.label.slice(1);
    return [`On, ${label}.`, standing.note].filter(Boolean).join(" ");
  }
  return "Live. Hiding is instant. Your prices are kept.";
}
