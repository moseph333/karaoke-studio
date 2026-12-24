/**
 * A night save that the server refuses is said in words, and one that never answers
 * gives up so a later save can try.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAVE_ANSWER_MS, saveNight } from '../../utils/showNight';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('saving the night', () => {
  it('says the server’s words when a save is refused', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        json({ detail: 'This server is out of room. Tell the person who runs it.' }, 507)
      )
    );

    const result = await saveNight({
      host: 'bar',
      rev: 1,
      title: 'Friday',
      theme: '',
      turns: true,
      wheel: 'both',
      queue: [],
      signup: {
        open: false,
        auto: true,
        on_stage: true,
        limit: 3,
        first_timers: false,
        last_call: -1,
      },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.said).toBe('This server is out of room. Tell the person who runs it.');
    }
  });

  it('gives up when the server never answers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
            );
          })
      )
    );

    const pending = saveNight({
      host: 'bar',
      rev: 1,
      title: 'Friday',
      theme: '',
      turns: true,
      wheel: 'both',
      queue: [],
      signup: {
        open: false,
        auto: true,
        on_stage: true,
        limit: 3,
        first_timers: false,
        last_call: -1,
      },
    });
    await vi.advanceTimersByTimeAsync(SAVE_ANSWER_MS);
    const result = await pending;

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.said).toMatch(/too long/);
    }
  });
});
