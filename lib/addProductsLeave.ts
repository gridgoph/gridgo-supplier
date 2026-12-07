/**
 * Leaving the whole Add products visit (review B3, third confirmation).
 *
 * The visit's screens sit in the `shop` stack (`app/shop/_layout.tsx`), from
 * Category (`add-products/index`) upwards. Leaving takes Category and every
 * step above it off in one targeted pop, so the shop lands on the screen it
 * started from, whichever step it confirmed Leave on. An untargeted back from
 * a screen that is not focused would pop only the top step and strand the
 * shop in a frozen visit.
 *
 * Pure: it reads navigator states and returns the action and which navigator
 * runs it, so the result can be run through the router itself in tests.
 */

const CATEGORY_ROUTE = "add-products/index";

/** The parts of a React Navigation state this reads. */
export type StackStateLike = {
  key: string;
  index: number;
  routes: readonly { key: string; name: string; state?: { key?: string } | undefined }[];
};

export type VisitExit = {
  /** `self`: the `shop` stack the visit is in; `parent`: the stack that holds the `shop` stack. */
  on: "self" | "parent";
  action: { type: "POP"; payload: { count: number }; source: string; target: string };
};

/**
 * The one action that removes the visit: within the `shop` stack when
 * something the shop came from sits under Category there, otherwise the
 * whole `shop` route from its parent (the visit was all it held).
 */
export function visitExit(stack: StackStateLike, parent: StackStateLike | null | undefined): VisitExit | null {
  const category = stack.routes.findIndex((route) => route.name === CATEGORY_ROUTE);
  if (category < 0) return null;
  const top = stack.routes.length - 1;
  if (category > 0) {
    // POP counts down from its source: from the top step, Category and everything above it.
    return {
      on: "self",
      action: { type: "POP", payload: { count: top - category + 1 }, source: stack.routes[top].key, target: stack.key },
    };
  }
  const holder = parent?.routes.find((route) => route.state?.key === stack.key);
  if (!parent || !holder) return null;
  return { on: "parent", action: { type: "POP", payload: { count: 1 }, source: holder.key, target: parent.key } };
}
