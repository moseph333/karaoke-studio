/**
 * First-party reports: query strings stripped, errors sent without cookies, and a flood
 * of the same error sent once.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanReportText,
  reportClientError,
  resetClientReports,
  startClientErrorBeacon,
} from '../../utils/clientErrorBeacon';
import { sendFeedback } from '../../utils/clientReports';
import { browserSummary } from '../../utils/browserSummary';
import { pageScreen, screenWords } from '../../utils/pageScreen';

beforeEach(() => {
  resetClientReports();
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetClientReports();
});

describe('cleaning a report', () => {
  it('drops a join code from a URL or a path', () => {
    expect(cleanReportText('Opened https://karaoke.example/?join=SECRETCODE')).toBe(
      'Opened https://karaoke.example/'
    );
    expect(cleanReportText('See /?join=SECRETCODE&x=1')).toBe('See /');
  });
});

describe('which screen a page is', () => {
  it('reads the address', () => {
    expect(pageScreen('?show=1')).toBe('show');
    expect(pageScreen('?remote=1')).toBe('remote');
    expect(pageScreen('?join=ABCD1234')).toBe('join');
    expect(pageScreen('?stage=1')).toBe('stage');
    expect(pageScreen('')).toBe('studio');
    expect(screenWords('join')).toBe('a guest’s phone');
  });
});

describe('the browser summary', () => {
  it('names the browser and the platform, not a version', () => {
    expect(browserSummary('Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36', 'Linux x86_64')).toBe(
      'Chrome on Linux'
    );
  });
});

describe('sending a browser error', () => {
  it('posts without cookies and does not send the same error twice', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response('{"ok":true}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    reportClientError({ kind: 'error', message: 'Boom', screen: 'studio' });
    reportClientError({ kind: 'error', message: 'Boom', screen: 'studio' });

    const posts = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes('/api/client-errors')
    );
    expect(posts).toHaveLength(1);
    const init = posts[0]?.[1] ?? {};
    expect(init.credentials).toBe('omit');
    expect(JSON.parse(String(init.body)).message).toBe('Boom');
  });

  it('reports an unhandled error once the beacon is started', () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response('{"ok":true}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    startClientErrorBeacon();

    window.dispatchEvent(
      new ErrorEvent('error', { message: 'Window failed', error: new Error('Window failed') })
    );

    const posted = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/client-errors'));
    expect(posted).toBeTruthy();
    const body = JSON.parse(String(posted?.[1]?.body));
    expect(body.kind).toBe('error');
    expect(body.message).toBe('Window failed');
  });
});

describe('sending feedback', () => {
  it('sends a guest’s note with the join code and no cookies', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input).includes('/api/health')) {
        return new Response(JSON.stringify({ version: '2.36.0' }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await sendFeedback({
      kind: 'problem',
      message: 'I could not find my song.',
      screen: 'join',
      joinCode: 'ABCD1234',
    });

    const posted = fetchMock.mock.calls.find(([url]) => String(url).includes('/api/feedback'));
    expect(posted).toBeTruthy();
    const init = posted?.[1] ?? {};
    expect(init.credentials).toBe('omit');
    expect(new Headers(init.headers).get('X-Join-Code')).toBe('ABCD1234');
  });
});
