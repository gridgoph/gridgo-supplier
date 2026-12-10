import { askConfirm } from "@/store/sheets";

/**
 * Ask before ending the shop session on this phone.
 *
 * Shared by the Team tab and My shop so both doors ask the same clear
 * question and never sign a counter phone out on one stray tap.
 */
export function confirmSignOut(staff: boolean): Promise<boolean> {
  return askConfirm({
    question: "Sign out of GRIDGO on this phone?",
    consequence: staff
      ? "New order alerts stop reaching this phone until you sign in again."
      : "Your jobs and earnings stay with GRIDGO. You will need your email and password to get back in, and no job alerts will reach this phone until you do.",
    confirmLabel: "Sign out",
    cancelLabel: "Stay signed in",
    destructive: true,
  });
}
