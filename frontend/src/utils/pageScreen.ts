/**
 * Which screen of the app this page is: the studio, a show, its remote, a guest's phone,
 * the stage window, a song sheet, or the sign-in. Used when a note or a browser error is
 * sent, so the owner can see where it came from.
 */

import { isRemoteUrl } from './remoteLink';
import { joinCode, slipsCode } from './joinLink';
import { sheetSongId } from './sheetLink';
import { isShowUrl, isStageWindowUrl } from './stageLink';

export type PageScreen = 'studio' | 'show' | 'remote' | 'join' | 'stage' | 'sheet' | 'signin';

const SCREENS: readonly PageScreen[] = [
  'studio',
  'show',
  'remote',
  'join',
  'stage',
  'sheet',
  'signin',
];

export function isPageScreen(value: unknown): value is PageScreen {
  return typeof value === 'string' && (SCREENS as readonly string[]).includes(value);
}

/** The screen this address is showing. */
export function pageScreen(
  search = typeof window === 'undefined' ? '' : window.location.search
): PageScreen {
  if (isStageWindowUrl(search)) return 'stage';
  if (joinCode(search) || slipsCode(search)) return 'join';
  if (sheetSongId(search)) return 'sheet';
  if (isRemoteUrl(search)) return 'remote';
  if (isShowUrl(search)) return 'show';
  return 'studio';
}

/** The screen in plain words, for a note the person sending it can read. */
export function screenWords(screen: PageScreen): string {
  switch (screen) {
    case 'studio':
      return 'the studio';
    case 'show':
      return 'the host screen';
    case 'remote':
      return 'the phone remote';
    case 'join':
      return 'a guest’s phone';
    case 'stage':
      return 'the stage window';
    case 'sheet':
      return 'a song sheet';
    case 'signin':
      return 'the sign-in';
    default: {
      const exhaustive: never = screen;
      return exhaustive;
    }
  }
}
