/**
 * The remote's address (`utils/remoteLink`): what the host screen puts in its code for the
 * host's phone, and what `main.tsx` reads to mount the remote.
 */

import { describe, expect, it } from 'vitest';
import { isRemoteUrl, remotePath, remoteUrl } from '../../utils/remoteLink';
import { isShowUrl } from '../../utils/stageLink';

const at = (href: string) => {
  const url = new URL(href);
  return { origin: url.origin, pathname: url.pathname };
};

describe('the remote’s address', () => {
  it('is the app’s own address with the remote asked for', () => {
    const here = at('https://karaoke.example/');

    expect(remoteUrl('main', here)).toBe('https://karaoke.example/?remote=1');
    expect(remotePath('main', here)).toBe('/?remote=1');
  });

  it('names a show’s room when it has one of its own', () => {
    const here = at('https://karaoke.example/studio/');

    expect(remoteUrl('upstairs', here)).toBe(
      'https://karaoke.example/studio/?remote=1&room=upstairs'
    );
    expect(remotePath('upstairs', here)).toBe('/studio/?remote=1&room=upstairs');
  });

  it('is told from a host screen’s and from the studio’s', () => {
    expect(isRemoteUrl('?remote=1')).toBe(true);
    expect(isRemoteUrl('?remote=1&room=upstairs')).toBe(true);
    expect(isRemoteUrl('?show=1')).toBe(false);
    expect(isRemoteUrl('')).toBe(false);
    // The remote's address does not open a host screen by itself
    expect(isShowUrl('?remote=1')).toBe(false);
  });
});
