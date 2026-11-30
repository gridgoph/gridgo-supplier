import { create } from "zustand";

import type { InvitePreview } from "@/lib/shopTeam";

/**
 * A person on their way into a shop's team.
 *
 * Held across sign-in and account creation, so a link opened or a QR scanned
 * before signing in is still there to claim after. Never persisted: an invite
 * token is a single-use secret, and a phone that restarts asks for it again.
 */
type TeamJoinState = {
  /** The person chose to join a team rather than open a shop. */
  joining: boolean;
  /** An invite token read from a link or QR, not yet claimed. */
  token: string | null;
  /** The name a new person typed when making their login; GRIDGO names them with it. */
  name: string | null;
  /** What the scanned role QR grants (report 628471C9); null for a legacy invite. */
  preview: InvitePreview | null;
  holdPreview: (preview: InvitePreview | null) => void;
  holdName: (name: string) => void;
  startJoining: () => void;
  holdToken: (token: string) => void;
  /** The token was claimed or refused; the intent stays until the person is in. */
  dropToken: () => void;
  clear: () => void;
};

export const useTeamJoin = create<TeamJoinState>((set) => ({
  joining: false,
  token: null,
  name: null,
  preview: null,
  holdPreview: (preview) => set({ preview }),
  holdName: (name) => set({ name: name.trim() || null }),
  startJoining: () => set({ joining: true }),
  holdToken: (token) => set({ joining: true, token, preview: null }),
  dropToken: () => set({ token: null, preview: null }),
  clear: () => set({ joining: false, token: null, name: null, preview: null }),
}));

export function isJoiningTeam(): boolean {
  return useTeamJoin.getState().joining;
}
