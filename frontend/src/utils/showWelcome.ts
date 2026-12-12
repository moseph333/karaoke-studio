/**
 * Whether this browser's host screen has offered its tour (`show/ShowWelcome`). Kept in the
 * browser: the computer that runs a venue's shows is offered it once, not every night.
 */

export const SHOW_WELCOME_KEY = 'karaoke-show-welcomed';

/** Whether the welcome line should still be shown. A browser that keeps nothing shows it,
 *  and its buttons hide it for as long as the page is open. */
export function showWelcomeWanted(): boolean {
  try {
    return localStorage.getItem(SHOW_WELCOME_KEY) === null;
  } catch {
    return true;
  }
}

export function markShowWelcomed(): void {
  try {
    localStorage.setItem(SHOW_WELCOME_KEY, '1');
  } catch {
    // Storage refused: the line stays away for this page only
  }
}
