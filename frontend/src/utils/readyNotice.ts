/**
 * Telling somebody their song is ready. A song takes minutes to make, and the screen that
 * shows its progress is not where people stay: they go back to the library, open another
 * song, or switch tabs.
 *
 * This browser keeps a short list of the songs it is waiting for (the ones it started or
 * was looking at while they were made). `useReadyNotice` asks the server about them wherever
 * the studio is and says so when one ends: a toast in the studio, the tab's title, and,
 * when the person asked for it here, a notice from the browser itself, which also reaches a
 * tab in the background. Nothing leaves the browser: the notice is drawn by this page (or by
 * its service worker, where the browser only lets a worker draw one).
 */

export const WATCHED_SONGS_KEY = 'karaoke_watched_songs';
export const READY_NOTICE_KEY = 'karaoke_ready_notice';
/** Fired on `window` when the list of awaited songs changes. */
export const WATCH_CHANGED_EVENT = 'karaoke_watch_changed';
/** Fired on `window` when an awaited song has ended; `detail.id` is the song. */
export const SONG_FINISHED_EVENT = 'karaoke_song_finished';
/** The message the service worker sends the page when its notice is pressed. */
export const OPEN_SONG_MESSAGE = 'karaoke-open-song';

// More songs than anybody starts at once; the oldest is forgotten first
const MAX_WATCHED = 20;

// Used where the browser refuses storage (a private window): the list then lasts for the page
let memoryWatched: string[] = [];

function readWatched(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(WATCHED_SONGS_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return memoryWatched;
  }
}

function writeWatched(ids: string[]): void {
  memoryWatched = ids;
  try {
    if (ids.length) localStorage.setItem(WATCHED_SONGS_KEY, JSON.stringify(ids));
    else localStorage.removeItem(WATCHED_SONGS_KEY);
  } catch {
    // Kept in memory
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(WATCH_CHANGED_EVENT));
}

/** The songs this browser is waiting for, oldest first. */
export function watchedSongs(): string[] {
  return readWatched();
}

/** Waits for a song: says so when it is ready or has failed. */
export function watchSong(id: string): void {
  if (!id) return;
  const ids = readWatched();
  if (ids.includes(id)) return;
  writeWatched([...ids, id].slice(-MAX_WATCHED));
}

export function unwatchSong(id: string): void {
  const ids = readWatched();
  if (ids.includes(id)) writeWatched(ids.filter((other) => other !== id));
}

export function clearWatchedSongs(): void {
  if (readWatched().length) writeWatched([]);
}

// --- The browser's own notices -------------------------------------------------------------

export type NoticePermission = 'unsupported' | 'default' | 'granted' | 'denied';

/** Whether this browser can show notices, and whether the person has said yes or no. */
export function noticePermission(): NoticePermission {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return window.Notification.permission;
}

/** Whether a notice from the browser is wanted here: asked for, and still allowed. */
export function systemNoticesOn(): boolean {
  if (noticePermission() !== 'granted') return false;
  try {
    return localStorage.getItem(READY_NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSystemNotices(on: boolean): void {
  try {
    localStorage.setItem(READY_NOTICE_KEY, on ? '1' : '0');
  } catch {
    // Storage is unavailable: the choice cannot be kept
  }
}

/**
 * Turns the browser's notices on, asking its permission the first time (it must be called
 * from a press, or the browser does not ask). Answers what the browser now allows.
 */
export async function askForSystemNotices(): Promise<NoticePermission> {
  let permission = noticePermission();
  if (permission === 'default') {
    try {
      permission = await window.Notification.requestPermission();
    } catch {
      permission = noticePermission();
    }
  }
  if (permission === 'granted') setSystemNotices(true);
  return permission;
}

// --- What is said ----------------------------------------------------------------------------

/** How an awaited song ended: finished, failed, or found to be a whole album. */
export type SongOutcomeKind = 'ready' | 'failed' | 'album';

export interface SongOutcome {
  id: string;
  title: string;
  kind: SongOutcomeKind;
}

/** The outcome a status stands for, or null while the song is still being made (or when it
 *  was cancelled, which the person did themselves). */
export function outcomeKind(status: string | null | undefined): SongOutcomeKind | null {
  if (status === 'ready') return 'ready';
  if (status === 'error') return 'failed';
  if (status === 'album') return 'album';
  return null;
}

const STILL_GOING = new Set([
  'queued',
  'processing',
  'downloading',
  'separating',
  'fetching_lyrics',
  'aligning',
  'mixing',
]);

/** Whether a song with this status is still being made. */
export const stillBeingMade = (status: string | null | undefined): boolean =>
  Boolean(status && STILL_GOING.has(status));

export interface OutcomeText {
  /** One line for a toast in the studio. */
  toast: string;
  /** The browser notice's heading and its second line. */
  heading: string;
  body: string;
  /** What the tab is called until it is looked at again. */
  tab: string;
}

export function outcomeText({ title, kind }: Pick<SongOutcome, 'title' | 'kind'>): OutcomeText {
  const song = title.trim() || 'Your song';
  if (kind === 'failed') {
    return {
      toast: `${song} could not be made`,
      heading: 'A song could not be made',
      body: `${song}. Open it to see why and try again.`,
      tab: `Failed: ${song}`,
    };
  }
  if (kind === 'album') {
    return {
      toast: `${song} is a whole album: pick its songs`,
      heading: 'Pick the songs to make',
      body: `${song} is a whole album. Its songs are listed.`,
      tab: `Pick songs: ${song}`,
    };
  }
  return {
    toast: `${song} is ready to sing`,
    heading: 'Ready to sing',
    body: song,
    tab: `Ready: ${song}`,
  };
}

const NOTICE_ICON = '/icon-192.png';

/**
 * Shows the browser's notice for a song that ended. Pressing it brings the studio forward
 * and calls `onOpen`. Where the browser only lets a service worker draw notices (Android),
 * the worker draws it and passes the press back to the page (`OPEN_SONG_MESSAGE`). Answers
 * whether a notice was shown.
 */
export async function showSystemNotice(outcome: SongOutcome, onOpen: () => void): Promise<boolean> {
  if (!systemNoticesOn()) return false;
  const text = outcomeText(outcome);
  // One notice per song, also when two tabs of the studio noticed it
  const options = { body: text.body, tag: `karaoke-song:${outcome.id}`, icon: NOTICE_ICON };
  try {
    const notice = new window.Notification(text.heading, options);
    notice.onclick = () => {
      window.focus();
      notice.close();
      onOpen();
    };
    return true;
  } catch {
    // "Illegal constructor": this browser wants its service worker to draw it
  }
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (!registration) return false;
    await registration.showNotification(text.heading, {
      ...options,
      data: { song: outcome.id, url: `/?project=${encodeURIComponent(outcome.id)}` },
    });
    return true;
  } catch {
    return false;
  }
}
