/**
 * Turning a phone's screen to suit the fullscreen stage.
 *
 * A 16:9 stage on a phone held upright is a strip across the middle of the screen. Browsers
 * that can hold an orientation (Chrome on Android, and only while a page is fullscreen) are
 * asked to turn the screen sideways; the rest (Safari on an iPhone, any desktop) refuse, and
 * the stage shows a line asking the singer to turn the phone instead.
 */

type StageShape = '16:9' | '9:16';

// `lock` and `unlock` are missing from TypeScript's DOM types and from some browsers
interface TurnableOrientation {
  lock?: (orientation: 'landscape' | 'portrait') => Promise<void>;
  unlock?: () => void;
}

function orientation(): TurnableOrientation | null {
  if (typeof screen === 'undefined') return null;
  return (screen.orientation as TurnableOrientation | undefined) ?? null;
}

/** Asks the browser to hold the screen the way the stage is shaped. Resolves to whether it
 *  agreed; never throws. Call it once the page is fullscreen: browsers refuse before that. */
export async function turnScreenToStage(shape: StageShape): Promise<boolean> {
  const lock = orientation()?.lock;
  if (!lock) return false;
  try {
    await lock.call(screen.orientation, shape === '9:16' ? 'portrait' : 'landscape');
    return true;
  } catch {
    // Not fullscreen, not a phone, or the browser has no say over the screen
    return false;
  }
}

/** Lets the screen turn freely again. Leaving fullscreen does this by itself; calling it as
 *  well covers a browser that holds the turn a moment longer. */
export function releaseScreenTurn(): void {
  try {
    orientation()?.unlock?.();
  } catch {
    // Nothing was held
  }
}
