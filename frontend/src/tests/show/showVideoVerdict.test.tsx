/**
 * Liking or disliking the karaoke video that is on stage: the host knows what a video is
 * worth while somebody sings to it, so the verdict a search row takes is taken here too.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ShowVideoVerdict } from '../../components/show/ShowVideoVerdict';

const VIDEO = 'WHayJZ3eMcE';
const OTHER = '0ZYQLq6F7K4';

let server: {
  /** What the studio remembers of each video, as the server says it. */
  here: Record<string, { plays: number; last_played: number | null; mark: string | null } | null>;
  marks: Array<{ id: string; mark: string | null; title: string; channel: string }>;
  /** Marking answers 507 while this is set. */
  fails: boolean;
  /** Asking about a video answers 500 while this is set. */
  away: boolean;
};

beforeEach(() => {
  server = { here: {}, marks: [], fails: false, away: false };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const answer = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });
      const marked = url.match(/^\/api\/show\/videos\/([^/]+)\/mark$/);
      if (marked) {
        const sent = JSON.parse(String(init?.body)) as (typeof server.marks)[number];
        server.marks.push({ ...sent, id: marked[1] });
        if (server.fails) return answer({ detail: 'The disk is full.' }, 507);
        const before = server.here[marked[1]];
        const plays = before?.plays ?? 0;
        server.here[marked[1]] =
          plays || sent.mark
            ? { plays, last_played: before?.last_played ?? null, mark: sent.mark }
            : null;
        return answer({ here: server.here[marked[1]] });
      }
      const asked = url.match(/^\/api\/show\/videos\/([^/]+)$/);
      if (asked) {
        if (server.away) return answer({}, 500);
        return answer({
          embeddable: true,
          status: 'none',
          progress: 0,
          url: null,
          error: null,
          downloads: true,
          here: server.here[asked[1]] ?? null,
        });
      }
      return answer({}, 404);
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const onStage = (videoId = VIDEO) =>
  render(<ShowVideoVerdict videoId={videoId} title="Dancing Queen (Karaoke)" channel="Zoom" />);
const like = () => screen.getByRole('button', { name: 'Like this video' });
const dislike = () => screen.getByRole('button', { name: 'Dislike this video' });

describe('the host’s verdict on the video on stage', () => {
  it('likes it, for the next time its song is asked for', async () => {
    onStage();
    expect(like()).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(like());

    expect(like()).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText('Liked here')).toBeInTheDocument();
    expect(server.marks).toEqual([
      { id: VIDEO, mark: 'like', title: 'Dancing Queen (Karaoke)', channel: 'Zoom' },
    ]);
  });

  it('dislikes it, and says what that does', async () => {
    onStage();

    fireEvent.click(dislike());

    expect(await screen.findByText('Disliked here. Guests are not shown it')).toBeInTheDocument();
    expect(dislike()).toHaveAttribute('aria-pressed', 'true');
    expect(like()).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows the mark the video already has', async () => {
    server.here[VIDEO] = { plays: 4, last_played: 1764331200, mark: 'dislike' };

    onStage();

    await waitFor(() => expect(dislike()).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByText('Disliked here. Guests are not shown it')).toBeInTheDocument();
  });

  it('takes a mark off when it is pressed again, and changes it with the other', async () => {
    server.here[VIDEO] = { plays: 0, last_played: null, mark: 'like' };
    onStage();
    await waitFor(() => expect(like()).toHaveAttribute('aria-pressed', 'true'));

    fireEvent.click(dislike());
    await waitFor(() => expect(server.marks).toHaveLength(1));
    fireEvent.click(dislike());
    await waitFor(() => expect(server.marks).toHaveLength(2));

    expect(server.marks.map((sent) => sent.mark)).toEqual(['dislike', null]);
    await waitFor(() => expect(dislike()).toHaveAttribute('aria-pressed', 'false'));
    expect(screen.queryByText(/here/)).toBeNull();
  });

  it('puts the mark back as it was when it could not be saved', async () => {
    server.fails = true;
    onStage();

    fireEvent.click(like());

    expect(await screen.findByRole('alert')).toHaveTextContent('That could not be saved.');
    expect(like()).toHaveAttribute('aria-pressed', 'false');
  });

  it('can be used before, and without, the server saying what it remembers', async () => {
    server.away = true;
    onStage();

    fireEvent.click(like());

    await waitFor(() => expect(server.marks).toHaveLength(1));
    expect(like()).toHaveAttribute('aria-pressed', 'true');
  });

  it('starts again for the next singer’s video', async () => {
    server.here[VIDEO] = { plays: 0, last_played: null, mark: 'like' };
    const view = onStage();
    await waitFor(() => expect(like()).toHaveAttribute('aria-pressed', 'true'));

    view.rerender(<ShowVideoVerdict videoId={OTHER} title="Halo (Karaoke)" channel="KaraFun" />);

    await waitFor(() => expect(like()).toHaveAttribute('aria-pressed', 'false'));
    fireEvent.click(dislike());
    await waitFor(() => expect(server.marks).toHaveLength(1));
    expect(server.marks[0]).toMatchObject({ id: OTHER, mark: 'dislike', title: 'Halo (Karaoke)' });
  });
});
