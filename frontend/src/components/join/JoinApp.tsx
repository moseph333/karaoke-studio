/**
 * What a guest's phone opens from the venue's QR (`/?join=CODE`): signing up for a song.
 *
 * It stands in for the app, like a show's host screen does: there is no studio here and no
 * sign-in, only the venue's code. The guest types their name, finds their song among the
 * karaoke videos on YouTube (listed as the host screen lists them, each to be watched on the
 * phone before it is picked: `show-videos/VideoResults`) or the songs the venue has made,
 * and signs up. The sign-up goes
 * to the host, who adds it to the line (where the venue uses tickets, when the singer hands
 * theirs over); the page then shows the line and this phone's place in it, and keeps it up
 * to date, with roughly how long the wait is. A song of their own can be taken back, moved
 * one place back behind the next singer, or changed for another in the place it holds
 * (`JoinYourSongs`): the page's own search then picks the new song, and the sign-up keeps
 * its place. A song no video
 * search finds can be asked for, for another night (`JoinAskForSong`). What the venue does
 * not take (its do-not-play list) is not offered: a search that ran into it says so.
 * Before anything is searched for, the page offers the songs this phone sang here before
 * and the ones the room sings most (`JoinSungHere`), each picked with one press.
 * Once they have sung, the page draws their setlist, tonight's songs as a picture to keep
 * or share (`JoinSetlist`); it stays on the page after the host has closed sign-up.
 * When their song is the next one, the head of the page says so and the phone buzzes
 * (`JoinYourTurn`). While somebody else sings, a bar at the foot of the page cheers them on:
 * shapes to tap, which float up the stage window (`JoinCheer`). Under "Singing now" a guest
 * loves the song somebody else is singing (`JoinLove`), and finds it again later among the
 * songs their phone loved (`JoinLoved`); a singer's own phone shows how many people loved
 * their song, never who.
 *
 * The name is remembered on the phone for next time. The phone is told apart from others by
 * a random name of its own, which says nothing about it or its owner.
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { Button, Checkbox, Field, Input, Tabs } from '../ui';
import { Spinner } from '../ui/Spinner';
import { formatTime } from '../../utils/format';
import { useGuestPageRefresh } from '../../hooks/useGuestPageRefresh';
import { VideoResults } from '../show-videos/VideoResults';
import { JoinAskForSong } from './JoinAskForSong';
import { JoinCheer } from './JoinCheer';
import { JoinLove } from './JoinLove';
import { JoinLoved } from './JoinLoved';
import { JoinNameTaken, NAME_TAKEN_ID } from './JoinNameTaken';
import { JoinNotOpen } from './JoinNotOpen';
import { JoinSetlist } from './JoinSetlist';
import { JoinSungHere } from './JoinSungHere';
import { JoinYourSongs, YOURS_HEADING_ID } from './JoinYourSongs';
import { JoinYourTurn } from './JoinYourTurn';
import { FeedbackButton } from '../feedback/FeedbackButton';
import {
  JoinError,
  NameTakenError,
  NOTHING_SUNG_HERE,
  askForSong,
  changeSong,
  goLater,
  goneWords,
  joinDevice,
  keepLine,
  keptLine,
  lineReadAt,
  loadJoinName,
  loveSong,
  nameTakenQuestion,
  readLine,
  readSongs,
  readSungHere,
  saveJoinName,
  searchVideos,
  sendCheers,
  signUp,
  signUpRequest,
  takeBack,
  type GuestSong,
  type GuestVideo,
  type ShowLine,
  type SungHere,
} from '../../utils/showJoin';
import { minutesLeft } from '../../utils/showNight';
import { notTakenNote, type BlockedNote } from '../../utils/showBlocklist';
import { PARTNERS_MAX, typedPartners, type ShowSource } from '../../utils/showQueue';
import { showTheme } from '../../utils/showThemes';
import { useShowThemeOnPage } from '../../hooks/useShowThemeOnPage';
import { ThemeBulbs } from '../show-theme/ThemeBulbs';
import { videoSource } from '../../utils/showVideos';
import type { Cheers } from '../../utils/showCheers';
import { cn } from '../../utils/cn';

/** How often the line is read again while the page is looked at. */
export const LINE_POLL_MS = 6000;
/** And while the host screen has yet to do what this phone asked of a song in the line
 *  (take it off, change it, move it back): it does within seconds. */
export const LEAVING_POLL_MS = 2000;
const NAME_MAX = 40;

type SongTab = 'videos' | 'songs';
const TABS: Array<{ id: SongTab; label: string }> = [
  { id: 'videos', label: 'Karaoke videos' },
  // Not "made here": a guest has no way to know that a venue makes songs
  { id: 'songs', label: 'The venue’s songs' },
];

// The night's host screen is closed, asleep or not opened yet: a sign-up is still taken
const HOST_AWAY =
  'The host’s screen is not running right now. A song you sign up for is kept, and joins the line when the host is back.';
// To a phone with a song in the line: closing sign-up takes nobody off it
const CLOSED_WITH_SONGS =
  'The host has closed sign-up, and this page stopped following the line when they did. Songs in the line stay in it: listen for your name.';
// The same to a page opened after sign-up closed, which shows the line it kept from its
// last look
const closedSince = (at: number): string =>
  `The host has closed sign-up, so this page cannot follow the line. This is the line as this phone last read it, at ${lineReadAt(at)}. Songs in the line stay in it: listen for your name.`;

const SONG_HEADING_ID = 'join-song-heading';
const TOOK_BACK_ID = 'join-took-back-said';
const CHANGED_ID = 'join-changed-said';

/** What a search found, said aloud: how many videos, and what the venue does not take. */
function searchSaid(words: string, found: number, blocked: BlockedNote[]): string {
  const notes = blocked.map(notTakenNote).join(' ');
  const videos =
    found === 0
      ? blocked.length > 0
        ? 'Pick another song.'
        : `No karaoke video was found for “${words}”.`
      : `${found} karaoke ${found === 1 ? 'video' : 'videos'} found for “${words}”.`;
  return notes ? `${notes} ${videos}` : videos;
}

export interface JoinAppProps {
  code: string;
}

export const JoinApp: React.FC<JoinAppProps> = ({ code }) => {
  const device = useMemo(joinDevice, []);
  const [line, setLine] = useState<ShowLine | null>(null);
  const [ended, setEnded] = useState(false);
  // When the line shown was read, where it is one the phone kept: the page was opened
  // after sign-up closed, and has never been answered by the venue
  const [keptAt, setKeptAt] = useState<number | null>(null);
  const [away, setAway] = useState(false);
  const [name, setName] = useState(loadJoinName);
  // Who sings the next song with them, as typed: "Sam, Lee"
  const [withThem, setWithThem] = useState('');
  // On a first-timers night: whether this is their first time singing here
  const [firstTime, setFirstTime] = useState(false);
  const [tab, setTab] = useState<SongTab>('videos');
  const [words, setWords] = useState('');
  const [videos, setVideos] = useState<GuestVideo[] | null>(null);
  // What of the venue's do-not-play list the search ran into: videos of it are left out
  const [notTaken, setNotTaken] = useState<BlockedNote[]>([]);
  // The words the videos shown were found with: what "Ask for it" asks for
  const [searched, setSearched] = useState('');
  // Whether more videos of those words can still be asked for
  const [canMore, setCanMore] = useState(false);
  const [gettingMore, setGettingMore] = useState(false);
  const [songs, setSongs] = useState<GuestSong[] | null>(null);
  // What this phone sang here before, and what the room sings most
  const [sungHere, setSungHere] = useState<SungHere>(NOTHING_SUNG_HERE);
  const [searching, setSearching] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The name the venue says somebody is already singing under, asked about until answered
  const [nameTaken, setNameTaken] = useState<string | null>(null);
  // Under the name field after "Change my name": the way to tell the two apart
  const [nameHint, setNameHint] = useState<string | null>(null);
  const [picked, setPicked] = useState<ShowSource | null>(null);
  // The picked song's sign-up, named once: every try at it is the same sign-up to the venue
  const request = useRef('');
  // The song was picked before a name was typed: the confirm asks for the name, and says
  // so once it is pressed without one
  const [nameInConfirm, setNameInConfirm] = useState(false);
  const [nameMissing, setNameMissing] = useState(false);
  const [sending, setSending] = useState(false);
  // Shown until another song is looked for: the sign-up went through
  const [signedUp, setSignedUp] = useState<string | null>(null);
  // The song this phone took back last
  const [tookBack, setTookBack] = useState<string | null>(null);
  // The song of this phone's own that another is being picked for, and the song the last
  // one was changed to
  const [changing, setChanging] = useState<{ id: string; title: string } | null>(null);
  const [changedTo, setChangedTo] = useState<string | null>(null);
  // An updated server: the page loads again by itself when it is next looked at, unless
  // the guest is in the middle of picking a song
  useGuestPageRefresh(
    words.trim() !== '' || picked !== null || changing !== null || sending || searching
  );
  const songHeading = useRef<HTMLHeadingElement>(null);
  // What the page says aloud of a press's result or of the guest's turn: one live region
  // that is always there, since one that arrives with its words is often not read out
  const [said, setSaid] = useState('');
  // Where the focus goes after a press that took its own button away
  const [landing, setLanding] = useState<{
    id: string;
    block: ScrollLogicalPosition;
    press: number;
  } | null>(null);
  const land = useCallback(
    (id: string, block: ScrollLogicalPosition = 'start') =>
      setLanding((was) => ({ id, block, press: (was?.press ?? 0) + 1 })),
    []
  );
  useEffect(() => {
    if (!landing) return;
    const place = document.getElementById(landing.id);
    place?.scrollIntoView?.({ block: landing.block });
    place?.focus({ preventScroll: true });
  }, [landing]);
  const nameId = useId();
  const withId = useId();
  const wordsId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  // The guest has been asked to change their name once already for this song
  const changedName = useRef(false);

  const answered = useRef(false);
  const refresh = useCallback(async () => {
    try {
      setLine(await readLine(code, device));
      answered.current = true;
      setKeptAt(null);
      setEnded(false);
      setAway(false);
    } catch (err) {
      if (err instanceof JoinError && err.ended) {
        setEnded(true);
        // Opened (or loaded again) after the host closed sign-up: the venue tells this
        // page nothing, so a singer still waiting is shown the line their phone kept
        const kept = answered.current ? null : keptLine(code);
        if (kept) {
          setLine(kept.line);
          setKeptAt(kept.at);
        }
      } else setAway(true);
    }
  }, [code, device]);
  // Every line the venue answers with is kept, for a page opened after sign-up has closed
  useEffect(() => {
    if (line && keptAt === null) keepLine(code, line);
  }, [code, line, keptAt]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, LINE_POLL_MS);
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  // Read once: what was sung before tonight does not change while the page is open, and
  // the page does without it where the venue's server cannot say
  useEffect(() => {
    let wanted = true;
    readSungHere(code, device).then(
      (sung) => wanted && setSungHere(sung),
      () => undefined
    );
    return () => {
      wanted = false;
    };
  }, [code, device]);

  const settling = line
    ? line.waiting.some(
        (entry) => entry.yours && (entry.leaving || entry.changing !== undefined || entry.later)
      )
    : false;
  useEffect(() => {
    if (!settling) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, LEAVING_POLL_MS);
    return () => clearInterval(timer);
  }, [settling, refresh]);

  // The song another was being picked for is no longer this phone's to change (it is on,
  // was sung, or was taken off the line): the page goes back to signing up
  const changingId = changing?.id;
  const stillTheirs =
    !line ||
    !changingId ||
    line.pending.some((entry) => entry.id === changingId) ||
    line.waiting.some((entry) => entry.id === changingId && !entry.leaving);
  useEffect(() => {
    if (stillTheirs) return;
    setChanging(null);
    setPicked(null);
  }, [stillTheirs]);

  // Picking another song happens further down the page than the song it is for
  useEffect(() => {
    if (!changingId) return;
    songHeading.current?.scrollIntoView?.({ block: 'start' });
    songHeading.current?.focus({ preventScroll: true });
  }, [changingId]);

  const title = line?.title ?? 'Karaoke night';
  // The page wears the night's theme, as the host screen and the stage's cards do
  const worn = showTheme(line?.theme);
  useShowThemeOnPage(line?.theme);
  useEffect(() => {
    document.title = `Sign up · ${title}`;
  }, [title]);

  // The venue's own songs, read once the guest looks at them
  useEffect(() => {
    if (tab !== 'songs' || songs !== null) return;
    let wanted = true;
    readSongs(code).then(
      (list) => wanted && setSongs(list),
      () => wanted && setSongs([])
    );
    return () => {
      wanted = false;
    };
  }, [tab, songs, code]);

  const search = async () => {
    const typed = words.trim();
    if (typed.length < 2 || searching) return;
    setSearching(true);
    setProblem(null);
    try {
      const found = await searchVideos(code, device, typed);
      setVideos(found.videos);
      setNotTaken(found.blocked);
      setSearched(typed);
      setCanMore(found.videos.length > 0);
      setSaid(searchSaid(typed, found.videos.length, found.blocked));
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'The search did not answer. Try again.');
    } finally {
      setSearching(false);
    }
  };

  // The same search, for twice as many videos: the version wanted may be further down
  const moreVideos = async () => {
    if (!searched || gettingMore || searching) return;
    setGettingMore(true);
    setProblem(null);
    try {
      const found = await searchVideos(code, device, searched, true);
      setVideos(found.videos);
      setNotTaken(found.blocked);
      setCanMore(false);
      setSaid(`${found.videos.length} karaoke videos are listed now.`);
    } catch (err) {
      // The videos already listed stay
      setProblem(err instanceof Error ? err.message : 'The search did not answer. Try again.');
    } finally {
      setGettingMore(false);
    }
  };

  const cleanName = name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  const pick = (source: ShowSource) => {
    setProblem(null);
    setNameTaken(null);
    setSignedUp(null);
    setTookBack(null);
    setChangedTo(null);
    // The pick is kept whether or not there is a name yet: the confirm asks for one. A song
    // that is changed keeps the name it was signed up under
    setNameInConfirm(!changing && !cleanName);
    setNameMissing(false);
    request.current = signUpRequest();
    changedName.current = false;
    setPicked(source);
  };

  const send = async (same = false) => {
    if (!picked || sending) return;
    if (!changing && !cleanName) {
      setNameMissing(true);
      nameRef.current?.focus();
      return;
    }
    setSending(true);
    setProblem(null);
    // The question stays, its button switched off, while "That’s me" is on its way
    if (!same) setNameTaken(null);
    try {
      if (changing) {
        setLine(await changeSong(code, device, changing.id, picked));
        setChangedTo(picked.title);
        setChanging(null);
        setSaid(`You changed your song to “${picked.title}”. You keep your place.`);
        land(CHANGED_ID);
      } else {
        saveJoinName(cleanName);
        setLine(
          await signUp(
            code,
            device,
            cleanName,
            picked,
            typedPartners(withThem, cleanName),
            Boolean(line?.firstTimers) && firstTime,
            request.current,
            same
          )
        );
        setNameHint(null);
        changedName.current = false;
        setSignedUp(picked.title);
        setSaid(
          `You are signed up for “${picked.title}”. ${
            line?.held === false
              ? 'You will be in the line in a moment.'
              : 'Now tell the host, who adds you to the line.'
          }`
        );
        land(YOURS_HEADING_ID);
        // The next song is their own until they say otherwise, and no longer their first
        setWithThem('');
        setFirstTime(false);
      }
      setNameTaken(null);
      setTookBack(null);
      setPicked(null);
      setVideos(null);
      setNotTaken([]);
      setWords('');
    } catch (err) {
      if (err instanceof NameTakenError) {
        setNameTaken(err.name);
        setSaid(nameTakenQuestion(err.name));
        // The keyboard may cover the question: it is brought into view and takes the focus
        land(NAME_TAKEN_ID, 'nearest');
      } else {
        setNameTaken(null);
        setProblem(err instanceof Error ? err.message : 'That did not go through. Try again.');
      }
      if (err instanceof JoinError && err.ended) setEnded(true);
      // The line may have moved on under a song that was being changed: read it
      else if (changing) void refresh();
    } finally {
      setSending(false);
    }
  };

  // The name is asked for where the song was picked: in the confirm, with the keyboard up
  const confirmAsksName = picked !== null && nameInConfirm && !changing;
  // The confirm takes the place of a list that may have been scrolled a long way down, so
  // it can come up above the screen: it is brought into view, and the focus goes to what
  // it says (or to the name it asks for), not back to the top of the page
  const confirm = useRef<HTMLFormElement>(null);
  const confirmSays = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!picked) return;
    confirm.current?.scrollIntoView?.({ block: 'nearest' });
    (confirmAsksName ? nameRef.current : confirmSays.current)?.focus({ preventScroll: true });
  }, [picked, confirmAsksName]);

  const startChange = (song: { id: string; title: string }) => {
    setChanging(song);
    setPicked(null);
    setNameTaken(null);
    setProblem(null);
    setSignedUp(null);
    setTookBack(null);
    setChangedTo(null);
  };

  const letNextGoFirst = async (song: { id: string }) => {
    try {
      setLine(await goLater(code, device, song.id));
    } catch (err) {
      void refresh();
      throw err;
    }
  };

  const takeSongBack = async (song: { id: string; title: string }) => {
    try {
      setLine(await takeBack(code, device, song.id));
      setSignedUp(null);
      setChangedTo(null);
      setTookBack(song.title);
      setSaid(`You took “${song.title}” back.`);
      land(TOOK_BACK_ID);
    } catch (err) {
      // The line may have moved on (the song was sung, or the host took it off): read it
      void refresh();
      throw err;
    }
  };

  // How far the night has got: the setlist and the loved songs are read again when it moves
  const stage = line ? `${line.sung}|${line.now?.singer ?? ''}|${line.now?.title ?? ''}` : null;
  // This phone's own song is the one on stage
  const onStage = !ended && line?.now?.yours === true;
  // Somebody else is singing and the host screen shows cheers: the bar at the foot is up.
  // Nobody is asked to cheer for themselves
  const cheering = !ended && line?.now && line.cheers && !onStage ? line.now.singer : null;
  // A sign-up is no longer news once its song is on: the heading that said so would stand
  // over an empty list, and come back when the song was over
  useEffect(() => {
    if (onStage) setSignedUp(null);
  }, [onStage]);
  const cheer = useCallback((cheers: Cheers) => sendCheers(code, device, cheers), [code, device]);
  const love = useCallback(
    async (loved: boolean) => {
      try {
        setLine(await loveSong(code, device, loved));
      } catch (err) {
        // The song may have ended meanwhile: the line shows what is on now
        void refresh();
        throw err;
      }
    },
    [code, device, refresh]
  );

  // A song being taken off the line is still shown, and no longer counts as waiting
  const own = line ? line.waiting.filter((entry) => entry.yours) : [];
  const mine = line ? own.filter((entry) => !entry.leaving).length + line.pending.length : 0;
  const shown = line ? own.length + line.pending.length : 0;
  // No host screen is running: said on the second look in a row that says so. One look may
  // fall in the seconds after the venue's server restarted, before the host screen spoke
  const [hostAway, setHostAway] = useState(false);
  const awayLooks = useRef(0);
  useEffect(() => {
    if (!line) return;
    awayLooks.current = line.hostAway ? awayLooks.current + 1 : 0;
    const away = awayLooks.current >= 2;
    setHostAway((was) => {
      if (away && !was) setSaid(HOST_AWAY);
      return away;
    });
  }, [line]);

  // Songs of this phone's the host did not keep: said aloud once each, as they are heard of
  const gone = useMemo(() => line?.gone ?? [], [line]);
  const goneSaid = useRef(new Set<string>());
  useEffect(() => {
    const fresh = gone.filter((song) => !goneSaid.current.has(`${song.why}:${song.title}`));
    if (fresh.length === 0) return;
    fresh.forEach((song) => goneSaid.current.add(`${song.why}:${song.title}`));
    setSaid(fresh.map(goneWords).join(' '));
  }, [gone]);
  // A sign-up is no longer news once none of this phone's songs is left (the host turned
  // it away or took it off the line, or a new night began): "You are signed up" would stand
  // over an empty list, as if the sign-up still stood
  const hadSongs = useRef(false);
  useEffect(() => {
    if (shown > 0) hadSongs.current = true;
    else if (hadSongs.current) {
      hadSongs.current = false;
      setSignedUp(null);
    }
  }, [shown]);
  const atLimit = line ? mine >= line.limit : false;
  // Last call: no new songs once it has passed; a song in the line can still be changed
  const lastCallOver = line?.lastCall === 0;
  const lastCallLeft = line && line.lastCall ? line.lastCall : null;
  const typedSongs = words.trim().toLowerCase();
  const shownSongs = (songs ?? []).filter(
    (song) =>
      !typedSongs ||
      song.title.toLowerCase().includes(typedSongs) ||
      song.artist.toLowerCase().includes(typedSongs)
  );
  const notTakenLine = notTaken.length > 0 && (
    <p data-testid="join-not-taken" className="pb-2 text-base text-theme-text">
      {notTaken.map(notTakenNote).join(' ')}{' '}
      <span className="text-theme-text-muted">
        {videos && videos.length > 0 ? 'These are other songs.' : 'Pick another song.'}
      </span>
    </p>
  );

  // Above the song while there is none picked, and in the confirm of a song that was
  // picked before a name was typed
  const nameField = (
    <Field
      label="Your name"
      htmlFor={nameId}
      hint={nameHint ?? undefined}
      error={nameMissing && !cleanName ? 'Type your name, so the host can call you.' : undefined}
    >
      <Input
        id={nameId}
        ref={nameRef}
        value={name}
        maxLength={NAME_MAX}
        autoComplete="given-name"
        placeholder="What the host calls you"
        onChange={(e) => {
          setName(e.target.value);
          setNameTaken(null);
        }}
      />
    </Field>
  );

  // The line as last read: who is on, and who is waiting in order
  const lineSection = (heading: string) =>
    line && (
      <section aria-labelledby="join-line-heading" className="space-y-2">
        <h2 id="join-line-heading" className="ks-display text-[28px] font-black">
          {heading}
        </h2>
        {line.now && (
          <p className="text-base text-theme-text" data-testid="join-now">
            <span className="text-theme-text-muted">Singing now: </span>
            <span className="font-semibold">{line.now.singer}</span>
            <span className="text-theme-text-muted"> · {line.now.title}</span>
            {line.now.yours && <span className="font-semibold text-theme-accent"> · You</span>}
          </p>
        )}
        {line.now && !ended && <JoinLove now={line.now} onLove={love} />}
        {line.waiting.length === 0 ? (
          <p className="text-sm text-theme-text-muted">Nobody is waiting.</p>
        ) : (
          <ol className="border-t border-theme-border-subtle" data-testid="join-line">
            {line.waiting.map((entry, index) => (
              <li
                key={index}
                aria-current={entry.yours ? 'true' : undefined}
                className="flex items-baseline gap-3 border-b border-theme-border-subtle py-2"
              >
                <span className="ks-display w-8 shrink-0 text-[22px] tabular-nums text-theme-text-muted">
                  {index + 1}
                </span>
                <p className="min-w-0 flex-1">
                  <span
                    className={entry.yours ? 'font-semibold text-theme-accent' : 'font-semibold'}
                  >
                    {entry.singer}
                  </span>
                  <span className="text-theme-text-muted"> · {entry.title}</span>
                  {entry.hold && <span className="text-theme-warning"> · On hold</span>}
                </p>
                {entry.yours && (
                  <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-theme-accent">
                    <Check className="h-4 w-4" aria-hidden="true" />
                    You
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>
    );

  return (
    <main
      className={cn(
        'mx-auto flex min-h-screen w-full max-w-xl flex-col gap-8 bg-theme-bg px-4 pt-[calc(1.25rem+env(safe-area-inset-top,0px))] font-theme-body text-theme-text',
        // The cheer bar is pinned over the foot of the page: the page ends above it
        cheering
          ? 'pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))]'
          : 'pb-[calc(2rem+env(safe-area-inset-bottom,0px))]'
      )}
    >
      <header className="border-b-2 border-theme-border pb-4">
        {worn && <ThemeBulbs theme={worn} className="pb-4" />}
        <p className="text-sm font-semibold text-theme-text-muted">Sign up to sing</p>
        <h1 className="ks-display text-balance text-[44px] font-black leading-[0.9] text-theme-text">
          {title}
        </h1>
      </header>

      <p role="status" aria-live="polite" data-testid="join-said" className="sr-only">
        {said}
      </p>

      {ended && line && shown > 0 ? (
        // The code opens nothing now, so the page cannot ask how the line stands. A phone
        // with a song in it is shown what the page last read, with nothing to press: its
        // singer is waiting for their name, and has not been taken off
        <>
          <p role="alert" data-testid="join-ended" className="text-lg text-theme-text">
            {keptAt === null ? CLOSED_WITH_SONGS : closedSince(keptAt)}
          </p>
          <JoinYourSongs
            line={line}
            justSignedUp={false}
            closed
            asOf={keptAt === null ? undefined : 'when this phone last read the line'}
            onTakeBack={takeSongBack}
          />
          {lineSection(
            keptAt === null ? 'The line when sign-up closed' : 'The line as this phone last read it'
          )}
        </>
      ) : ended ? (
        <JoinNotOpen code={code} />
      ) : (
        <>
          {away && (
            <p role="status" className="text-sm font-semibold text-theme-warning">
              Cannot reach the venue’s server. This page tries again by itself.
            </p>
          )}

          {hostAway && (
            // A sign-up made now waits for a host who is not there: said before it is made
            <p data-testid="join-host-away" className="text-lg text-theme-warning">
              {HOST_AWAY}
            </p>
          )}

          <JoinYourTurn line={line} onTurn={setSaid} />

          {tookBack && (
            <p
              id={TOOK_BACK_ID}
              tabIndex={-1}
              data-testid="join-took-back"
              className="scroll-mt-4 text-lg text-theme-text outline-none"
            >
              You took “{tookBack}” back.
            </p>
          )}

          {gone.length > 0 && (
            // A song that only vanished read as a fault of the page, and its singer waited
            // for a turn that was not coming. Heard through `join-said`, like every result
            <ul data-testid="join-gone" className="space-y-1">
              {gone.map((song) => (
                <li key={`${song.why}:${song.title}`} className="text-lg text-theme-warning">
                  {goneWords(song)}
                </li>
              ))}
            </ul>
          )}

          {changedTo && (
            <p
              id={CHANGED_ID}
              tabIndex={-1}
              data-testid="join-changed"
              className="scroll-mt-4 text-lg text-theme-text outline-none"
            >
              You changed your song to “{changedTo}”. You keep your place.
            </p>
          )}

          {((signedUp && !onStage) || shown > 0) && line && (
            <JoinYourSongs
              line={line}
              justSignedUp={Boolean(signedUp)}
              onTakeBack={takeSongBack}
              onChangeSong={startChange}
              onGoLater={letNextGoFirst}
            />
          )}

          <section aria-labelledby={SONG_HEADING_ID} className="space-y-4">
            <h2
              id={SONG_HEADING_ID}
              ref={songHeading}
              tabIndex={-1}
              className="ks-display scroll-mt-4 text-[28px] font-black outline-none"
            >
              {changing ? 'Change your song' : mine > 0 ? 'Another song' : 'Your song'}
            </h2>
            {changing && (
              <div className="space-y-1" data-testid="join-change-song">
                <p className="text-base text-theme-text">
                  Pick the song to sing instead of “{changing.title}”. You keep your place in the
                  line.
                </p>
                <Button
                  variant="ghost"
                  className="-ml-3 min-h-[44px]"
                  onClick={() => {
                    setChanging(null);
                    setPicked(null);
                    setProblem(null);
                    land(SONG_HEADING_ID);
                  }}
                >
                  Keep my song
                </Button>
              </div>
            )}
            {line && !changing && !lastCallOver && mine === 0 && (
              // Said before anything is typed: what signing up leads to at this venue
              <p className="text-base text-theme-text-muted" data-testid="join-how">
                {line.held
                  ? 'Type your name, pick a song and sign up. Then tell the host, who adds you to the line. This page shows your place in it.'
                  : 'Type your name, pick a song and sign up. You are in the line straight away, and this page shows your place in it.'}
              </p>
            )}
            {lastCallOver && !changing ? (
              <p className="text-base text-theme-text" data-testid="join-last-call-over">
                Last call has passed: the host is not taking more songs tonight. The songs already
                in the line will be sung.
              </p>
            ) : atLimit && !changing ? (
              <p className="text-base text-theme-text-muted" data-testid="join-limit">
                You have {line?.limit === 1 ? '1 song' : `${line?.limit} songs`} waiting, which is
                as many as one phone can have. Sign up for another once you have sung one.
              </p>
            ) : (
              <>
                {lastCallLeft !== null && !changing && (
                  <p
                    role="status"
                    className="text-base font-semibold text-theme-warning"
                    data-testid="join-last-call"
                  >
                    Last call: the host takes new songs for {minutesLeft(lastCallLeft)} more.
                  </p>
                )}
                {!changing && !confirmAsksName && nameField}
                {!changing && (
                  <Field
                    label="Singing with"
                    htmlFor={withId}
                    hint={`Only for a duet or a group: up to ${PARTNERS_MAX} more names, with commas between them. Leave it empty to sing alone.`}
                  >
                    <Input
                      id={withId}
                      value={withThem}
                      maxLength={140}
                      autoComplete="off"
                      placeholder="Sam, Lee"
                      data-testid="join-partners"
                      onChange={(e) => setWithThem(e.target.value)}
                    />
                  </Field>
                )}
                {!changing && line?.firstTimers && (
                  <Checkbox
                    checked={firstTime}
                    onChange={setFirstTime}
                    label="It is my first time singing here"
                    description="Tonight the screen gives first-timers a welcome."
                    testId="join-first-time"
                  />
                )}

                {picked ? (
                  <form
                    noValidate
                    ref={confirm}
                    className="scroll-my-4 space-y-3 border-y-2 border-theme-border py-4"
                    data-testid="join-picked"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void send();
                    }}
                  >
                    <p ref={confirmSays} tabIndex={-1} className="outline-none">
                      <span className="block text-sm text-theme-text-muted">You picked</span>{' '}
                      <span className="ks-display block text-[26px] leading-tight text-theme-text">
                        {picked.title}
                      </span>
                    </p>
                    {confirmAsksName && nameField}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="submit"
                        // While the question is up, "That’s me" is the one action that
                        // moves the song forward
                        variant={nameTaken ? 'secondary' : 'primary'}
                        size="lg"
                        className="min-h-[48px]"
                        loading={sending}
                        loadingLabel={changing ? 'Changing' : 'Signing up'}
                      >
                        {changing
                          ? 'Change to this song'
                          : cleanName
                            ? `Sign up as ${cleanName}`
                            : 'Sign up'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="lg"
                        className="min-h-[48px]"
                        onClick={() => {
                          setPicked(null);
                          setNameTaken(null);
                          land(SONG_HEADING_ID);
                        }}
                      >
                        Pick another
                      </Button>
                    </div>
                  </form>
                ) : (
                  <>
                    <Tabs
                      items={TABS}
                      value={tab}
                      onChange={(next) => {
                        setTab(next);
                        setProblem(null);
                      }}
                      ariaLabel="Where the song comes from"
                    />
                    <form
                      role="search"
                      className="flex items-end gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (tab === 'videos') void search();
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <Field
                          label={tab === 'videos' ? 'Song or artist' : 'Find in the venue’s songs'}
                          htmlFor={wordsId}
                        >
                          <Input
                            id={wordsId}
                            value={words}
                            autoComplete="off"
                            enterKeyHint="search"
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
                          disabled={words.trim().length < 2}
                        >
                          Search
                        </Button>
                      )}
                    </form>

                    <div role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label}>
                      {tab === 'videos' ? (
                        videos === null ? (
                          <>
                            <p className="text-sm text-theme-text-muted">
                              Search for the song and pick a karaoke video of it.
                            </p>
                            <JoinSungHere sung={sungHere} onPick={pick} />
                          </>
                        ) : videos.length === 0 && notTaken.length > 0 ? (
                          notTakenLine
                        ) : videos.length === 0 ? (
                          <>
                            <p className="text-sm text-theme-text-muted">
                              No karaoke video was found for that. Try the title alone, or ask the
                              host.
                            </p>
                            <JoinAskForSong
                              key={searched}
                              song={searched}
                              onAsk={(song) => askForSong(code, device, song, cleanName)}
                            />
                          </>
                        ) : (
                          <>
                            {notTakenLine}
                            <VideoResults
                              testId="join-videos"
                              videos={videos}
                              pickLabel="Pick"
                              pickName={(video) => `Pick the video ${video.title}`}
                              onPick={(video) => pick(videoSource(video))}
                              screen="phone"
                              onMore={canMore ? () => void moreVideos() : undefined}
                              loadingMore={gettingMore}
                              roomy
                            />
                            <JoinAskForSong
                              key={searched}
                              song={searched}
                              onAsk={(song) => askForSong(code, device, song, cleanName)}
                            />
                          </>
                        )
                      ) : songs === null ? (
                        <p className="flex items-center gap-2 text-sm text-theme-text-muted">
                          <Spinner /> Reading the venue’s songs
                        </p>
                      ) : shownSongs.length === 0 ? (
                        <p className="text-sm text-theme-text-muted">
                          {songs.length === 0
                            ? 'This venue has made no songs of its own yet. Look under Karaoke videos.'
                            : 'None of the venue’s songs matches that. Look under Karaoke videos.'}
                        </p>
                      ) : (
                        <>
                          <p
                            className="text-sm text-theme-text-muted"
                            data-testid="join-songs-what"
                          >
                            Karaoke this venue made itself: the words light up one by one on the big
                            screen.
                          </p>
                          <ul
                            className="border-t border-theme-border-subtle"
                            data-testid="join-songs"
                          >
                            {shownSongs.map((song) => (
                              <li
                                key={song.id}
                                className="flex items-center gap-3 border-b border-theme-border-subtle py-2"
                              >
                                <p className="min-w-0 flex-1">
                                  <span className="block text-base leading-snug text-theme-text">
                                    {song.title}
                                  </span>
                                  <span className="block truncate text-sm text-theme-text-muted">
                                    {song.artist}
                                    {song.duration ? ` · ${formatTime(song.duration)}` : ''}
                                  </span>
                                </p>
                                <Button
                                  variant="secondary"
                                  className="min-h-[44px] shrink-0"
                                  aria-label={`Pick the song ${song.title}`}
                                  onClick={() =>
                                    pick({
                                      kind: 'library',
                                      projectId: song.id,
                                      title: song.title,
                                      artist: song.artist,
                                      duration: song.duration ?? null,
                                    })
                                  }
                                >
                                  Pick
                                </Button>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
            {nameTaken && (
              <JoinNameTaken
                name={nameTaken}
                busy={sending}
                onSame={() => void send(true)}
                onChangeName={() => {
                  // In the guest's own spelling; a second refusal asks for something else
                  setNameHint(
                    changedName.current
                      ? `${cleanName} is taken too. Add something else to your name.`
                      : `Add something to your name, like an initial: ${cleanName} B.`
                  );
                  changedName.current = true;
                  setNameTaken(null);
                  setNameInConfirm(true);
                  setTimeout(() => nameRef.current?.focus(), 0);
                }}
              />
            )}
            {problem && (
              <p role="alert" className="text-base text-theme-danger">
                {problem}
              </p>
            )}
          </section>

          {lineSection('The line')}
        </>
      )}

      <JoinSetlist code={code} device={device} ended={ended} stage={stage} />

      <JoinLoved code={code} device={device} ended={ended} stage={stage} />

      <FeedbackButton screen="join" joinCode={code} onSent={setSaid} />

      {cheering && <JoinCheer singer={cheering} onSend={cheer} />}
    </main>
  );
};
