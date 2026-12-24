/**
 * Guide actions: the places in the studio that guidance (the first-song card, the song
 * check-up, Help's fixes) can take the user to, and the tour that points them all out. `hooks/useGuideActions.ts` carries
 * them out; this file only names them, so the help chunk does not pull in the studio.
 */

export type GuideAction =
  | 'play'
  | 'timeline'
  | 'review-lines'
  | 'find-lyrics'
  | 'heard-lyrics'
  | 'realign-all'
  | 'offset'
  | 'duet'
  | 'parts-by-voice'
  | 'one-singer'
  | 'uncovered-vocals'
  | 'improve-stems'
  | 'mix'
  | 'export'
  | 'checkup'
  | 'help-fix'
  | 'tour';

/** What a button that performs the action says, unless the place it sits in words it. */
export const GUIDE_ACTION_LABELS: Record<GuideAction, string> = {
  play: 'Play the song',
  timeline: 'Open the timeline',
  'review-lines': 'Show the lines to review',
  'find-lyrics': 'Find or paste lyrics',
  'heard-lyrics': 'Use the words as heard',
  'realign-all': 'Re-time every line',
  offset: 'Shift all the timing',
  duet: 'Assign singer parts',
  'parts-by-voice': 'Assign parts by voice',
  'one-singer': 'Make it one singer',
  'uncovered-vocals': 'Go to the vocals without lyrics',
  'improve-stems': 'Re-make the stems',
  mix: 'Open the audio mix',
  export: 'Open export',
  checkup: 'Check this song',
  'help-fix': 'Fix a problem',
  tour: 'Show me around',
};

/** The Help dialog's tabs. */
export type HelpTab = 'shortcuts' | 'features' | 'guide' | 'fix';

/**
 * The tab Help opens on from its button. A keyboard gets the shortcut list; a touch screen
 * has no keys to press, so it gets what the studio can do (the list of fixes was four tabs
 * along, off the edge of a phone).
 */
export function helpOpeningTab(): HelpTab {
  const touch =
    typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches === true;
  return touch ? 'features' : 'shortcuts';
}
