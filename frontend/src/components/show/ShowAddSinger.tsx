/**
 * A show's "Add a singer": the singer's name, who sings with them when it is a duet or a
 * group ("Singing with": names told apart by commas, `typedPartners`), then their song. A song is a karaoke video
 * found on YouTube (the typed words are searched with "karaoke" added; a pasted YouTube link
 * is taken as it is) or a song from the library. The videos are listed with what tells one
 * upload of a song from another, and each can be watched in its row before it is added
 * (`show-videos/VideoResults`). The host likes or dislikes a video there too, for the next
 * time its song is asked for. A song that neither has can be asked for: the typed words go
 * on the request list (`utils/songRequests`), for the owner to make. A video or a
 * library song the venue does not take (`utils/showBlocklist`) is marked "Do not play" and
 * can still be added: the host decides. A library song whose lyrics the server found do not
 * match the singing (another song, another version) says so, so the host knows before the
 * words go up on the big screen.
 *
 * The room's history (`utils/showHistory`) helps with regulars: the Singer field offers the
 * names of people who have sung here as one is typed, and once the name is one of theirs,
 * the songs they sang before are listed under it to add again (`ShowSungBefore`).
 *
 * Or the singer lets the wheel pick (the Roulette tab, `utils/showRoulette`): the server
 * draws a song and the singer joins the line with it untold, here as everywhere, until the
 * host spins the wheel for the room.
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Dices, ListPlus, Plus, Search } from 'lucide-react';
import { apiFetch } from '../../api';
import { ROULETTE_AWAY, drawRoulette } from '../../hooks/useShowRoulette';
import { fetchShowVideo } from '../../hooks/useShowVideos';
import type { ProjectState } from '../../types';
import { formatTime } from '../../utils/format';
import { blockedBy, doNotPlayNote, type BlockEntry } from '../../utils/showBlocklist';
import type { PastSinger, SungBefore } from '../../utils/showHistory';
import { PARTNERS_MAX, cleanSinger, typedPartners, type ShowSource } from '../../utils/showQueue';
import {
  DEFAULT_WHEEL,
  WHEEL_OPTIONS,
  WHEEL_PICKS,
  type RouletteWheel,
  type ShowRoulette,
} from '../../utils/showRoulette';
import {
  markShowVideo,
  searchProblem,
  searchShowVideos,
  videoSource,
  withMark,
  type ShowVideoMark,
  type ShowVideoResult,
} from '../../utils/showVideos';
import { cleanSongRequest } from '../../utils/songRequests';
import { youtubeVideoId } from '../../utils/youtube';
import { VideoResults } from '../show-videos/VideoResults';
import { Button, Field, Input, SegmentedControl, Spinner, Tabs } from '../ui';
import { namesakeOf, type Tonight } from '../../utils/showNamesake';
import { ShowNamesakeNote } from './ShowNamesakeNote';
import { ShowSungBefore } from './ShowSungBefore';

type SongTab = 'videos' | 'library' | 'roulette';

const TABS = [
  { id: 'videos' as const, label: 'Karaoke videos', controls: 'show-song-panel' },
  { id: 'library' as const, label: 'Library', controls: 'show-song-panel' },
  { id: 'roulette' as const, label: 'Roulette', controls: 'show-song-panel' },
];
const row = 'flex items-center gap-3 border-b border-theme-border-subtle py-2';

export interface ShowAddSingerProps {
  /** `roulette` comes with a song the wheel drew: it joins the line untold. */
  /** `partners` are who sings with them, and only passed for a duet or a group. What it
   *  answers is said under the heading: that the singer is in the queue, and where
   *  (`joinedNote`). Answering nothing says nothing here. */
  onAdd: (
    singer: string,
    source: ShowSource,
    roulette?: ShowRoulette,
    partners?: string[]
  ) => string | void;
  /** What tonight's queue already holds (`rouletteTaken`), which the wheel does not draw. */
  taken?: readonly string[];
  /** What the wheel holds: karaoke videos, the library, or both. */
  wheel?: RouletteWheel;
  /** The host picked what the wheel holds. Without it the Roulette tab only says what it
   *  holds. */
  onWheelChange?: (wheel: RouletteWheel) => void;
  /** Asks for a song that could not be found, with the singer's name when one is typed.
   *  Resolves to whether the request was taken. Without it nothing can be asked for. */
  onRequest?: (song: string, singer: string) => Promise<boolean>;
  /** The venue's do-not-play list: what matches it is marked. */
  blocked?: readonly BlockEntry[];
  /** Everybody who has sung in the room, whoever sang last first: their names are offered
   *  as one is typed. */
  singers?: readonly PastSinger[];
  /** What somebody of this name has sung here before. Without it nothing is listed. */
  sungBefore?: (name: string) => Promise<SungBefore[] | null>;
  /** Who tonight's show already has: a typed name found there is said under the field.
   *  Without it nothing is said. */
  tonight?: Tonight;
}

/** How many names the Singer field offers: the people who sang last. */
const NAMES_OFFERED = 200;
const NOBODY: readonly PastSinger[] = [];

/** The library list is read again once it is this old: songs are made during a night. */
const LIBRARY_FRESH_MS = 60_000;

const NOTHING_BLOCKED: readonly BlockEntry[] = [];
const NOTHING_TAKEN: readonly string[] = [];

export const ShowAddSinger: React.FC<ShowAddSingerProps> = ({
  onAdd,
  onRequest,
  blocked = NOTHING_BLOCKED,
  singers = NOBODY,
  sungBefore,
  taken = NOTHING_TAKEN,
  wheel = DEFAULT_WHEEL,
  onWheelChange,
  tonight,
}) => {
  const namesId = useId();
  const [singer, setSinger] = useState('');
  // Who sings with them, as typed: "Sam, Lee"
  const [withThem, setWithThem] = useState('');
  const [needsName, setNeedsName] = useState(false);
  // What the last singer added from here was told: "Dana is in the queue, after Bo". It
  // stays until the next name is typed
  const [joined, setJoined] = useState<string | null>(null);
  const [tab, setTab] = useState<SongTab>('videos');
  const [words, setWords] = useState('');
  const [videos, setVideos] = useState<ShowVideoResult[] | null>(null);
  // The words the listed videos were found with, while more of them can be asked for
  const [moreOf, setMoreOf] = useState<string | null>(null);
  const [gettingMore, setGettingMore] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [library, setLibrary] = useState<ProjectState[] | null>(null);
  const [libraryError, setLibraryError] = useState(false);
  /** Goes up to have the library looked at again; it is read only when its copy is old. */
  const [libraryLook, setLibraryLook] = useState(0);
  const libraryReadAt = useRef(0);
  const [requesting, setRequesting] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);
  const singerRef = useRef<HTMLInputElement>(null);
  const searchRun = useRef(0);
  const singerId = useId();
  const namesakeId = useId();
  const namesake = useMemo(() => (tonight ? namesakeOf(singer, tonight) : null), [singer, tonight]);
  const withId = useId();
  const wordsId = useId();

  // A clean slate for the next singer: the name, the words searched and what they found
  // (the library tab then lists every song again). A search still on its way is dropped
  const reset = useCallback(() => {
    searchRun.current += 1;
    setSinger('');
    setWithThem('');
    setNeedsName(false);
    setWords('');
    setVideos(null);
    setMoreOf(null);
    setGettingMore(false);
    setSearching(false);
    setSearchError(null);
    setDrawError(null);
    setLibraryLook((look) => look + 1);
    singerRef.current?.focus();
  }, []);

  /** The singer's name as typed, or null after asking for it. */
  const named = useCallback((): string | null => {
    const name = cleanSinger(singer);
    if (name) return name;
    setNeedsName(true);
    singerRef.current?.focus();
    return null;
  }, [singer]);

  // Told to the caller only for a duet or a group: a song sung alone is added as ever.
  // Where the singer joined is said here, beside the lists they are added from: a notice
  // floating over the page for each singer lay over the names in the queue
  const hand = useCallback(
    (name: string, source: ShowSource, roulette?: ShowRoulette) => {
      const partners = typedPartners(withThem, name);
      const said =
        partners.length > 0
          ? onAdd(name, source, roulette, partners)
          : roulette
            ? onAdd(name, source, roulette)
            : onAdd(name, source);
      setJoined(said || null);
    },
    [withThem, onAdd]
  );

  const add = useCallback(
    (source: ShowSource) => {
      const name = named();
      if (!name) return;
      hand(name, source);
      reset();
    },
    [named, hand, reset]
  );

  // The wheel picks: the server draws a song, and the singer joins the line with it untold
  const letWheelPick = useCallback(async () => {
    const name = named();
    if (!name || drawing) return;
    setDrawing(true);
    setDrawError(null);
    try {
      const draw = await drawRoulette(taken, wheel);
      hand(name, draw.source, draw.roulette);
      reset();
    } catch (err) {
      setDrawError(err instanceof Error ? err.message : ROULETTE_AWAY);
    } finally {
      setDrawing(false);
    }
  }, [named, drawing, taken, wheel, hand, reset]);

  // What would be asked for: the typed words, unless they are a link to a video
  const wanted = youtubeVideoId(words.trim()) ? '' : cleanSongRequest(words);
  const request = useCallback(async () => {
    if (!onRequest || !wanted || requesting) return;
    setRequesting(true);
    const taken = await onRequest(wanted, cleanSinger(singer));
    setRequesting(false);
    if (taken) reset();
  }, [onRequest, wanted, requesting, singer, reset]);

  const searchVideos = useCallback(async () => {
    const typed = words.trim();
    if (!typed) return;
    const run = ++searchRun.current;
    setSearching(true);
    setGettingMore(false);
    setSearchError(null);
    try {
      const pasted = youtubeVideoId(typed);
      let results: ShowVideoResult[];
      if (pasted) {
        const info = await fetchShowVideo(pasted);
        results = [
          {
            id: pasted,
            title: info?.title ?? 'YouTube video',
            artist: info?.channel ?? 'YouTube',
          },
        ];
      } else {
        results = await searchShowVideos(typed);
      }
      if (run === searchRun.current) {
        setVideos(results);
        setMoreOf(!pasted && results.length > 0 ? typed : null);
      }
    } catch (error) {
      if (run === searchRun.current) {
        setVideos(null);
        setMoreOf(null);
        setSearchError(searchProblem(error));
      }
    } finally {
      if (run === searchRun.current) setSearching(false);
    }
  }, [words]);

  // The host's like or dislike of a video. The row shows it at once and stays where it is:
  // it is the next search that lists a liked video first and a disliked one last
  const markVideo = useCallback(async (video: ShowVideoResult, mark: ShowVideoMark | null) => {
    const put = (here: ShowVideoResult['here']) =>
      setVideos(
        (listed) =>
          listed?.map((other) => (other.id === video.id ? { ...other, here } : other)) ?? listed
      );
    put(withMark(video.here, mark));
    setSearchError(null);
    try {
      put(await markShowVideo(video, mark));
    } catch {
      put(video.here ?? null);
      setSearchError('That could not be saved. Try again in a moment.');
    }
  }, []);

  // The same search, for twice as many videos: the version wanted may be further down
  const moreVideos = useCallback(async () => {
    if (!moreOf || gettingMore) return;
    const run = ++searchRun.current;
    setGettingMore(true);
    setSearchError(null);
    try {
      const results = await searchShowVideos(moreOf, true);
      if (run !== searchRun.current) return;
      setVideos(results);
      setMoreOf(null);
    } catch (error) {
      // The videos already listed stay
      if (run === searchRun.current) setSearchError(searchProblem(error));
    } finally {
      if (run === searchRun.current) setGettingMore(false);
    }
  }, [moreOf, gettingMore]);

  // The library is read when its tab is opened, and again whenever it is looked at with a
  // copy over a minute old: when the tab is opened again, the window is come back to, or a
  // singer has just been queued. A song finished during the night is then there to pick
  const onLibrary = tab === 'library';
  useEffect(() => {
    if (!onLibrary) return;
    if (Date.now() - libraryReadAt.current <= LIBRARY_FRESH_MS) return;
    let cancelled = false;
    apiFetch('/api/projects?scope=all&summary=1')
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('failed'))))
      .then((data: Record<string, ProjectState>) => {
        if (cancelled) return;
        const seen = new Set<string>();
        const songs = Object.values(data ?? {}).filter((song) => {
          if (!song?.id || song.status !== 'ready' || seen.has(song.id)) return false;
          seen.add(song.id);
          return true;
        });
        libraryReadAt.current = Date.now();
        setLibraryError(false);
        setLibrary(songs.reverse());
      })
      .catch(() => {
        // A list already in hand stays: it is tried again at the next look
        if (!cancelled) setLibraryError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [onLibrary, libraryLook]);
  useEffect(() => {
    if (!onLibrary) return;
    const look = () => setLibraryLook((n) => n + 1);
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [onLibrary]);

  const librarySongs = useMemo(() => {
    const needle = words.trim().toLowerCase();
    if (!library) return [];
    if (!needle) return library;
    return library.filter((song) =>
      `${song.title ?? ''} ${song.artist ?? ''}`.toLowerCase().includes(needle)
    );
  }, [library, words]);
  const libraryNotes = useMemo(() => {
    const notes = new Map<string, string>();
    for (const song of librarySongs) {
      const entry = blockedBy(blocked, song.title ?? '', song.artist ?? '');
      if (entry) notes.set(song.id, doNotPlayNote(entry));
    }
    return notes;
  }, [librarySongs, blocked]);
  const lyricsNotes = useMemo(() => {
    const notes = new Map<string, string>();
    for (const song of librarySongs) {
      if (libraryNotes.has(song.id) || !song.lyrics_flag) continue;
      notes.set(
        song.id,
        song.lyrics_flag === 'other_song'
          ? 'Its lyrics may belong to another song'
          : 'Its lyrics may be from another version'
      );
    }
    return notes;
  }, [librarySongs, libraryNotes]);
  const videoWarning = useCallback(
    (video: ShowVideoResult) => {
      const entry = blockedBy(blocked, video.title, video.artist);
      return entry ? doNotPlayNote(entry) : null;
    },
    [blocked]
  );

  // Offered once the song has been looked for: YouTube nearly always lists something for
  // any words, so a search that found videos may still not have found the song
  const requestLine = (lead: string) =>
    onRequest &&
    wanted && (
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 flex-1 basis-48 break-words text-sm text-theme-text-muted">
          {lead} Ask for “{wanted}” to be made for another night.
        </p>
        <Button
          variant="secondary"
          className="min-h-[44px] shrink-0"
          leftIcon={<ListPlus className="h-4 w-4" aria-hidden="true" />}
          loading={requesting}
          loadingLabel="Sending the request"
          aria-label={`Request it: the song ${wanted}`}
          onClick={() => void request()}
        >
          Request it
        </Button>
      </div>
    );

  return (
    <section
      aria-labelledby="show-add-heading"
      data-guide="show-add"
      className="flex flex-col gap-4"
    >
      <div>
        <h2
          id="show-add-heading"
          tabIndex={-1}
          className="ks-display text-[32px] font-black text-theme-text focus:outline-none"
        >
          Add a singer
        </h2>
        {/* Always there and a line tall: a status is read out when its words change, and
            the lists under it do not move under the pointer when it speaks */}
        <p
          role="status"
          data-testid="show-add-joined"
          className="min-h-[1.5rem] text-base text-theme-text"
        >
          {joined && (
            <>
              <Check
                className="mr-1.5 inline h-4 w-4 align-[-0.15em] text-theme-success"
                aria-hidden="true"
              />
              {joined}
            </>
          )}
        </p>
      </div>

      <Field
        label="Singer"
        htmlFor={singerId}
        error={needsName ? 'Type the singer’s name first.' : undefined}
      >
        <Input
          id={singerId}
          ref={singerRef}
          value={singer}
          maxLength={40}
          autoComplete="off"
          placeholder="Name"
          list={singers.length > 0 ? namesId : undefined}
          aria-describedby={namesake ? namesakeId : undefined}
          onChange={(e) => {
            setSinger(e.target.value);
            if (e.target.value.trim()) {
              setNeedsName(false);
              setJoined(null);
            }
          }}
        />
      </Field>
      {namesake && <ShowNamesakeNote id={namesakeId} found={namesake} />}
      <Field
        label="Singing with"
        htmlFor={withId}
        // The field says what to type and the line under it says when: a placeholder is gone
        // once a name is typed, and "Nobody" read as a name to put there
        hint={`Only for a duet or a group: up to ${PARTNERS_MAX} more names, with commas between them. Leave it empty for a song sung alone.`}
      >
        <Input
          id={withId}
          value={withThem}
          maxLength={140}
          autoComplete="off"
          placeholder="Sam, Lee"
          data-testid="show-add-partners"
          onChange={(e) => setWithThem(e.target.value)}
        />
      </Field>
      {singers.length > 0 && (
        <datalist id={namesId} data-testid="show-singer-names">
          {singers.slice(0, NAMES_OFFERED).map((known) => (
            <option key={known.name} value={known.name} />
          ))}
        </datalist>
      )}
      {sungBefore && (
        <ShowSungBefore
          singer={singer}
          singers={singers}
          sungBefore={sungBefore}
          onAdd={add}
          blocked={blocked}
        />
      )}

      <Tabs items={TABS} value={tab} onChange={setTab} ariaLabel="Where the song comes from" />

      <form
        role="search"
        className={tab === 'roulette' ? 'hidden' : 'flex items-end gap-2'}
        hidden={tab === 'roulette'}
        onSubmit={(e) => {
          e.preventDefault();
          if (tab === 'videos') void searchVideos();
        }}
      >
        <div className="min-w-0 flex-1">
          <Field
            label={tab === 'videos' ? 'Song, artist or a YouTube link' : 'Find in the library'}
            htmlFor={wordsId}
          >
            <Input
              id={wordsId}
              value={words}
              autoComplete="off"
              placeholder={tab === 'videos' ? 'Dancing Queen' : 'Title or artist'}
              onChange={(e) => setWords(e.target.value)}
            />
          </Field>
        </div>
        {tab === 'videos' && (
          <Button
            type="submit"
            variant="secondary"
            className="min-h-[44px]"
            leftIcon={<Search className="h-4 w-4" aria-hidden="true" />}
            loading={searching}
            loadingLabel="Searching"
            disabled={!words.trim()}
          >
            Search
          </Button>
        )}
      </form>

      <div id="show-song-panel" role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label}>
        {tab === 'roulette' ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-theme-text-muted">
              The wheel picks the song: {WHEEL_PICKS[wheel]} Nobody is told which, not even here,
              until you spin the wheel when the singer is up.
            </p>
            {onWheelChange && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {/* The group is named the same: read once */}
                <span aria-hidden="true" className="text-sm text-theme-text-muted">
                  The wheel holds
                </span>
                <SegmentedControl
                  value={wheel}
                  onChange={(picked) => {
                    setDrawError(null);
                    onWheelChange(picked);
                  }}
                  options={WHEEL_OPTIONS}
                  semantics="radio"
                  ariaLabel="The wheel holds"
                  size="sm"
                  testId="show-roulette-wheel"
                />
              </div>
            )}
            {drawError && (
              <p role="alert" className="text-sm text-theme-danger">
                {drawError}
              </p>
            )}
            <Button
              variant="secondary"
              className="min-h-[44px]"
              leftIcon={<Dices className="h-4 w-4" aria-hidden="true" />}
              loading={drawing}
              loadingLabel="Drawing a song"
              onClick={() => void letWheelPick()}
            >
              Let the wheel pick
            </Button>
          </div>
        ) : tab === 'videos' ? (
          <>
            {searchError && (
              <p role="alert" className="text-sm text-theme-danger">
                {searchError}
              </p>
            )}
            {searching && !videos && (
              <p className="flex items-center gap-2 text-sm text-theme-text-muted">
                <Spinner /> Searching YouTube
              </p>
            )}
            {videos && videos.length === 0 && (
              <p className="text-sm text-theme-text-muted">
                No videos found. Try the artist with the title.
              </p>
            )}
            {videos && videos.length > 0 && (
              <VideoResults
                testId="show-video-results"
                videos={videos}
                pickLabel="Add"
                pickIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                pickName={(video) => `Add the video ${video.title}`}
                onPick={(video) => add(videoSource(video))}
                screen="host"
                onMark={(video, mark) => void markVideo(video, mark)}
                warning={videoWarning}
                onMore={moreOf ? () => void moreVideos() : undefined}
                loadingMore={gettingMore}
              />
            )}
            {!videos && !searching && !searchError && (
              <p className="text-sm text-theme-text-muted">
                Search for the song and pick a karaoke video of it. It plays on the stage window.
                Each one can be watched here first.
              </p>
            )}
            {videos && requestLine(videos.length > 0 ? 'None of these?' : 'Not on YouTube?')}
          </>
        ) : (
          <>
            {libraryError && !library && (
              <div className="flex flex-wrap items-center gap-3">
                <p role="alert" className="text-sm text-theme-danger">
                  The library could not be read.
                </p>
                <Button
                  variant="secondary"
                  className="min-h-[44px]"
                  onClick={() => {
                    setLibraryError(false);
                    setLibraryLook((look) => look + 1);
                  }}
                >
                  Read it again
                </Button>
              </div>
            )}
            {!library && !libraryError && (
              <p className="flex items-center gap-2 text-sm text-theme-text-muted">
                <Spinner /> Reading the library
              </p>
            )}
            {library && librarySongs.length === 0 && (
              <p className="text-sm text-theme-text-muted">
                {library.length === 0
                  ? 'The library has no finished songs yet.'
                  : 'No song in the library matches.'}
              </p>
            )}
            {librarySongs.length > 0 && (
              <ul data-testid="show-library-results">
                {librarySongs.map((song) => (
                  <li key={song.id} className={row}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-theme-text">{song.title}</p>
                      <p className="truncate text-sm tabular-nums text-theme-text-muted">
                        {song.artist}
                        {song.duration ? ` · ${formatTime(song.duration)}` : ''}
                      </p>
                      {libraryNotes.has(song.id) && (
                        <p
                          data-testid="library-warning"
                          className="break-words text-sm font-semibold text-theme-warning"
                        >
                          {libraryNotes.get(song.id)}
                        </p>
                      )}
                      {lyricsNotes.has(song.id) && (
                        <p
                          data-testid="library-lyrics-note"
                          className="break-words text-sm text-theme-text-muted"
                        >
                          {lyricsNotes.get(song.id)}
                        </p>
                      )}
                    </div>
                    <Button
                      variant="secondary"
                      className="min-h-[44px] shrink-0"
                      leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
                      aria-label={`Add the song ${song.title}`}
                      onClick={() =>
                        add({
                          kind: 'library',
                          projectId: song.id,
                          title: song.title ?? 'Song',
                          artist: song.artist ?? '',
                          duration: song.duration ?? null,
                          thumbnail: song.thumbnail_url ?? null,
                        })
                      }
                    >
                      Add
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {library && librarySongs.length === 0 && requestLine('Not in the library?')}
          </>
        )}
      </div>
    </section>
  );
};
