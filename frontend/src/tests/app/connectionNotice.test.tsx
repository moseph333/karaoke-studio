/**
 * While the server cannot be reached the studio says so, in plain words, and stops saying
 * so by itself when the server answers again.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { apiFetch } from '../../api';
import {
  CONNECTION_BACK_NOTICE,
  CONNECTION_LOST_NOTICE,
  useConnectionNotice,
} from '../../hooks/useConnectionNotice';
import { ToastProvider } from '../../hooks/useToast';
import {
  CHECK_DELAYS_MS,
  CONNECTION_LOST_MESSAGE,
  ConnectionError,
  isServerReachable,
} from '../../utils/connection';

type Answer = number | Error | DOMException | { status: number; body: unknown };

// What the server (or the network in front of it) does with a request to each address
let answers: Record<string, Answer> = {};
const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
  const answer = answers[String(url)] ?? 200;
  if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (typeof answer === 'number') return new Response('{}', { status: answer });
  if ('status' in answer) {
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  }
  throw answer;
});
const networkDown = () => new TypeError('Failed to fetch');
const healthChecks = () => fetchMock.mock.calls.filter(([url]) => String(url) === '/api/health');

let visibility: DocumentVisibilityState = 'visible';

function Notice() {
  useConnectionNotice();
  return null;
}

const renderNotice = () =>
  render(
    <ToastProvider>
      <Notice />
    </ToastProvider>
  );

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await settle();
}

/** A request the app makes, as a hook or a button would. */
async function request(url = '/api/projects'): Promise<Response | Error> {
  let outcome: Response | Error = new Error('no outcome');
  await act(async () => {
    outcome = await apiFetch(url).catch((err: Error) => err);
  });
  await settle();
  return outcome;
}

const lostNotice = () => screen.queryByText(CONNECTION_LOST_NOTICE);

beforeEach(() => {
  vi.useFakeTimers();
  answers = {};
  visibility = 'visible';
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (document as { visibilityState?: unknown }).visibilityState;
});

describe('a request the network did not carry', () => {
  it('fails in plain words, with the browser’s own error kept as the cause', async () => {
    const browserError = networkDown();
    answers = { '/api/projects': browserError, '/api/health': networkDown() };

    const outcome = await request();

    expect(outcome).toBeInstanceOf(ConnectionError);
    expect(outcome).toBeInstanceOf(TypeError);
    expect((outcome as ConnectionError).message).toBe(CONNECTION_LOST_MESSAGE);
    expect((outcome as ConnectionError).cause).toBe(browserError);
  });

  it('leaves a request the caller stopped as it was', async () => {
    const stopped = new DOMException('The user aborted a request.', 'AbortError');
    answers = { '/api/projects': stopped };

    expect(await request()).toBe(stopped);
    expect(healthChecks()).toHaveLength(0);
    expect(isServerReachable()).toBe(true);
  });
});

describe('the connection notice', () => {
  it('says nothing while requests are answered, whatever the answer', async () => {
    renderNotice();
    answers = { '/api/projects': 500 };

    await request();
    await wait(CHECK_DELAYS_MS[0]);

    expect(lostNotice()).toBeNull();
    expect(healthChecks()).toHaveLength(0);
  });

  it('shows while the server cannot be reached and goes when it answers', async () => {
    renderNotice();
    answers = { '/api/projects': networkDown(), '/api/health': networkDown() };

    await request();
    expect(lostNotice()).not.toBeNull();

    answers = {};
    await wait(CHECK_DELAYS_MS[0]);
    await wait(1000); // the toast's exit animation
    expect(lostNotice()).toBeNull();
    expect(screen.getByText(CONNECTION_BACK_NOTICE)).toBeInTheDocument();
    expect(isServerReachable()).toBe(true);
  });

  it('is not raised by one dropped request', async () => {
    renderNotice();
    answers = { '/api/projects': networkDown() };

    await request();
    await wait(CHECK_DELAYS_MS[0]);

    // The server answered the check that followed
    expect(healthChecks()).toHaveLength(1);
    expect(lostNotice()).toBeNull();
    expect(screen.queryByText(CONNECTION_BACK_NOTICE)).toBeNull();
  });

  it('keeps checking, further apart, until the server is back', async () => {
    renderNotice();
    answers = { '/api/projects': networkDown(), '/api/health': networkDown() };

    await request();
    expect(healthChecks()).toHaveLength(1);
    for (const [index, delay] of CHECK_DELAYS_MS.entries()) {
      await wait(delay - 1);
      expect(healthChecks()).toHaveLength(index + 1);
      await wait(1);
      expect(healthChecks()).toHaveLength(index + 2);
    }
    // The longest wait repeats
    await wait(CHECK_DELAYS_MS[CHECK_DELAYS_MS.length - 1]);
    expect(healthChecks()).toHaveLength(CHECK_DELAYS_MS.length + 2);
    expect(screen.getAllByText(CONNECTION_LOST_NOTICE)).toHaveLength(1);
  });

  it('goes as soon as any request is answered, without waiting for the next check', async () => {
    renderNotice();
    answers = { '/api/projects': networkDown(), '/api/health': networkDown() };
    await request();
    expect(lostNotice()).not.toBeNull();

    answers = { '/api/health': networkDown() };
    await request('/api/projects');
    await wait(1000);

    expect(lostNotice()).toBeNull();
    const checks = healthChecks().length;
    await wait(CHECK_DELAYS_MS[CHECK_DELAYS_MS.length - 1]);
    expect(healthChecks()).toHaveLength(checks);
  });

  it('is not taken down by the late answer to a request sent before the connection went', async () => {
    renderNotice();
    // A request is on its way when the connection goes
    let answerEarlier: (res: Response) => void = () => {};
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => (answerEarlier = resolve))
    );
    let earlier: Promise<Response> = Promise.resolve(new Response());
    await act(async () => {
      earlier = apiFetch('/api/health?check_remote=1');
    });
    await wait(50);
    answers = { '/api/projects': networkDown(), '/api/health': networkDown() };
    await request();
    expect(lostNotice()).not.toBeNull();

    // Its answer arrives after all: that says nothing about the connection now
    await act(async () => {
      answerEarlier(new Response('{}', { status: 200 }));
      await earlier;
    });
    await settle();
    await wait(1000);

    expect(lostNotice()).not.toBeNull();
    expect(screen.queryByText(CONNECTION_BACK_NOTICE)).toBeNull();
    expect(isServerReachable()).toBe(false);
  });

  it('takes a proxy answering for a server that is down as no answer', async () => {
    renderNotice();
    answers = { '/api/projects': 502, '/api/health': 502 };

    const outcome = await request();

    // The caller still gets the response it was sent
    expect((outcome as Response).status).toBe(502);
    expect(lostNotice()).not.toBeNull();
  });

  it('takes a studio that could not read its library as a server that answers', async () => {
    renderNotice();
    answers = { '/api/projects': networkDown(), '/api/health': networkDown() };
    await request();
    await wait(CHECK_DELAYS_MS[0]);
    expect(lostNotice()).not.toBeNull();

    // The network is back, and the studio's health check says 503 for its own reason
    answers = { '/api/health': { status: 503, body: { library: 'unread', detail: 'x' } } };
    await wait(CHECK_DELAYS_MS[1]);

    expect(lostNotice()).toBeNull();
    expect(isServerReachable()).toBe(true);
  });

  it('still takes a 503 that is not the studio’s own as no answer', async () => {
    renderNotice();
    answers = { '/api/projects': networkDown(), '/api/health': networkDown() };
    await request();
    await wait(CHECK_DELAYS_MS[0]);

    answers = { '/api/projects': networkDown(), '/api/health': 503 };
    await wait(CHECK_DELAYS_MS[1]);

    expect(lostNotice()).not.toBeNull();
    expect(isServerReachable()).toBe(false);
  });

  it('says nothing when a slow request timed out at the proxy of a server that is up', async () => {
    renderNotice();
    answers = { '/api/projects': 504 };

    await request();

    expect(healthChecks()).toHaveLength(1);
    expect(lostNotice()).toBeNull();
  });

  it('checks at once when the network comes back', async () => {
    renderNotice();
    answers = { '/api/projects': networkDown(), '/api/health': networkDown() };
    await request();
    await wait(CHECK_DELAYS_MS[0] + CHECK_DELAYS_MS[1]);
    expect(lostNotice()).not.toBeNull();

    answers = {};
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await settle();
    await wait(1000);

    expect(lostNotice()).toBeNull();
  });

  it('checks when the browser says the network is gone', async () => {
    renderNotice();
    answers = { '/api/health': networkDown() };

    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });
    await settle();

    expect(lostNotice()).not.toBeNull();
  });

  it('stays quiet when the browser says the network is gone but the server answers', async () => {
    // A studio served from this computer needs no network
    renderNotice();

    await act(async () => {
      window.dispatchEvent(new Event('offline'));
    });
    await settle();

    expect(healthChecks()).toHaveLength(1);
    expect(lostNotice()).toBeNull();
  });

  it('does not check from a hidden tab, and checks when it is looked at again', async () => {
    renderNotice();
    answers = { '/api/projects': networkDown(), '/api/health': networkDown() };
    await request();
    const checks = healthChecks().length;

    visibility = 'hidden';
    await wait(CHECK_DELAYS_MS.reduce((sum, delay) => sum + delay, 0));
    expect(healthChecks()).toHaveLength(checks + 0);

    answers = {};
    visibility = 'visible';
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await settle();
    await wait(1000);
    expect(lostNotice()).toBeNull();
  });

  it('does not say the connection is back when the screen simply closes', async () => {
    const { unmount } = renderNotice();
    answers = { '/api/projects': networkDown(), '/api/health': networkDown() };
    await request();
    expect(lostNotice()).not.toBeNull();

    unmount();

    expect(isServerReachable()).toBe(false);
    expect(screen.queryByText(CONNECTION_BACK_NOTICE)).toBeNull();
  });
});
