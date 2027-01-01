/**
 * Which version this browser has already been shown. A first visit stores the running
 * version and shows nothing; a later visit whose server is newer shows the banner until
 * the person dismisses it or opens What's new.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import {
  WHATS_NEW_SEEN_KEY,
  bannerShouldShow,
  markWhatsNewSeen,
  normalizeRunningVersion,
  readWhatsNewSeen,
  versionCore,
} from '../../utils/whatsNewSeen';

beforeEach(() => {
  localStorage.clear();
});

describe('whats new seen', () => {
  it('reads nothing on a first visit', () => {
    expect(readWhatsNewSeen()).toBeNull();
  });

  it('records the version that was shown', () => {
    markWhatsNewSeen('v2.38.0');
    expect(localStorage.getItem(WHATS_NEW_SEEN_KEY)).toBe('2.38.0');
    expect(readWhatsNewSeen()).toBe('2.38.0');
  });

  it('does not show a banner on a first visit', () => {
    expect(bannerShouldShow('v2.38.0', null)).toBe(false);
  });

  it('shows a banner when the running version is newer than the one last seen', () => {
    expect(bannerShouldShow('v2.38.0', '2.37.0')).toBe(true);
  });

  it('does not show a banner when this version was already seen', () => {
    expect(bannerShouldShow('v2.38.0', '2.38.0')).toBe(false);
  });

  it('treats a git describe of the same release as that release', () => {
    expect(versionCore('v2.38.0-3-gabc1234')).toBe('2.38.0');
    expect(bannerShouldShow('v2.38.0-3-gabc1234', '2.38.0')).toBe(false);
    expect(bannerShouldShow('v2.38.0', '2.37.0-1-gabc1234')).toBe(true);
  });
});

describe('normalizeRunningVersion', () => {
  const changelog = ['2.38.0', '2.37.0'];

  it('reads an exact release as that release', () => {
    expect(normalizeRunningVersion('v2.38.0', changelog)).toBe('2.38.0');
  });

  it('treats a describe of the current release as that release', () => {
    expect(normalizeRunningVersion('v2.38.0-8-gabc', changelog)).toBe('2.38.0');
  });

  it('treats a describe of a stale tag as the newest changelog release', () => {
    expect(normalizeRunningVersion('v2.37.0-45-gabc', changelog)).toBe('2.38.0');
  });

  it('treats a bare commit hash as the newest changelog release', () => {
    expect(normalizeRunningVersion('52ba68a6', changelog)).toBe('2.38.0');
  });

  it('does not pick a changelog release older than the describe tag', () => {
    expect(normalizeRunningVersion('v2.39.0-2-gabc', changelog)).toBe('2.39.0');
  });
});
