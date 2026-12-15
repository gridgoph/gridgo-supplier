import { accountHold } from "@/lib/accountHold";
import * as api from "@/lib/api";
import { apiErrorCode, humanizeApiError, isNonSupplierIdentity, isUnmappedIdentity } from "@/lib/apiErrors";
import { awaitClerkSessionToken, clerkTokenProvider, type ClerkAccess, type ClerkGetToken } from "@/lib/clerk";
import { debugAuth } from "@/lib/debugAuth";
import { APP_ROLE, useSession } from "@/store/session";
import { isJoiningTeam, useTeamJoin } from "@/store/teamJoin";
import { useSignupDraft } from "@/store/signupDraft";

export type AfterClerkAuth =
  | { kind: "home" }
  | { kind: "apply" }
  | { kind: "access" }
  /** Joining a shop's team: claim an invite next. */
  | { kind: "join" }
  /** On a team, waiting for the Owner's approval. */
  | { kind: "team_waiting" }
  /** The Owner removed this person; the session was ended and Sign in says why. */
  | { kind: "team_removed" }
  | { kind: "blocked"; message: string };

export type SupplierDoor = "supplier" | "apply" | "wrong_app" | "unknown";

/**
 * A mapped identity that is not a shop. Never name the other GRIDGO app —
 * mailing a code, or saying "no supplier account", would confirm the email.
 */
export const emailUnavailableMessage =
  "This email is not available. Try a different email.";

/** Same sentence Sign in shows when health fails. */
export const gridgoUnreachableMessage =
  "Can’t reach GRIDGO right now. Check this phone’s connection, then try again.";

/**
 * A leftover Clerk session is not the typed email.
 *
 * Refuse only when that leftover is a known non-shop *and* it is the same
 * person who just typed. A client leftover must not block a shop who is
 * signing in on the same phone.
 */
export function leftoverActionForTypedEmail(input: {
  leftoverEmail?: string | null;
  typedEmail: string;
  leftoverDoor: SupplierDoor;
  leftoverAccess: ClerkAccess;
}): "refuse" | "clear" {
  const leftover = (input.leftoverEmail ?? "").trim().toLowerCase();
  const typed = input.typedEmail.trim().toLowerCase();
  const samePerson = leftover.length > 0 && leftover === typed;
  if (
    samePerson &&
    (input.leftoverDoor === "wrong_app" ||
      (input.leftoverDoor === "unknown" && input.leftoverAccess.kind === "mismatch"))
  ) {
    return "refuse";
  }
  return "clear";
}

/**
 * Whether a live Clerk JWT is a shop, some other GRIDGO app, or unmapped.
 *
 * Check the server projection before mailing a second-factor code.
 * A client can use the same identity to apply without getting shop access.
 */
export async function supplierDoorForClerkSession(
  getToken: ClerkGetToken,
): Promise<SupplierDoor> {
  api.setTokenProvider(clerkTokenProvider(getToken));
  const token = await awaitClerkSessionToken(getToken);
  if (!token) return "unknown";
  try {
    const user = await api.me({ ignoreUnauthorized: true });
    if (canApplyAsClient(user)) return "apply";
    return user.role === APP_ROLE ? "supplier" : "wrong_app";
  } catch (error) {
    if (isUnmappedIdentity(error)) return "apply";
    if (isNonSupplierIdentity(error)) return "wrong_app";
    return "unknown";
  }
}

/** A held client account must stay out of both application and team signup. */
export function canApplyAsClient(user: api.User): boolean {
  return user.role === "client" && !accountHold(user);
}

/** An authenticated applicant has no shop permissions until GRIDGO returns a supplier. */
function enterWithoutShop(email?: string | null): AfterClerkAuth {
  const session = useSession.getState();
  const current = session.identity;
  session.setClerkIdentity({
    kind: "unassigned",
    email: email ?? ("email" in current ? current.email : undefined),
  });
  return isJoiningTeam() ? { kind: "join" } : { kind: "apply" };
}

/** Join the Clerk session to the membership returned by GRIDGO, never to a metadata role. */
export async function enterAfterClerkSession(
  getToken: ClerkGetToken,
): Promise<AfterClerkAuth> {
  api.setTokenProvider(clerkTokenProvider(getToken));
  const token = await awaitClerkSessionToken(getToken);
  debugAuth("after-clerk-session", { hasToken: Boolean(token) });
  if (!token) {
    return {
      kind: "blocked",
      message: "GRIDGO could not confirm your sign-in. Wait a moment and try again.",
    };
  }

  try {
    const user = await api.me({ ignoreUnauthorized: true });
    debugAuth("after-clerk-me", { status: 200, role: user.role });
    if (canApplyAsClient(user)) return enterWithoutShop(user.email);
    if (user.role !== APP_ROLE) {
      // Other memberships may still claim a team invite.
      if (isJoiningTeam() && !accountHold(user)) return { kind: "join" };
      return { kind: "blocked", message: emailUnavailableMessage };
    }
    if (useSession.getState().adoptClerkUser(user)) {
      return isJoiningTeam() && useTeamJoin.getState().token ? { kind: "join" } : { kind: "home" };
    }
    if (useSession.getState().identity.kind === "team_pending") return { kind: "team_waiting" };
    return { kind: "access" };
  } catch (error) {
    if (apiErrorCode(error) === "shop_access_removed") {
      useSession.getState().teamAccessRemoved();
      return isJoiningTeam() ? { kind: "join" } : { kind: "team_removed" };
    }
    if (isUnmappedIdentity(error)) return enterWithoutShop();
    if (isNonSupplierIdentity(error)) {
      return isJoiningTeam() ? { kind: "join" } : { kind: "blocked", message: emailUnavailableMessage };
    }
    debugAuth("after-clerk-me", {
      status: error instanceof api.ApiError ? error.status : "network",
      next: "blocked",
    });
    return {
      kind: "blocked",
      message: humanizeApiError(error, gridgoUnreachableMessage),
    };
  }
}

/**
 * Carry what the login already knows onto the apply form. The name (from
 * Google, Apple or Facebook) only fills an empty field: it is a default the
 * shop can change, never something it has to undo.
 */
export function prepareApplyDraft(email?: string | null, name?: string | null) {
  const trimmed = email?.trim();
  if (trimmed) useSignupDraft.getState().patch({ email: trimmed });
  const person = name?.trim();
  if (person && !useSignupDraft.getState().draft.contactName.trim()) {
    useSignupDraft.getState().patch({ contactName: person });
  }
}

export function hrefAfterClerkAuth(
  result: Exclude<AfterClerkAuth, { kind: "blocked" }>,
):
  | "/(tabs)/home"
  | "/(tabs)/jobs"
  | "/access"
  | "/(auth)/login"
  | "/join-team"
  | "/team-waiting"
  | "/(auth)/signup/start" {
  if (result.kind === "home") {
    return "/(tabs)/home";
  }
  if (result.kind === "join") return "/join-team";
  if (result.kind === "team_waiting") return "/team-waiting";
  if (result.kind === "team_removed") return "/(auth)/login";
  // Apply's door decides between guided sign-up and the older steps, and
  // resumes either where the shop left off (`hooks/useApplyEntry.ts`).
  if (result.kind === "apply") return "/(auth)/signup/start";
  return "/access";
}
