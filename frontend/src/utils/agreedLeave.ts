/**
 * A leave the user has just said yes to.
 *
 * A command that leaves the studio for another page asks about unsaved lyric edits itself,
 * in its own words. The editor's `beforeunload` guard would then have the browser ask
 * "Leave site?" as well. The command says the leave is agreed, and the guard stands down
 * for the moment the browser takes to go; a leave that does not happen leaves it on.
 */

/** How long an agreed leave holds, in milliseconds: long enough for the browser to go. */
export const AGREED_LEAVE_MS = 2000;

let agreedAt = -Infinity;

/** The user has agreed to leave this page now, unsaved edits and all. */
export function agreeToLeave(): void {
  agreedAt = Date.now();
}

/** Whether the page is being left with the user's word (asked for a moment ago). */
export function leaveIsAgreed(): boolean {
  const since = Date.now() - agreedAt;
  return since >= 0 && since < AGREED_LEAVE_MS;
}
