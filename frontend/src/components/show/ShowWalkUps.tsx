/**
 * A show's "Walk-up songs": the song each singer comes up to the microphone to, picked by
 * the host.
 *
 * The host names a singer (tonight's are offered as they type), looks a song up and picks
 * it; the server finds the recording and keeps a copy, as it does for the house music
 * (`show/ShowHouseMusic`, `hooks/useHouseMusic`). The song is kept under the singer's name,
 * so it is theirs again next week. When that singer is next, "Up next" offers "Call up",
 * which plays it (`show/ShowNowSinging`). Here a song can be heard, given another recording
 * when the one found is the wrong version, and taken away.
 */

import React, { useId, useState } from 'react';
import { Search } from 'lucide-react';
import type { UseHouseMusic } from '../../hooks/useHouseMusic';
import { useSongRemoval } from '../../hooks/useSongRemoval';
import { houseLength, walkUpFor, type HouseSong, type WalkUp } from '../../utils/houseMusic';
import { cleanSinger } from '../../utils/showQueue';
import { Button, Field, Input } from '../ui';
import { FoldBody, FoldHeading } from './ShowFold';

export interface ShowWalkUpsProps {
  house: UseHouseMusic;
  /** Tonight's singers, offered where the host names one. */
  singers: readonly string[];
}

/** A list longer than this shows this many singers until the rest is asked for. */
const SHOWN_AT_FIRST = 8;
const QUERY_MAX = 120;
const SINGER_MAX = 40;

function named(song: { title: string; artist: string }): string {
  return song.artist ? `${song.title} by ${song.artist}` : song.title;
}

/** Where a walk-up song's copy stands, in words; nothing for one that is ready. */
function standing(song: WalkUp): string | null {
  if (song.status === 'ready') return null;
  if (song.status === 'failed') return song.error ?? 'It could not be fetched.';
  return song.progress > 0 ? `Getting it, ${Math.round(song.progress)}%` : 'Getting it';
}

export const ShowWalkUps: React.FC<ShowWalkUpsProps> = ({ house, singers }) => {
  const { music } = house;
  const [singer, setSinger] = useState('');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState<HouseSong[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const singerId = useId();
  const queryId = useId();
  const namesId = useId();

  const who = cleanSinger(singer);
  const typed = query.replace(/\s+/g, ' ').trim();
  const has = who ? walkUpFor(music.walkUps, who) : null;

  const find = async () => {
    if (!typed || searching) return;
    setSearching(true);
    setProblem(null);
    setNote(null);
    const result = await house.search(typed);
    setSearching(false);
    if (!result.ok) {
      setFound(null);
      setProblem(result.error);
      return;
    }
    setFound(result.songs);
    if (!result.answered) setNote('The song search is not answering. Try again in a moment.');
    else if (result.songs.length === 0) setNote('No song was found for those words.');
  };

  const change = async (key: string, act: () => Promise<{ ok: boolean; error?: string }>) => {
    if (busy) return false;
    setBusy(key);
    setProblem(null);
    const result = await act();
    setBusy(null);
    if (!result.ok) setProblem(result.error ?? 'That could not be saved.');
    return result.ok;
  };

  const pick = async (song: HouseSong) => {
    if (!who) return;
    const picked = await change(`pick:${named(song)}`, () => house.setWalkUp(who, song));
    if (!picked) return;
    setNote(`${who} walks up to ${named(song)}. The server is getting it.`);
    setFound(null);
    setQuery('');
    setSinger('');
  };

  // Taken off the list at once, and for good when the notice that offers Undo has left
  const removeSoon = useSongRemoval(house, setProblem);

  const shown = all ? music.walkUps : music.walkUps.slice(0, SHOWN_AT_FIRST);

  return (
    <section
      aria-labelledby="show-walk-ups-heading"
      data-testid="show-walk-ups"
      data-guide="show-walk-ups"
    >
      <FoldHeading
        id="show-walk-ups-heading"
        className="ks-display text-[28px] font-black text-theme-text"
        summary={music.walkUps.length > 0 ? music.walkUps.length : undefined}
      >
        Walk-up songs
      </FoldHeading>
      <FoldBody>
        <p className="text-sm text-theme-text-muted">
          The song a singer comes up to the microphone to. Pick one for a singer: when they are
          next, Call up plays it until you start their song. It stays theirs from night to night.
        </p>
        {!music.downloads ? (
          <p className="mt-2 text-sm text-theme-text">
            This server keeps no copies of songs, so it has no walk-up songs.
          </p>
        ) : (
          <>
            <form
              className="mt-3 flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void find();
              }}
            >
              <Field label="Who walks up" htmlFor={singerId}>
                <Input
                  id={singerId}
                  value={singer}
                  maxLength={SINGER_MAX}
                  autoComplete="off"
                  list={namesId}
                  placeholder="Their name, as on the queue"
                  onChange={(e) => {
                    setSinger(e.target.value);
                    setProblem(null);
                  }}
                />
              </Field>
              <datalist id={namesId}>
                {singers.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              {has && (
                <p className="text-sm text-theme-text-muted">
                  {has.singer} walks up to {named(has)} now. Another song takes its place.
                </p>
              )}
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Field label="Song to walk up to" htmlFor={queryId}>
                    <Input
                      id={queryId}
                      value={query}
                      maxLength={QUERY_MAX}
                      autoComplete="off"
                      placeholder="Title, artist or both"
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setProblem(null);
                      }}
                    />
                  </Field>
                </div>
                <Button
                  type="submit"
                  variant="secondary"
                  className="min-h-[44px]"
                  leftIcon={<Search className="h-4 w-4" aria-hidden="true" />}
                  loading={searching}
                  loadingLabel="Looking"
                  disabled={!typed}
                  aria-label="Look up a walk-up song"
                >
                  Look up
                </Button>
              </div>
            </form>
            {note && (
              <p role="status" className="mt-2 text-sm text-theme-text-muted">
                {note}
              </p>
            )}
            {found && found.length > 0 && (
              <>
                {!who && (
                  <p className="mt-2 text-sm text-theme-text">
                    Name the singer, then pick the song.
                  </p>
                )}
                <ul
                  data-testid="show-walk-ups-found"
                  aria-label="Songs found to walk up to"
                  className="mt-2 border-t border-theme-border-subtle"
                >
                  {found.map((song) => (
                    <li
                      key={`${song.title}|${song.artist}|${song.album}`}
                      className="flex items-center gap-3 border-b border-theme-border-subtle py-1"
                    >
                      <p className="min-w-0 flex-1 break-words text-sm">
                        <span className="font-semibold text-theme-text">{song.title}</span>{' '}
                        <span className="text-theme-text-muted">
                          {[song.artist, song.year, houseLength(song.duration)]
                            .filter(Boolean)
                            .join(' · ')}
                          {song.explicit ? ' · Explicit' : ''}
                        </span>
                      </p>
                      <Button
                        variant="ghost"
                        className="min-h-[44px] shrink-0"
                        loading={busy === `pick:${named(song)}`}
                        loadingLabel="Saving"
                        disabled={!who}
                        aria-label={
                          who
                            ? `Pick ${named(song)} for ${who}`
                            : `Pick ${named(song)} to walk up to`
                        }
                        onClick={() => void pick(song)}
                      >
                        Pick
                      </Button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        {problem && (
          <p role="alert" className="mt-2 text-sm text-theme-danger">
            {problem}
          </p>
        )}
        {music.walkUps.length > 0 && (
          <>
            <ul
              data-testid="show-walk-ups-list"
              aria-label="Walk-up songs"
              className="mt-3 border-t border-theme-border-subtle"
            >
              {shown.map((song) => {
                const where = standing(song);
                const up = house.walkUp?.track.id === song.id;
                const whose = `${song.singer}’s walk-up song`;
                return (
                  <li
                    key={song.id}
                    className="flex flex-wrap items-center gap-x-3 border-b border-theme-border-subtle py-1"
                  >
                    <p className="min-w-0 flex-1 basis-40 break-words text-sm">
                      <span className="font-semibold text-theme-text">{song.singer}</span>{' '}
                      <span className="text-theme-text-muted">
                        {[song.title, song.artist, houseLength(song.duration)]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      {where && (
                        <span
                          className={`block ${song.status === 'failed' ? 'text-theme-danger' : 'text-theme-text-muted'}`}
                        >
                          {where}
                        </span>
                      )}
                    </p>
                    <div className="flex min-w-0 flex-wrap items-center">
                      {song.status === 'failed' && music.downloads && (
                        <Button
                          variant="ghost"
                          className="min-h-[44px]"
                          loading={busy === `fetch:${song.id}`}
                          loadingLabel="Asking"
                          aria-label={`Try again: ${whose}`}
                          onClick={() =>
                            void change(`fetch:${song.id}`, () => house.fetchAgain(song.id))
                          }
                        >
                          Try again
                        </Button>
                      )}
                      {song.status === 'ready' &&
                        (up ? (
                          <Button
                            variant="ghost"
                            className="min-h-[44px]"
                            aria-label={`Stop ${whose}`}
                            onClick={house.stopWalkUp}
                          >
                            Stop
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            className="min-h-[44px]"
                            disabled={!house.canWalkUp}
                            aria-label={`Play ${whose}`}
                            onClick={() => house.hearWalkUp(song.id)}
                          >
                            Play
                          </Button>
                        ))}
                      {song.status === 'ready' && music.downloads && (
                        <Button
                          variant="ghost"
                          className="min-h-[44px]"
                          loading={busy === `another:${song.id}`}
                          loadingLabel="Asking"
                          aria-label={`Other version of ${whose}`}
                          onClick={() =>
                            void change(`another:${song.id}`, () => house.another(song.id))
                          }
                        >
                          Other version
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        className="min-h-[44px]"
                        aria-label={`Remove ${whose}`}
                        onClick={() =>
                          removeSoon(song.id, `${song.singer}’s walk-up song was removed`, () =>
                            house.removeWalkUp(song.id)
                          )
                        }
                      >
                        Remove
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
            {music.walkUps.length > SHOWN_AT_FIRST && (
              <Button
                variant="ghost"
                className="mt-2 min-h-[44px]"
                aria-expanded={all}
                onClick={() => setAll((showing) => !showing)}
              >
                {all
                  ? 'Show fewer walk-up songs'
                  : `Show all ${music.walkUps.length} walk-up songs`}
              </Button>
            )}
          </>
        )}
      </FoldBody>
    </section>
  );
};
