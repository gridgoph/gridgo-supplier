import { router, type Href } from "expo-router";

import * as api from "@/lib/api";
import { apiErrorCode, humanizeApiError, offlineMessage } from "@/lib/apiErrors";
import { STALE_CODE_ERRORS, type ShopSummary } from "@/lib/shopTeam";
import { useSession } from "@/store/session";
import { useTeamJoin } from "@/store/teamJoin";

/** Said when a scanned code changed before it was used. */
export const STALE_CODE_MESSAGE = "This code changed. Scan the new one on the owner's phone.";

/** A refusal in the joining person's words. A changed code says what to do next. */
export function joinProblem(error: unknown): string {
  const code = apiErrorCode(error);
  if (code && STALE_CODE_ERRORS.includes(code)) return STALE_CODE_MESSAGE;
  return humanizeApiError(error, offlineMessage("join this team"));
}

/** Whether a refusal means the person should scan a fresh code. */
export function isStaleCode(error: unknown): boolean {
  const code = apiErrorCode(error);
  return code != null && STALE_CODE_ERRORS.includes(code);
}

/** In: the team's jobs once active; an older invite waits for the owner. */
export async function enterJoinedShop(shop: ShopSummary | null, afterSelection?: () => Promise<void>): Promise<void> {
  if (shop?.status === "active") {
    await useSession.getState().switchShop(shop.id);
  } else {
    await useSession.getState().recheckTeam();
  }
  if (useSession.getState().identity.kind === "team_pending") router.replace("/team-waiting");
  else router.replace("/");
  // After leaving: the profile step reads the held code while it is on screen.
  useTeamJoin.getState().clear();
  // The optional photo must never redirect someone already working in the shop.
  if (shop?.status === "active") void afterSelection?.();
}

/** What reading a code found: a role QR (profile step opened), an older invite to confirm, or a refusal. */
export type TeamCodeResult = { kind: "role" } | { kind: "legacy" } | { kind: "refused"; problem: string };

/**
 * A code read off the owner's phone or a join link (report 628471C9).
 *
 * Nothing here joins anyone: a role QR is previewed without being used and the
 * profile step opens, where "Join the team" claims it. An older invite has no
 * role to show, so it is held for the person to confirm with Join on step 1 —
 * a link opened from a chat never joins a shop by itself.
 */
export async function openTeamCode(token: string): Promise<TeamCodeResult> {
  try {
    const preview = await api.previewShopInvite(token);
    const join = useTeamJoin.getState();
    join.holdToken(token);
    if (preview) {
      join.holdPreview(preview);
      router.replace("/join-profile" as Href);
      return { kind: "role" };
    }
    return { kind: "legacy" };
  } catch (error) {
    useTeamJoin.getState().dropToken();
    return { kind: "refused", problem: joinProblem(error) };
  }
}
