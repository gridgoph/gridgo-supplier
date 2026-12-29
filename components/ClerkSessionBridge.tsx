import { useAuth, useClerk, useUser } from "@clerk/expo";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

import { canApplyAsClient } from "@/lib/afterClerkAuth";
import * as api from "@/lib/api";
import { apiErrorCode, isUnmappedIdentity, supplierProjectionErrorMessage } from "@/lib/apiErrors";
import { awaitClerkSessionToken, clerkAccessFor, clerkTokenProvider } from "@/lib/clerk";
import {
  ACCESS_WITHDRAWN_MESSAGE,
  restoreTeamRemovedNotice,
  setClerkSignOutHandler,
  signedOutWithNotice,
  useSession,
} from "@/store/session";
import { useShopWorker } from "@/store/shopWorker";

type Props = { children: ReactNode };

/**
 * Joins Clerk identity to GRIDGO's supplier projection.
 *
 * Clerk decides who the person is. GRIDGO validates this app’s membership
 * and remains the authority for the supplier projection and protected operations.
 */
export function ClerkSessionBridge({ children }: Props) {
  const { isLoaded, isSignedIn, getToken, sessionId } = useAuth();
  const { user } = useUser();
  const { signOut } = useClerk();
  const sessionEnded = useSession((state) => signedOutWithNotice(state.identity));
  const teamRemoved = useSession(
    (state) => state.identity.kind === "signed_out" && state.identity.reason === "team_removed",
  );
  // The Clerk session the removal ended (null when the notice came back after a
  // restart). While Clerk is still letting go of that one, the notice stays; a
  // different session is somebody signing in again, and the notice gives way.
  const removedFrom = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!teamRemoved) {
      removedFrom.current = undefined;
      return;
    }
    if (removedFrom.current === undefined) removedFrom.current = sessionId ?? null;
    else if (isSignedIn && sessionId && sessionId !== removedFrom.current) {
      useSession.getState().clearSignInRefusal();
    }
  }, [teamRemoved, isSignedIn, sessionId]);
  const projectedSession = useRef(sessionId);
  const getTokenRef = useRef(getToken);
  useLayoutEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  useEffect(() => {
    setClerkSignOutHandler(() => signOut());
    return () => setClerkSignOutHandler(null);
  }, [signOut]);

  // Clerk recreates `getToken` often. Keep one provider so an in-flight listing
  // save is not asked for a token from a function that is about to be replaced.
  useLayoutEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn || sessionEnded) {
      projectedSession.current = null;
      api.setTokenProvider(null);
      return;
    }
    // Clerk can replace the active session without an intervening signed-out
    // render. Drop the previous shop and invalidate its reads before painting.
    if (projectedSession.current && projectedSession.current !== sessionId) {
      useShopWorker.getState().reset();
      useSession.getState().setClerkIdentity({ kind: "loading" });
    }
    projectedSession.current = sessionId;
    api.setTokenProvider(clerkTokenProvider((tokenOptions) => getTokenRef.current(tokenOptions)));
  }, [isLoaded, isSignedIn, sessionId, sessionEnded]);

  useEffect(() => {
    let cancelled = false;
    const session = useSession.getState();

    if (!isLoaded) {
      // Leave signed_out in place so welcome stays mounted. Flipping this to
      // loading used to unmount the door and leave the dark canvas empty.
      return () => {
        cancelled = true;
      };
    }

    if (!isSignedIn) {
      session.clearClerkIdentity();
      restoreTeamRemovedNotice();
      return () => {
        cancelled = true;
      };
    }

    // Clerk may still report the rejected session until signOut settles.
    // A user-resource refresh must not turn the sign-in message into Access.
    if (sessionEnded) return;

    // Clerk can report signed-in before `useUser()` has a person. Treating a
    // missing user as sign-out wiped a shop that Sign in had just adopted and
    // remounted the stack on welcome. Membership is `/auth/me`, not metadata,
    // so probe even while the Clerk user object is still arriving.
    const email = user?.primaryEmailAddress?.emailAddress ?? null;
    const access = clerkAccessFor(user?.publicMetadata);
    // Primary-role metadata cannot reject a supplier membership. Ask the API
    // with this app's role header before deciding whether the account belongs here.

    const alreadyAdopted =
      session.identity.kind === "supplier" && session.user != null;
    if (alreadyAdopted) {
      return () => {
        cancelled = true;
      };
    }
    session.setClerkIdentity({ kind: "loading" });
    void (async () => {
      try {
        const joining = useSession.getState().sessionWait === "in";
        const token = await awaitClerkSessionToken(
          (options) => getTokenRef.current(options),
          joining ? 10 : 5,
          joining ? 400 : 120,
        );
        if (!token) {
          if (cancelled) return;
          const current = useSession.getState();
          if (current.identity.kind === "supplier" && current.user) return;
          // A finishing Clerk step has no JWT yet. That is not "new shop".
          if (access.kind === "supplier") {
            current.endClerkSession();
            return;
          }
          useSession.getState().setClerkIdentity({ kind: "loading" });
          return;
        }
        const supplier = await api.me({
          ignoreUnauthorized: access.kind !== "supplier",
        });
        if (cancelled) return;
        // A client may apply or claim an invite. Keep the auth stack mounted
        // while Sign in finishes, including when this read wins the race.
        if (canApplyAsClient(supplier)) {
          useSession.getState().setClerkIdentity({ kind: "unassigned", email: supplier.email });
          return;
        }
        useSession.getState().adoptClerkUser(supplier);
      } catch (error) {
        if (cancelled) return;
        const current = useSession.getState();
        if (signedOutWithNotice(current.identity)) return;
        if (current.identity.kind === "supplier" && current.user) return;
        if (isUnmappedIdentity(error)) {
          current.setClerkIdentity({ kind: "unassigned", email });
          return;
        }
        if (error instanceof api.ApiError && error.status === 401) {
          current.endClerkSession();
          return;
        }
        if (apiErrorCode(error) === "shop_access_removed") {
          current.teamAccessRemoved();
          return;
        }
        // A shared shop phone: the worker handler has already opened the picker.
        if (api.workerLostCode(error)) return;
        if (error instanceof api.ApiError && error.status === 403) {
          current.setClerkIdentity({
            kind: "error",
            reason: "access_withdrawn",
            email,
            message: ACCESS_WITHDRAWN_MESSAGE,
          });
          return;
        }
        current.setClerkIdentity({
          kind: "error",
          email,
          message: supplierProjectionErrorMessage(error),
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, sessionId, user, sessionEnded]);

  return children;
}
