/**
 * The last Karaoke Studio version this browser was shown. A first visit stores the running
 * version and shows no banner; a later visit whose server is newer shows one until the
 * person dismisses it or opens What's new.
 */

export const WHATS_NEW_SEEN_KEY = 'karaoke_whats_new_seen';

const CORE = /^v?(\d+\.\d+\.\d+)/i;

/** The release a version string names: `v2.38.0-3-gabc` is `2.38.0`. */
export function versionCore(version: string): string | null {
  const match = CORE.exec(version.trim());
  return match ? match[1] : null;
}

function parts(version: string): [number, number, number] | null {
  const core = versionCore(version);
  if (!core) return null;
  const [major, minor, patch] = core.split('.').map(Number);
  return [major, minor, patch];
}

/** Whether `running` is a later release than `seen`. */
export function isNewerVersion(running: string, seen: string): boolean {
  const a = parts(running);
  const b = parts(seen);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

/** The version this browser last saw, or null on a first visit. */
export function readWhatsNewSeen(): string | null {
  try {
    const stored = localStorage.getItem(WHATS_NEW_SEEN_KEY);
    return stored ? versionCore(stored) : null;
  } catch {
    return null;
  }
}

/** Remember that this version has been shown (or silently noted on a first visit). */
export function markWhatsNewSeen(version: string): void {
  const core = versionCore(version);
  if (!core) return;
  try {
    localStorage.setItem(WHATS_NEW_SEEN_KEY, core);
  } catch {
    // Storage blocked: the banner may show again next time
  }
}

/**
 * Whether the banner should show. A first visit (`seen` is null) never shows one: the
 * caller records the running version instead.
 */
export function bannerShouldShow(running: string, seen: string | null): boolean {
  if (!seen) return false;
  return isNewerVersion(running, seen);
}

/** `2.38.0` as `2.38`, `2.38.1` as it is: the banner names the release a singer knows. */
export function bannerVersionLabel(version: string): string {
  const core = versionCore(version);
  if (!core) return version.replace(/^v/i, '');
  return core.endsWith('.0') ? core.slice(0, -2) : core;
}
