/**
 * A guest's phone on a bar's Wi-Fi: a request that is neither answered nor refused. The
 * browser waits for minutes, and "Signing up" span that long with nothing to press. The
 * request is now given up after half a minute, with words on what to do.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GUEST_ANSWER_MS, JoinError, readSongs } from '../../utils/showJoin';

/** A server that never answers: the request ends only when it is given up. */
const silence = () =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('The operation was aborted.', 'AbortError'))
        );
      })
  );

describe('a guest’s request that gets no answer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is given up after the limit, with what to do in words', async () => {
    silence();
    const asked = readSongs('ABCD');
    const failure = expect(asked).rejects.toThrow(
      'The venue’s server is taking too long to answer. Check your connection and try again.'
    );

    await vi.advanceTimersByTimeAsync(GUEST_ANSWER_MS - 1);
    // Still waiting just before the limit
    let settled = false;
    void asked.catch(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(2);
    await failure;
    await expect(asked).rejects.toBeInstanceOf(JoinError);
  });

  it('leaves an answered request alone', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ songs: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    await expect(readSongs('ABCD')).resolves.toEqual([]);
    // No timer is left running to abort anything later
    expect(vi.getTimerCount()).toBe(0);
  });
});
