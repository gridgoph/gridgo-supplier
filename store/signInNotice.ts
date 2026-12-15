import { create } from "zustand";

/**
 * One sentence for Sign in to say after a session ended mid-task.
 *
 * A final 401 ends the session from inside `lib/api.ts`, synchronously and
 * before the call throws, and the root `Stack.Protected` guard takes the
 * screen down before that screen can say what was left unfinished. So a task
 * `hold`s its sentence while its call is out and `release`s its own hold once
 * answered (a late answer from an abandoned visit leaves a newer hold alone);
 * the session's unauthorized handler calls `sessionEnded`, and Sign in draws
 * the held sentence under "Your session ended". Any change of signed-in
 * account drops a held sentence (it belongs to the account that held it), and
 * signing in again clears the shown one. Never carries anything secret: it is
 * shown on a signed-out screen.
 */
type Hold = { message: string };

type SignInNoticeState = {
  message: string | null;
  held: Hold | null;
  /** One sign-in after a duplicate signup. Never put the email in a route or persist it. */
  existingEmail: string | null;
  hold: (message: string) => Hold;
  release: (hold: Hold) => void;
  sessionEnded: () => void;
  /** The signed-in account changed: drops the held sentence. */
  forgetHeld: () => void;
  clear: () => void;
};

export const useSignInNotice = create<SignInNoticeState>((set, get) => ({
  message: null,
  held: null,
  existingEmail: null,
  hold: (message) => {
    const held = { message };
    set({ held });
    return held;
  },
  release: (hold) => {
    if (get().held === hold) set({ held: null });
  },
  sessionEnded: () => {
    const { held } = get();
    if (held) set({ message: held.message, held: null });
  },
  forgetHeld: () => set({ held: null }),
  clear: () => set({ message: null, held: null, existingEmail: null }),
}));
