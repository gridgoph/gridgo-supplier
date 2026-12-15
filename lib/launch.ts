import type { User } from "@/lib/api";
import type { LegalGateStatus } from "@/lib/legal";
import { isSignedIn, signedOutWithNotice, type IdentityState } from "@/store/session";

export type LaunchHref =
  | "/access"
  | "/(auth)/welcome"
  | "/(auth)/login"
  | "/(auth)/signup/start"
  | "/legal/review"
  | "/team-waiting"
  | "/who-is-working"
  | "/(tabs)/jobs"
  | "/(tabs)/home";

/**
 * Where a cold start begins.
 *
 * A signed-in shop — pending or approved — always opens on the floor. The
 * accreditation wait is a screen on that floor, not a second app the guard
 * traps them in. Unassigned Clerk (signed in at Clerk, no GRIDGO membership)
 * is not a signed-in shop here, so it goes to welcome and apply rather than
 * the closed-shop screen. Clerk still restoring is the same: send them to
 * the door, never a blank route. A null launch is a black canvas on device.
 *
 * Terms waiting to be agreed come before the floor (`store/legalConsent.ts`):
 * an invited shop's first sign-in, and every shop after a material change.
 * `legal` omitted reads as clear, so a caller that does not track it keeps the
 * old ladder; `app/index.tsx` waits while it is still `unknown`.
 */
export function launchHref(
  identity: IdentityState,
  user: User | null,
  legal: LegalGateStatus = "clear",
  applying = false,
): LaunchHref {
  if (identity.kind === "mismatch" || identity.kind === "error") return "/access";
  if (identity.kind === "team_pending") return "/team-waiting";
  // A shared shop phone opens on the picker, never on the login's own screens.
  if (identity.kind === "device_locked") return "/who-is-working";
  if (signedOutWithNotice(identity)) return "/(auth)/login";
  // Signed in at Clerk, mid-way through guided sign-up on this phone: back to
  // sign-up, which reopens wherever GRIDGO says it stands (gridgo-supplier#265).
  if (identity.kind === "unassigned" && applying) return "/(auth)/signup/start";
  if (!isSignedIn(user)) return "/(auth)/welcome";
  if (legal === "blocked") return "/legal/review";
  // Staff and Owner both open on To do; Staff simply see no money there.
  return "/(tabs)/home";
}

/**
 * Whether the signed-out auth screens must stay mounted.
 *
 * Clerk restoration used to flip identity to `loading` and drop this guard.
 * Index then returned null, welcome was unmounted, and the navigator's dark
 * canvas was the whole interface — a black phone with only Expo's refresh
 * control. Keep the door up until a shop is actually signed in or access is
 * blocked. Client sends restoring visitors to welcome for the same reason.
 */
export function authDoorOpen(identity: IdentityState, user: User | null): boolean {
  if (isSignedIn(user)) return false;
  return (
    identity.kind !== "mismatch" &&
    identity.kind !== "error" &&
    identity.kind !== "team_pending" &&
    identity.kind !== "device_locked"
  );
}

/**
 * The root stack's key. It changes when a session arrives or leaves, which
 * remounts the stack and every screen on it — so a sheet that outlives its
 * stack key was taken down by the navigator, not by the person holding the
 * phone (see `app/app-update.tsx`).
 */
export function rootStackKey(user: User | null): string {
  // A new person picking themselves on the shop's phone is a new floor: every
  // screen the last one had open goes with them.
  if (user?.worker) return `${user.id}:${user.worker.pinStaffId}`;
  if (user?.shopId && user.shopId !== user.id) return `${user.id}:${user.shopId}`;
  return user?.id ?? "signed-out";
}
