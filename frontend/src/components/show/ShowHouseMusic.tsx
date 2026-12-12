/**
 * A show's "House music": what the room hears while nobody is singing, kept by the host.
 *
 * The switch and the volume are this screen's (`hooks/useHouseMusic` plays the music here,
 * apart from the volume of the songs people sing). The list is the room's and stays from
 * night to night: the host looks a song up by its name, adds it, and the server finds the
 * recording and keeps a copy, which takes a moment and can fail, so each song says where it
 * stands. One song can be the closing song, which waits for the credits. A long list shows
 * its first songs and the rest on request.
 *
 * The link of a Spotify playlist in place of a song's name lists that playlist's songs, to
 * add one by one or all at once. A song of the list can be played now, to hear which
 * recording was found, and given another recording when it is not the one meant.
 */

import React, { useId, useState } from 'react';
import { Search, SkipForward, Volume2 } from 'lucide-react';
import type { UseHouseMusic } from '../../hooks/useHouseMusic';
import { useSongRemoval } from '../../hooks/useSongRemoval';
import { FoldBody, FoldHeading, ShowFold, type FoldState } from './ShowFold';
import {
  houseLength,
  type HouseAddAllResult,
  type HousePlaylist,
  type HouseSong,
  type HouseTrack,
} from '../../utils/houseMusic';
import { Button, Checkbox, Field, Input, Slider, Switch } from '../ui';

export interface ShowHouseMusicProps {
  house: UseHouseMusic;
  /** The host screen folds the list and what adds to it (`ShowFold`): the switch, the
   *  volume and what is playing stay in sight, the songs open when asked for. */
  songsFold?: FoldState;
}

/** A list longer than this shows this many songs until the rest is asked for. */
const SHOWN_AT_FIRST = 8;
/** A playlist's link, with what a phone's share button puts behind it, fits. */
const QUERY_MAX = 300;

/** "Dreams by Fleetwood Mac", for a control's name. */
function named(song: { title: string; artist: string }): string {
  return song.artist ? `${song.title} by ${song.artist}` : song.title;
}

/** Where a song's copy stands, in words; nothing for one that is ready. */
function standing(track: HouseTrack): string | null {
  if (track.status === 'ready') return null;
  if (track.status === 'failed') return track.error ?? 'It could not be fetched.';
  return track.progress > 0 ? `Getting it, ${Math.round(track.progress)}%` : 'Getting it';
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** What adding a playlist did, in words. */
function addedNote(result: Extract<HouseAddAllResult, { ok: true }>): string {
  const { added, leftOut } = result;
  const left =
    leftOut > 0
      ? ` ${leftOut === 1 ? 'One was' : `${leftOut} were`} left out: the list was full, or it is too long to be a song.`
      : '';
  if (added === 0) return leftOut > 0 ? left.trim() : 'Those songs are on the list already.';
  const songs = added === 1 ? 'One song' : `${added} songs`;
  return `${songs} added. The server gets them one after another, so a long playlist takes a while.${left}`;
}

export const ShowHouseMusic: React.FC<ShowHouseMusicProps> = ({ house, songsFold }) => {
  const { music, track, sounding, held } = house;
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState<HouseSong[] | null>(null);
  const [playlist, setPlaylist] = useState<HousePlaylist | null>(null);
  const [allFound, setAllFound] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const queryId = useId();

  const typed = query.replace(/\s+/g, ' ').trim();
  const find = async () => {
    if (!typed || searching) return;
    setSearching(true);
    setProblem(null);
    setNote(null);
    const result = await house.search(typed);
    setSearching(false);
    if (!result.ok) {
      setFound(null);
      setPlaylist(null);
      setProblem(result.error);
      return;
    }
    setFound(result.songs);
    setPlaylist(result.playlist);
    setAllFound(false);
    if (!result.answered) setNote('The song search is not answering. Try again in a moment.');
    else if (result.songs.length === 0) setNote('No song was found for those words.');
  };

  /** One change at a time: each answers with the whole list. */
  const change = async (key: string, act: () => Promise<{ ok: boolean; error?: string }>) => {
    if (busy) return false;
    setBusy(key);
    setProblem(null);
    const result = await act();
    setBusy(null);
    if (!result.ok) setProblem(result.error ?? 'That could not be saved.');
    return result.ok;
  };
  const add = async (song: HouseSong) => {
    const added = await change(`add:${named(song)}`, () => house.add(song));
    if (added) {
      setFound((songs) => songs?.map((s) => (s === song ? { ...s, listed: true } : s)) ?? null);
    }
  };

  const toAdd = found?.filter((song) => !song.listed) ?? [];
  const addAll = async () => {
    if (busy || toAdd.length === 0) return;
    setBusy('all');
    setProblem(null);
    setNote(null);
    const result = await house.addAll(toAdd);
    setBusy(null);
    if (!result.ok) {
      setProblem(result.error);
      return;
    }
    const listed = (song: HouseSong) =>
      result.music.tracks.some((t) => same(t.title, song.title) && same(t.artist, song.artist));
    setFound((songs) => songs?.map((s) => (listed(s) ? { ...s, listed: true } : s)) ?? null);
    setNote(addedNote(result));
  };

  // Taken off the list at once, and for good when the notice that offers Undo has left
  const removeSoon = useSongRemoval(house, setProblem);

  const full = music.tracks.length >= music.limit;
  const shown = all ? music.tracks : music.tracks.slice(0, SHOWN_AT_FIRST);
  const foundShown = found && !allFound ? found.slice(0, SHOWN_AT_FIRST) : (found ?? []);
  const ready = music.tracks.filter((t) => t.status === 'ready').length;
  const playable = ready > 0;
  const getting = music.tracks.some((t) => t.status === 'fetching');
  /** A song of the list can be played now: the music is on and nobody has the stage. */
  const canPlay = house.on && !held && (sounding || house.due);

  let state: string;
  if (!house.on) state = 'The music is off.';
  else if (held) state = 'Press anywhere on this screen to let the music start.';
  else if (sounding && track) state = `Playing ${named(track)}.`;
  else if (!playable) {
    state =
      music.tracks.length > 0
        ? 'It starts once a song of the list is ready.'
        : 'Add a song and the music starts.';
  } else if (house.due) state = 'It comes back in a moment.';
  else state = 'It comes back when the song on stage is over.';

  return (
    <section
      aria-labelledby="show-house-music-heading"
      data-testid="show-house-music"
      data-guide="show-house-music"
    >
      <h2
        id="show-house-music-heading"
        className="ks-display text-[28px] font-black text-theme-text"
      >
        House music
        {music.tracks.length > 0 && (
          <span className="ml-2 font-theme-body text-base font-semibold normal-case tabular-nums text-theme-text-muted">
            {music.tracks.length}
          </span>
        )}
      </h2>
      <p className="text-sm text-theme-text-muted">
        What the room hears while nobody is singing: before the first singer, between singers and
        after the last. It goes down as a singer is counted in and picks up where it left off.
      </p>
      {!music.downloads ? (
        <p className="mt-2 text-sm text-theme-text">
          This server keeps no copies of songs, so it has no house music.
        </p>
      ) : (
        <>
          <Switch
            checked={house.on}
            onChange={house.setOn}
            label="Play house music"
            testId="show-house-music-on"
            className="mt-3 max-w-md"
          />
          <div className="mt-2 flex max-w-sm items-center gap-3">
            <Volume2 className="h-4 w-4 shrink-0 text-theme-text-muted" aria-hidden="true" />
            <Slider
              label="House music volume"
              testId="show-house-music-volume"
              className="min-w-0 flex-1"
              min={0}
              max={1}
              step={0.05}
              value={house.volume}
              valueText={(value) => `${Math.round(value * 100)}%`}
              onChange={house.setVolume}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <p
              role="status"
              data-testid="show-house-music-state"
              className="min-w-0 flex-1 break-words text-sm text-theme-text"
            >
              {state}
            </p>
            {sounding && track && (
              <Button
                variant="ghost"
                className="min-h-[44px] shrink-0"
                leftIcon={<SkipForward className="h-4 w-4" aria-hidden="true" />}
                onClick={house.skip}
              >
                Next song
              </Button>
            )}
          </div>
        </>
      )}
      <ShowFold fold={songsFold}>
        {(music.downloads || music.tracks.length > 0) && (
          <FoldHeading
            id="show-house-music-list-heading"
            level={3}
            className="mt-4 text-sm font-semibold text-theme-text"
            summary={songsFold && music.tracks.length > 0 ? music.tracks.length : undefined}
          >
            The list
          </FoldHeading>
        )}
        <FoldBody>
          {music.downloads && (
            <>
              <form
                className="mt-3 flex items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void find();
                }}
              >
                <div className="min-w-0 flex-1">
                  <Field label="Song for the house music" htmlFor={queryId}>
                    <Input
                      id={queryId}
                      value={query}
                      maxLength={QUERY_MAX}
                      autoComplete="off"
                      placeholder="Title, artist, or a Spotify playlist link"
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
                >
                  Look up
                </Button>
              </form>
              {note && (
                <p role="status" className="mt-2 text-sm text-theme-text-muted">
                  {note}
                </p>
              )}
              {found && found.length > 0 && playlist && (
                <div
                  data-testid="show-house-music-playlist"
                  className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1"
                >
                  <p className="min-w-0 flex-1 basis-40 break-words text-sm">
                    <span className="font-semibold text-theme-text">{playlist.name}</span>{' '}
                    <span className="tabular-nums text-theme-text-muted">
                      {found.length === 1 ? '1 song' : `${found.length} songs`}
                    </span>
                    {playlist.more && (
                      <span className="block text-theme-text-muted">
                        Spotify shows only the first {found.length} songs of a playlist.
                      </span>
                    )}
                  </p>
                  <Button
                    variant="secondary"
                    className="min-h-[44px] shrink-0"
                    loading={busy === 'all'}
                    loadingLabel="Adding"
                    disabled={toAdd.length === 0 || full}
                    onClick={() => void addAll()}
                  >
                    {toAdd.length === 0
                      ? 'All on the list'
                      : toAdd.length === 1
                        ? 'Add the 1 song'
                        : `Add all ${toAdd.length} songs`}
                  </Button>
                </div>
              )}
              {found && found.length > 0 && (
                <ul
                  data-testid="show-house-music-found"
                  aria-label="Songs found"
                  className="mt-2 border-t border-theme-border-subtle"
                >
                  {foundShown.map((song) => (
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
                      {song.listed ? (
                        <p className="shrink-0 py-3 text-sm text-theme-text-muted">On the list</p>
                      ) : (
                        <Button
                          variant="ghost"
                          className="min-h-[44px] shrink-0"
                          loading={busy === `add:${named(song)}`}
                          loadingLabel="Adding"
                          disabled={full}
                          aria-label={`Add ${named(song)}`}
                          onClick={() => void add(song)}
                        >
                          Add
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {found && found.length > SHOWN_AT_FIRST && (
                <Button
                  variant="ghost"
                  className="mt-2 min-h-[44px]"
                  aria-expanded={allFound}
                  onClick={() => setAllFound((showing) => !showing)}
                >
                  {allFound ? 'Show fewer songs found' : `Show all ${found.length} songs found`}
                </Button>
              )}
              {full && (
                <p className="mt-2 text-sm text-theme-text-muted">
                  The list holds {music.limit} songs, which is as many as it takes.
                </p>
              )}
            </>
          )}
          {problem && (
            <p role="alert" className="mt-2 text-sm text-theme-danger">
              {problem}
            </p>
          )}
          {music.tracks.length > 0 && (
            <>
              <p className="mt-3 text-sm text-theme-text-muted">
                The closing song waits for the credits and plays when they roll. Play lets you hear
                a song now. Other version looks for another recording when the one found is not the
                one you meant.
              </p>
              {getting && (
                <p
                  data-testid="show-house-music-progress"
                  className="text-sm tabular-nums text-theme-text"
                >
                  Getting the songs: {ready} of {music.tracks.length} are ready.
                </p>
              )}
              <ul
                data-testid="show-house-music-list"
                aria-label="House music"
                className="mt-2 border-t border-theme-border-subtle"
              >
                {shown.map((song) => {
                  const where = standing(song);
                  const closing = music.closing === song.id;
                  return (
                    <li
                      key={song.id}
                      className="flex flex-wrap items-center gap-x-3 border-b border-theme-border-subtle py-1"
                    >
                      <p className="min-w-0 flex-1 basis-40 break-words text-sm">
                        <span className="font-semibold text-theme-text">{song.title}</span>{' '}
                        <span className="text-theme-text-muted">
                          {[song.artist, houseLength(song.duration)].filter(Boolean).join(' · ')}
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
                            aria-label={`Try again: ${named(song)}`}
                            onClick={() =>
                              void change(`fetch:${song.id}`, () => house.fetchAgain(song.id))
                            }
                          >
                            Try again
                          </Button>
                        )}
                        {song.status === 'ready' && (
                          <>
                            <Button
                              variant="ghost"
                              className="min-h-[44px]"
                              disabled={!canPlay}
                              aria-label={`Play ${named(song)}`}
                              onClick={() => house.playNow(song.id)}
                            >
                              Play
                            </Button>
                            {music.downloads && (
                              <Button
                                variant="ghost"
                                className="min-h-[44px]"
                                loading={busy === `another:${song.id}`}
                                loadingLabel="Asking"
                                aria-label={`Other version of ${named(song)}`}
                                onClick={() =>
                                  void change(`another:${song.id}`, () => house.another(song.id))
                                }
                              >
                                Other version
                              </Button>
                            )}
                          </>
                        )}
                        <Checkbox
                          checked={closing}
                          disabled={busy !== null}
                          wrapperClassName="mr-2 items-center"
                          label={
                            <>
                              Closing song <span className="sr-only">is {named(song)}</span>
                            </>
                          }
                          onChange={(checked) =>
                            void change(`closing:${song.id}`, () =>
                              house.setClosing(checked ? song.id : null)
                            )
                          }
                        />
                        <Button
                          variant="ghost"
                          className="min-h-[44px]"
                          aria-label={`Remove ${named(song)}`}
                          onClick={() =>
                            removeSoon(song.id, `${song.title} is off the house music`, () =>
                              house.remove(song.id)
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
              {music.tracks.length > SHOWN_AT_FIRST && (
                <Button
                  variant="ghost"
                  className="mt-2 min-h-[44px]"
                  aria-expanded={all}
                  onClick={() => setAll((showing) => !showing)}
                >
                  {all ? 'Show fewer songs' : `Show all ${music.tracks.length} songs`}
                </Button>
              )}
            </>
          )}
        </FoldBody>
      </ShowFold>
    </section>
  );
};
