/**
 * The show/hide switch on a product (My shop sheet and the template editor).
 *
 * A switch's label is what switching it **on** means (`SwitchRow`), so it is
 * one fixed question. A label that flipped between "Live" and "Hidden" read
 * as "Hidden · Off" on a hidden product — off meaning not hidden — beside a
 * banner saying clients cannot see it (production QA, 6 Dec 2026).
 */
export const SHOW_LABEL = "Show to clients";

/** Where it stands now, under the switch. */
export function showHint(live: boolean): string {
  return live ? "Live. Hiding is instant. Your prices are kept." : "Hidden. Clients cannot see it.";
}
