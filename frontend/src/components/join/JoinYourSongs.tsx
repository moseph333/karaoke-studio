/**
 * This phone's own songs on a guest's page: the ones waiting for the host and the ones in
 * the line, each with where it stands and what its singer can still do about it.
 *
 * - **Change song.** Another song in the place this one holds. The page's own search picks
 *   it (`onChangeSong`); the line names the new song as coming until the host screen has
 *   changed it.
 * - **Go later.** Somebody who is not ready lets the singer behind them go first, and moves
 *   one place back. It asks once more, naming that singer: a place given up is not got
 *   back from the phone.
 * - **Take back.** Asks once more before it does: a press by mistake would cost the singer
 *   their place. A song in the line is the host's to take off, so it is shown as leaving
 *   until the host screen has done that (the host can also keep the singer in).
 *
 * Under the songs stands the phone's place in the line and, while the show is moving,
 * roughly how long that is (`utils/showWait`).
 *
 * Once sign-up has closed the page is told nothing more (`closed`): the songs and the place
 * are shown as they stood, and there is nothing to press.
 */

import React, { useState } from 'react';
import { Button } from '../ui';
import { ordinal } from '../../utils/format';
import { calledAhead, type ShowLine } from '../../utils/showJoin';
import { waitWords } from '../../utils/showWait';

interface Song {
  id: string;
  title: string;
}

/** The section's heading: where the page puts the focus once a sign-up has gone through. */
export const YOURS_HEADING_ID = 'join-yours-heading';

export interface JoinYourSongsProps {
  line: ShowLine;
  /** A sign-up has just gone through: the heading says so. */
  justSignedUp: boolean;
  /** Takes the song back; rejects with the reason, in words for the guest. */
  onTakeBack: (song: Song) => Promise<void>;
  /** The guest wants to sing another song in this one's place: the page picks it. Without
   *  it no song is offered to be changed. */
  onChangeSong?: (song: Song) => void;
  /** Lets the singer behind go first; rejects with the reason, in words for the guest.
   *  Without it no song is offered to go later. */
  onGoLater?: (song: Song) => Promise<void>;
  /** Sign-up has closed and the page can no longer ask the venue anything: the songs are
   *  listed as they stood then, with nothing to press. */
  closed?: boolean;
  /** When "then" was, where it was not the moment sign-up closed: a page opened after
   *  that shows the line it kept from its last look. */
  asOf?: string;
}

interface OwnSong {
  key: string;
  id?: string;
  title: string;
  where: string;
  queued: boolean;
  leaving: boolean;
  /** The song it is being changed to, until the host screen has done that. */
  changing?: string;
  /** It is being moved one place back. */
  later: boolean;
  /** Who sings after it, when somebody does: the singer a place later lets go first. */
  behind?: string;
  /** Its video is known not to play here. */
  trouble: boolean;
}

function ownSongs(line: ShowLine): OwnSong[] {
  const pending = line.pending.map((entry, index) => ({
    key: entry.id ?? `pending-${index}`,
    id: entry.id,
    title: entry.title,
    where: 'waiting for the host',
    queued: false,
    leaving: false,
    later: false,
    trouble: false,
  }));
  const queued = line.waiting.flatMap((entry, index) => {
    if (!entry.yours) return [];
    // Singers on hold are not called: the place is among the ones who are
    const ahead = calledAhead(line, entry);
    const place = entry.hold
      ? 'on hold'
      : ahead === 0
        ? 'next to sing'
        : `${ordinal(ahead + 1)} in the line`;
    return [
      {
        key: entry.id ?? `queued-${index}`,
        id: entry.id,
        title: entry.title,
        where: entry.leaving
          ? 'being taken off the line'
          : entry.later
            ? `${place}, moving one place back`
            : place,
        queued: true,
        leaving: entry.leaving === true,
        changing: entry.changing,
        later: entry.later === true,
        behind: line.waiting[index + 1]?.singer,
        trouble: entry.trouble === true && !entry.leaving,
      },
    ];
  });
  return [...pending, ...queued];
}

export const JoinYourSongs: React.FC<JoinYourSongsProps> = ({
  line,
  justSignedUp,
  onTakeBack,
  onChangeSong,
  onGoLater,
  closed = false,
  asOf = 'when sign-up closed',
}) => {
  // The song the guest is asked about once more and what about, and the one being sent
  const [asking, setAsking] = useState<{ key: string; what: 'take-back' | 'later' } | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const songs = ownSongs(line);
  // The place is the first song's that is staying
  const mine = line.waiting.find((entry) => entry.yours && !entry.leaving);
  const myPlace = mine ? calledAhead(line, mine) : -1;

  const send = async (song: OwnSong, how: (song: Song) => Promise<void>) => {
    if (!song.id || sending) return;
    setSending(song.key);
    setProblem(null);
    try {
      await how({ id: song.id, title: song.title });
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That did not go through. Try again.');
    } finally {
      setSending(null);
      setAsking(null);
    }
  };

  const ask = (song: OwnSong, what: 'take-back' | 'later') => {
    setProblem(null);
    setAsking({ key: song.key, what });
  };

  return (
    <section
      aria-labelledby={YOURS_HEADING_ID}
      data-testid="join-yours"
      className="space-y-2 border-b-2 border-theme-border pb-5"
    >
      <h2
        id={YOURS_HEADING_ID}
        tabIndex={-1}
        className="ks-display scroll-mt-4 text-[28px] font-black outline-none"
      >
        {justSignedUp ? 'You are signed up' : 'Your songs'}
      </h2>
      {line.pending.length > 0 && (
        <p className="text-lg text-theme-accent" data-testid="join-pending">
          {line.held
            ? 'Now tell the host. They add you to the line.'
            : 'On its way to the host. You will be in the line in a moment.'}
        </p>
      )}
      <ul
        className="divide-y divide-theme-border-subtle border-t border-theme-border-subtle"
        data-testid="join-own-songs"
      >
        {songs.map((song) => {
          const asked = asking?.key === song.key ? asking.what : null;
          const busy = sending === song.key;
          return (
            <li key={song.key} className="space-y-1 py-2">
              <p className="text-base text-theme-text">
                {song.title}
                <span className="text-theme-text-muted"> · {song.where}</span>
              </p>
              {song.changing && !song.leaving && (
                <p className="text-base text-theme-accent" data-testid="join-changing">
                  Changing to “{song.changing}”.
                </p>
              )}
              {song.trouble && !song.changing && (
                // Said while there is time: it used to be found out at the microphone
                <p className="text-base text-theme-warning" data-testid="join-song-trouble">
                  This video cannot be played here.{' '}
                  {onChangeSong
                    ? 'Press Change song and pick another upload.'
                    : 'Ask the host to pick another upload.'}
                </p>
              )}
              {asked === 'take-back' ? (
                <div className="space-y-2" data-testid="join-take-back-ask">
                  <p className="text-base text-theme-text">
                    {song.queued
                      ? 'Take it back? You lose your place in the line.'
                      : 'Take it back? The host will not see it any more.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="danger"
                      className="min-h-[44px]"
                      loading={busy}
                      loadingLabel="Taking it back"
                      onClick={() => void send(song, onTakeBack)}
                    >
                      Yes, take it back
                    </Button>
                    <Button
                      variant="ghost"
                      className="min-h-[44px]"
                      disabled={busy}
                      onClick={() => setAsking(null)}
                    >
                      Keep it
                    </Button>
                  </div>
                </div>
              ) : asked === 'later' && onGoLater ? (
                <div className="space-y-2" data-testid="join-later-ask">
                  <p className="text-base text-theme-text">
                    Let {song.behind ?? 'the next singer'} go before you? You move one place back.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="primary"
                      className="min-h-[44px]"
                      loading={busy}
                      loadingLabel="Moving back"
                      onClick={() => void send(song, onGoLater)}
                    >
                      Yes, go later
                    </Button>
                    <Button
                      variant="ghost"
                      className="min-h-[44px]"
                      disabled={busy}
                      onClick={() => setAsking(null)}
                    >
                      Stay
                    </Button>
                  </div>
                </div>
              ) : (
                song.id &&
                !closed &&
                !song.leaving && (
                  <div className="-ml-3 flex flex-wrap gap-x-1">
                    {onChangeSong && (
                      <Button
                        variant="ghost"
                        className="min-h-[44px]"
                        aria-label={`Change song: ${song.title}`}
                        onClick={() => {
                          setProblem(null);
                          if (song.id) onChangeSong({ id: song.id, title: song.title });
                        }}
                      >
                        Change song
                      </Button>
                    )}
                    {onGoLater && song.queued && song.behind && !song.later && (
                      <Button
                        variant="ghost"
                        className="min-h-[44px]"
                        aria-label={`Go later: ${song.title}`}
                        onClick={() => ask(song, 'later')}
                      >
                        Go later
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      className="min-h-[44px]"
                      aria-label={`Take back: ${song.title}`}
                      onClick={() => ask(song, 'take-back')}
                    >
                      Take back
                    </Button>
                  </div>
                )
              )}
            </li>
          );
        })}
      </ul>
      {mine?.hold && (
        <p className="text-lg text-theme-accent" data-testid="join-on-hold">
          You were called and the host could not find you. Your place is kept: tell the host when
          you are back.
        </p>
      )}
      {mine && !mine.hold && (
        <p className="text-lg text-theme-text" data-testid="join-place">
          {closed
            ? myPlace === 0
              ? `You were next ${asOf}.`
              : `You were ${ordinal(myPlace + 1)} in the line ${asOf}.`
            : myPlace === 0
              ? 'You are next.'
              : `You are ${ordinal(myPlace + 1)} in the line.`}
          {!closed && mine?.wait !== undefined && (
            <span data-testid="join-wait"> {waitWords(mine.wait)}</span>
          )}
        </p>
      )}
      {/* The page asks about the line only while it is on screen, and a locked phone hears
          nothing: said here, where the guest reads their place, so nobody waits for a buzz
          that cannot come */}
      {mine && !mine.hold && !closed && (
        <p className="text-base text-theme-text-muted" data-testid="join-keep-open">
          This page tells you when you are next only while it is open on your screen. Listen for
          your name too.
        </p>
      )}
      {problem && (
        <p role="alert" className="text-base text-theme-danger">
          {problem}
        </p>
      )}
    </section>
  );
};
