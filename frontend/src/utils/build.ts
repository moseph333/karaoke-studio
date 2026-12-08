/**
 * Builds
 *
 * Which build of the app a page is running, and which one the server serves now.
 *
 * A self-updating server (the homelab pulls main every 30 minutes) leaves open pages running
 * the code they loaded. Vite names the entry bundle after a hash of its content, so the entry
 * script of the index.html the server serves now differs from the one a page loaded exactly
 * when the frontend changed; backend-only updates leave it alone. That name is a page's
 * build.
 *
 * Every page of the app is this one index.html (the studio, a show's host screen, its
 * remote, a guest's page, the stage window), so they all read their build the same way, and
 * each does with a newer one what suits it: the studio and the remote offer a reload
 * (`hooks/useUpdatePrompt`), the host screen offers one between songs
 * (`hooks/useShowUpdatePrompt`), a guest's page reloads itself when it is next looked at
 * (`hooks/useGuestPageRefresh`), and a stage window says its build on the stage link so the
 * host screen can tell when the two are not the same (`stageIsBehind`).
 *
 * The dev server and unit tests load no hashed entry script, so there a page has no build
 * and none of this does anything.
 */

export const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
/** Focus and visibilitychange often fire together; one fetch is enough. */
export const UPDATE_CHECK_MIN_GAP_MS = 30 * 1000;

/** The hashed entry script a built page loads (`/assets/index-….js`), or null. */
export function entryScript(doc: Document): string | null {
  const src = doc.querySelector('script[type="module"][src]')?.getAttribute('src');
  return src && src.startsWith('/assets/') ? src : null;
}

/** The entry script of the page the server serves now, or null when it can't be read. */
export async function servedEntryScript(): Promise<string | null> {
  try {
    const res = await fetch('/', { cache: 'no-store' });
    if (!res.ok) return null;
    const html = await res.text();
    return entryScript(new DOMParser().parseFromString(html, 'text/html'));
  } catch {
    return null; // e.g. the server is restarting after an update
  }
}

export interface BuildWatch {
  /** Reads the served build now, whenever the last reading was. */
  check: () => void;
  stop: () => void;
}

/**
 * Reads which build the server serves when the tab becomes visible again and every few
 * minutes while it is visible, and tells `onRead` each time it could be read: the build
 * served, and the one this page runs. Null on a page that has no build.
 */
export function watchServedBuild(
  onRead: (served: string, running: string) => void
): BuildWatch | null {
  const running = entryScript(document);
  if (!running) return null;

  let active = true;
  let checking = false;
  let lastCheck = -Infinity;

  const check = async (asked: boolean) => {
    const now = Date.now();
    if (checking || document.visibilityState === 'hidden') return;
    if (!asked && now - lastCheck < UPDATE_CHECK_MIN_GAP_MS) return;
    checking = true;
    lastCheck = now;
    const served = await servedEntryScript();
    checking = false;
    if (active && served) onRead(served, running);
  };

  const onVisible = () => void check(false);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', onVisible);
  const timer = window.setInterval(onVisible, UPDATE_CHECK_INTERVAL_MS);
  return {
    check: () => void check(true),
    stop() {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.clearInterval(timer);
    },
  };
}

/**
 * Whether a show's stage window runs an older build than its host screen.
 *
 * `running` is the host screen's build, `served` the one the server serves as last read
 * (null until it was), and `stage` what the stage window said: its build, '' when it said
 * none (a window from before builds were told), null when no window has spoken. Two builds
 * that differ do not say which is the old one, so the stage window is only called behind
 * once the host screen is known to run what the server serves.
 */
export function stageIsBehind(
  running: string | null,
  served: string | null,
  stage: string | null
): boolean {
  return running !== null && served === running && stage !== null && stage !== running;
}
