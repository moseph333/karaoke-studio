/**
 * Show: the host screen of a karaoke night (`/?show=1`).
 *
 * One computer drives two screens: this one is the host's (who is on, the queue, adding a
 * singer), and the stage window is the room's (`/?stage=1`, on the TV). The host adds a
 * singer and their song, a karaoke video from YouTube or a song from the library, and starts
 * each in turn; between singers the stage window calls the next one. Singers take turns
 * unless the host turns that off: a singer's next song waits behind everybody who has not
 * been on. The queue, that choice, the night's name and its theme (`ShowThemePicker`:
 * this screen takes the theme's colours, and the cards between singers are dressed in it) are
 * kept in this browser, so a reload does not lose them, and saved to the server
 * (`useShowSync`), so another computer finds the night. A singer can also let the wheel pick
 * (karaoke roulette, `useShowRoulette`): nobody is told that song until the host spins the
 * wheel for the room. A song that cannot be found is asked for instead: requests are kept on
 * the server, for the owner to make. The artists and songs the venue does not take are a list
 * the host keeps here too (`ShowDoNotPlay`): guests cannot sign up for them, and this
 * screen marks them wherever a song is picked or waits. What was sung outlasts the queue:
 * the server writes each song down as it ends, and the screen reads it back as the room's
 * past nights (`ShowPastNights`), as the songs it sings most (`ShowMostSung`) and, in Add a
 * singer, as the songs a regular sang before.
 *
 * Three things are for the room's fun, all drawn by the stage window. A singer is counted
 * in when their song starts, on a card that says what the history knows of them
 * (`utils/showWalkOn`; a switch turns the count off). The host puts a shout-out on the cards
 * between songs (`ShowShoutOut`). And at the end of the night the credits roll everybody
 * who sang (`ShowCredits`), from the history's songs of tonight or, where those cannot be
 * read, from the queue's.
 *
 * And two are the room's own part (`ShowCrowd`). While somebody sings, guests cheer from
 * their phones and the cheers float up the stage window (`useShowCheers`). After a song the
 * stage window asks the room to make some noise and measures it with this computer's
 * microphone (`useShowApplause`); a score that is off the scale offers the singer an encore.
 * Both are counted for the song (`utils/showCrowd`), and the credits name the most cheered
 * and the loudest.
 *
 * Guests can sign up from their phones (`ShowSignUpPanel`: the venue's code as a QR, also on
 * the TV between singers). Their sign-ups are listed above the queue (`ShowSignUps`) for the
 * host to add, when the singer hands over their ticket, or join by themselves where the
 * venue wants that.
 *
 * The host need not stand at this screen. From a phone (`ShowRemotePanel` shows its address)
 * they start and end songs, add singers and move the queue; the phone asks, and this screen
 * does it with its own handlers (`useShowRemoteHost`, `utils/showRemote`).
 *
 * The queue outlasts the night, so the screen can tell an old one: opened with a queue last
 * saved more than half a day ago, it says which day that was and offers to start a new night
 * (an empty queue). "Start a new night" is under the queue at any time, too.
 *
 * It mounts in place of the app (`main.tsx`): it has no library to edit and no song open,
 * only the sign-in, the stage looks as saved, and one `<audio>` element for library songs.
 */

import React, { useCallback, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import { BarChart3, HelpCircle, MonitorUp } from 'lucide-react';
import { ErrorBoundary } from '../ErrorBoundary';
import { isInputElement, isModalActive } from '../../hooks/useKeyboardShortcuts';
import { useScreenWakeLock } from '../../hooks/useScreenWakeLock';
import { useShowApplause } from '../../hooks/useShowApplause';
import { useShowBlocklist } from '../../hooks/useShowBlocklist';
import { useShowCheers } from '../../hooks/useShowCheers';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useShowFolds } from '../../hooks/useShowFolds';
import { useSignUpNotice } from '../../hooks/useSignUpNotice';
import { useTurnAway } from '../../hooks/useTurnAway';
import { useHouseMusic } from '../../hooks/useHouseMusic';
import { walkUpOf } from '../../utils/houseMusic';
import { useShowHistory } from '../../hooks/useShowHistory';
import { useShowPlayer } from '../../hooks/useShowPlayer';
import { useShowRemoteHost, type ShowRemoteHost } from '../../hooks/useShowRemoteHost';
import { useShowRoulette } from '../../hooks/useShowRoulette';
import { useLastCallPassed } from '../../hooks/useLastCall';
import { useShowSync } from '../../hooks/useShowSync';
import { useShowUndo } from '../../hooks/useShowUndo';
import { useShowThemeOnPage } from '../../hooks/useShowThemeOnPage';
import { useShowUpdatePrompt } from '../../hooks/useShowUpdatePrompt';
import type { NightStart } from '../../hooks/useShowNight';
import { useShowVideos } from '../../hooks/useShowVideos';
import { useLeaveGuard } from '../../hooks/useLeaveGuard';
import { useSongRequests } from '../../hooks/useSongRequests';
import { useToast } from '../../hooks/useToast';
import { useToastsAtStart } from '../../hooks/useToastSide';
import { useVisualTheme } from '../../hooks/useVisualTheme';
import {
  billedName,
  billingOf,
  calledEntries,
  cleanPartners,
  cleanShowTitle,
  finishedEntries,
  isOldQueue,
  joinedNote,
  leftOnStage,
  loadShowQueue,
  loadShowSavedAt,
  loadShowTitle,
  loadShowTurns,
  newEntryId,
  nextEntry,
  playingEntry,
  type ShowEntry,
  saveShowQueue,
  saveShowTitle,
  saveShowTurns,
  showQueueReducer,
  singerKey,
  singersOf,
  waitingEntries,
  type ShowSource,
} from '../../utils/showQueue';
import { creditOfPast, creditsOf, sungInQueue, tonight } from '../../utils/showCredits';
import { joinUrl } from '../../utils/showJoin';
import { MAIN_ROOM, roomUrl, showRoom } from '../../utils/showRoom';
import {
  loadShowWheel,
  rouletteTaken,
  saveShowWheel,
  type ShowRoulette,
} from '../../utils/showRoulette';
import { cleanShowTheme, loadShowTheme, saveShowTheme, showTheme } from '../../utils/showThemes';
import { newNightQuestion, type ShowChange, type ShowSignup } from '../../utils/showNight';
import { loadShowShout, saveShowShout, type ShowShout } from '../../utils/showShout';
import { entryNote, isFirstTimer, loadShowWalkOn, saveShowWalkOn } from '../../utils/showWalkOn';
import type { StageCredits } from '../../utils/stageLink';
import { stageIsBehind } from '../../utils/build';
import { roomMicMessage } from '../../utils/roomMic';
import { ENCORE_SCORE, loadShowApplause, saveShowApplause } from '../../utils/showApplause';
import { cheerCount, loadShowCheers, saveShowCheers, type Cheers } from '../../utils/showCheers';
import {
  cheersFor,
  crowdHonours,
  crowdSongOf,
  loadShowCrowd,
  loudestApplause,
  saveShowCrowd,
  withApplause,
  withCheers,
} from '../../utils/showCrowd';
import type { UseShowStage } from '../../hooks/useShowStage';
import { Button, InlineConfirm, Input } from '../ui';
import { ShowAddSinger } from './ShowAddSinger';
import { ShowCredits } from './ShowCredits';
import { ShowDoorsCheck } from './ShowDoorsCheck';
import { ShowCrowd } from './ShowCrowd';
import { ShowDoNotPlay } from './ShowDoNotPlay';
import { ShowHouseMusic } from './ShowHouseMusic';
import { ShowWalkUps } from './ShowWalkUps';
import { NOW_HEADING_ID, ShowNowSinging } from './ShowNowSinging';
import { ShowUndo } from './ShowUndo';
import { ShowFold } from './ShowFold';
import { ShowJump, type ShowJumpTarget } from './ShowJump';
import { ShowMostSung } from './ShowMostSung';
import { ShowPastNights } from './ShowPastNights';
import { ShowPickVideo } from './ShowPickVideo';
import { ShowQueueList } from './ShowQueueList';
import { ShowRemotePanel } from './ShowRemotePanel';
import { ShowRequests } from './ShowRequests';
import { ShowShoutOut } from './ShowShoutOut';
import { ShowLeave } from './ShowLeave';
import { ShowNoServer } from './ShowNoServer';
import { ShowPhoneNote } from './ShowPhoneNote';
import { ShowSignUpPanel } from './ShowSignUpPanel';
import { ShowSignUps } from './ShowSignUps';
import { ShowThemePicker } from './ShowThemePicker';
import { ThemeBulbs } from '../show-theme/ThemeBulbs';
import { ShowStats } from './ShowStats';
import { ShowHelp } from './ShowHelp';
import { GuideTour } from '../guide/GuideTour';
import { ShowWelcome } from './ShowWelcome';
import { PHONE_SCREEN, markPhoneNoteRead, phoneNoteWanted } from '../../utils/showPhoneNote';
import { markShowWelcomed, showWelcomeWanted } from '../../utils/showWelcome';
import { useFocusKept } from '../../hooks/useFocusKept';

const POPUP_BLOCKED = 'The browser blocked the stage window. Allow pop-ups for this site.';
/** A toast with Undo stays this long: the host is usually looking at the room. */
const UNDO_MS = 10_000;

/** The queue found when the screen opened, when it is another night's. */
interface OldQueue {
  /** The day it was last saved, in words; null when nobody knows. */
  day: string | null;
}

/** Read before the queue is first saved by this screen, which stamps it with now. A night
 *  taken from the server is as old as the server's last save of it. */
function oldQueueAtOpening(night?: NightStart | null): OldQueue | null {
  const taken = night?.fromServer;
  if ((taken ? taken.queue : loadShowQueue()).length === 0) return null;
  const savedAt = taken ? taken.savedAt || null : loadShowSavedAt();
  if (!isOldQueue(savedAt, Date.now())) return null;
  const day =
    savedAt === null
      ? null
      : new Date(savedAt).toLocaleDateString(undefined, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        });
  return { day };
}

export interface ShowScreenProps {
  /** Whether the screen offers the way back to the songs. A show-only sign-in has none: the
   *  library and the studio would not answer it. */
  canLeave?: boolean;
  /** The server asks nobody for a passphrase, so the phone remote opens without one. */
  openToAll?: boolean;
  /** Goes up each time the host signs in while the screen is open (`useShowAuth`): what the
   *  ended sign-in refused is tried again. */
  session?: number;
  /** The night as the server holds it and this screen's place as its host (`useShowNight`).
   *  Without it the screen keeps the night in this browser alone. */
  night?: NightStart | null;
  /** The sign-in has ended: the night carries on here, and is saved again once the host has
   *  signed in. */
  signedOut?: boolean;
}

/** A song of the house music or a walk-up song, as it is said: "Song by Artist". */
const houseSongName = (song: { title: string; artist: string }): string =>
  song.artist ? `${song.title} by ${song.artist}` : song.title;

/** Where the row at the top of a narrow screen goes (`ShowJump`). */
const JUMP_TARGETS: readonly ShowJumpTarget[] = [
  { label: 'On stage', headingId: NOW_HEADING_ID },
  { label: 'The queue', headingId: 'show-queue-heading' },
  { label: 'Add singer', headingId: 'show-add-heading' },
];

export const ShowScreen: React.FC<ShowScreenProps> = ({
  canLeave = true,
  openToAll = false,
  session = 0,
  night = null,
  signedOut = false,
}) => {
  // Read once: the night this screen opens on, the server's when another screen saved last
  const [opening] = useState(() => night?.fromServer ?? null);
  const [oldQueue, setOldQueue] = useState(() => oldQueueAtOpening(night));
  // A song was on stage when this queue was left: the server is told it is waiting again
  const [cutOff] = useState(() => (opening ? opening.interrupted === true : leftOnStage()));
  const [queue, dispatch] = useReducer(
    showQueueReducer,
    undefined,
    () => opening?.queue ?? loadShowQueue()
  );
  const [titleText, setTitleText] = useState(() => opening?.title ?? loadShowTitle());
  const title = cleanShowTitle(titleText);
  const [turns, setTurns] = useState(() => opening?.turns ?? loadShowTurns());
  // What the roulette's wheel holds: karaoke videos, the library, or both
  const [wheel, setWheel] = useState(() => opening?.wheel ?? loadShowWheel());
  // The night's theme: this screen wears its colours, as the stage's cards do
  const [themeId, setThemeId] = useState(() => opening?.theme ?? loadShowTheme());
  const worn = showTheme(themeId);
  useShowThemeOnPage(themeId);
  // A show that is not the venue's own says so, with the way back to that one
  const [room] = useState(() => showRoom());
  const titleId = useId();
  const { toast } = useToast();
  // Singers are added in the right-hand column: notices come up clear of it
  useToastsAtStart();
  const [statsOpen, setStatsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [touring, setTouring] = useState(false);
  const endTour = useCallback(() => setTouring(false), []);
  // Offered once to a host new to this screen, in this browser
  const [welcome, setWelcome] = useState(showWelcomeWanted);
  // On a phone the screen says first that a show runs from a computer (`ShowPhoneNote`)
  const onPhone = useMediaQuery(PHONE_SCREEN);
  const [phoneNote, setPhoneNote] = useState(phoneNoteWanted);
  // Two columns from the `lg` width: there the line sits over Add a singer, so the queue
  // stays in sight on a laptop; in one column it is the first thing on the screen
  const twoColumns = useMediaQuery('(min-width: 1024px)');
  const putWelcomeAway = useCallback((tour: boolean) => {
    markShowWelcomed();
    setWelcome(false);
    if (tour) setTouring(true);
  }, []);
  const folds = useShowFolds();

  useEffect(() => saveShowQueue(queue), [queue]);
  useEffect(() => saveShowTitle(title), [title]);
  useEffect(() => saveShowTurns(turns), [turns]);
  useEffect(() => saveShowWheel(wheel), [wheel]);
  useEffect(() => saveShowTheme(themeId), [themeId]);
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · Karaoke Studio`;
    return () => {
      document.title = previous;
    };
  }, [title]);

  // Every queued video that may still be played is asked about
  const videoIds = useMemo(() => {
    const ids = new Set<string>();
    for (const entry of queue) {
      if (entry.source.kind === 'youtube' && entry.status !== 'done') {
        ids.add(entry.source.videoId);
      }
    }
    return Array.from(ids);
  }, [queue]);
  const { videos, fetchCopy, copiesFailing } = useShowVideos(videoIds);
  // The stage looks as the studio saved them
  const theme = useVisualTheme(undefined, { persist: true });
  // The address guests sign up at goes on the TV's cards while the host shows it there.
  // It is known before the player is, and the player's state is what the sync reports
  const [stageJoin, setStageJoin] = useState<string | null>(null);
  const [stageLastCall, setStageLastCall] = useState<number | null>(null);

  // What the room's shows have sung, read again a moment after each song ends
  const sung = useMemo(() => queue.filter((entry) => entry.status === 'done').length, [queue]);
  const history = useShowHistory(room, session, sung);

  // For the room's fun: singers are counted in, with what the history knows of them; a
  // shout-out heads the cards between songs; the credits roll when the night is over
  const [walkOn, setWalkOn] = useState(loadShowWalkOn);
  useEffect(() => saveShowWalkOn(walkOn), [walkOn]);
  const { singers: pastSingers, nights: pastNights } = history;
  // Whether it is a singer's first time here: what the guest or the host said of the
  // entry, and failing that what the history makes of the name
  const firstTimer = useCallback(
    (entry: ShowEntry) => isFirstTimer(entry, queue, { singers: pastSingers, nights: pastNights }),
    [queue, pastSingers, pastNights]
  );
  const noteFor = useCallback(
    (entry: ShowEntry) => entryNote(entry, queue, { singers: pastSingers, nights: pastNights }),
    [queue, pastSingers, pastNights]
  );
  // A first-timers night: the TV's cards welcome a first-timer. The switch is the sync's,
  // which is made after the player
  const [firstTimersNight, setFirstTimersNight] = useState(false);
  const welcomes = useCallback(
    (entry: ShowEntry) => firstTimersNight && firstTimer(entry),
    [firstTimersNight, firstTimer]
  );
  const [shout, setShout] = useState<ShowShout | null>(loadShowShout);
  useEffect(() => saveShowShout(shout), [shout]);
  const [credits, setCredits] = useState<{ credits: StageCredits; play: number } | null>(null);

  // The room's own part. What it made of each song is counted here: the cheers guests
  // sent from their phones and the applause meter's score
  const [crowd, setCrowd] = useState(loadShowCrowd);
  useEffect(() => saveShowCrowd(crowd), [crowd]);
  const crowdNow = useRef(crowd);
  crowdNow.current = crowd;
  const [cheersOn, setCheersOn] = useState(loadShowCheers);
  useEffect(() => saveShowCheers(cheersOn), [cheersOn]);
  const [applauseSettings, setApplauseSettings] = useState(loadShowApplause);
  useEffect(() => saveShowApplause(applauseSettings), [applauseSettings]);
  const [micTrouble, setMicTrouble] = useState<string | null>(null);
  // The stage window is the player's, which is made after the applause it gives way to:
  // both reach it through these
  const stageLink = useRef<UseShowStage | null>(null);
  const [stageOpen, setStageOpen] = useState(false);
  const encore = useRef<(id: string) => void>(() => undefined);
  // After a song the room is asked what it made of it: the meter takes the stage's card
  const applause = useShowApplause({
    on: applauseSettings.on,
    stageOpen,
    queue,
    currentId: playingEntry(queue)?.id ?? null,
    title,
    sensitivity: applauseSettings.sensitivity,
    bestBut: (id) => loudestApplause(crowdNow.current, id),
    sendLevel: (level) => stageLink.current?.level(level),
    onScore: (entry, score) => {
      setMicTrouble(null);
      setCrowd((all) => withApplause(all, crowdSongOf(entry), score));
      if (score < ENCORE_SCORE) return;
      // Off the scale: the singer can be called straight back
      toast.show(`${billedName(entry)} got ${score}: the room wants an encore`, 'info', UNDO_MS, {
        label: 'Encore',
        onClick: () => encore.current(entry.id),
      });
    },
    onTrouble: (trouble) => setMicTrouble(roomMicMessage(trouble)),
  });

  // The roulette's wheel takes the stage's card while it is spun for the next singer
  const roulette = useShowRoulette({ queue, dispatch, title, wheel });
  const taken = useMemo(() => rouletteTaken(queue), [queue]);
  const player = useShowPlayer({
    queue,
    dispatch,
    title,
    theme: themeId,
    videos,
    fetchCopy,
    join: stageJoin,
    lastCall: stageLastCall,
    walkOn,
    noteFor,
    welcomes,
    shout,
    credits,
    interlude: applause.scene ?? roulette.scene,
  });
  const { stage, current, project, audio, audioEvents } = player;
  // Leaving the page stops the room's song: the browser asks first while one is on
  const allowLeave = useLeaveGuard(current !== null);
  stageLink.current = stage;
  useEffect(() => setStageOpen(stage.isOpen), [stage.isOpen]);
  useScreenWakeLock(player.isPlaying);
  // A singer took their song back from their phone: they are set aside like one the host
  // takes off, and the host can put them back. Somebody on stage, or sung already, stays
  const queueNow = useRef(queue);
  queueNow.current = queue;
  const takenBack = useCallback(
    (ids: string[]) => {
      for (const id of ids) {
        const entry = queueNow.current.find((e) => e.id === id);
        if (entry?.status !== 'waiting') continue;
        dispatch({ type: 'set-aside', id });
        toast.show(`${billedName(entry)} took their song back`, 'info', UNDO_MS, {
          label: 'Undo',
          onClick: () => dispatch({ type: 'recall', id }),
        });
      }
    },
    [toast]
  );
  // A singer changed something about their own song from their phone: another song in the
  // place they hold, or the singer behind them first. Done here as the host would do it,
  // and the host can undo it. Only a song that is still waiting: one on stage, sung or
  // taken off stays as it is. Each change is read against the queue the one before it left
  const { forgetPlace: forgetPlaceOf } = player;

  // Another video for a singer whose video cannot be played: the singer keeps their place.
  // Somebody waiting sings to the new one when their turn comes (and the change can be
  // taken back for a while); the singer on stage starts over with it at once.
  const [pickingFor, setPickingFor] = useState<ShowEntry | null>(null);
  const { start: startSong } = player;
  const keepFocusAfterPick = useFocusKept();
  const pickVideo = useCallback(
    (entry: ShowEntry, source: ShowSource) => {
      setPickingFor(null);
      // The button that opened the search stood under the warning, which goes with the old
      // video: the focus goes to the singer's row, or to Now singing for the one on stage
      keepFocusAfterPick(
        () =>
          document.querySelector<HTMLElement>(`[data-queue-entry="${entry.id}"]`) ??
          document.getElementById(NOW_HEADING_ID)
      );
      const now = queueNow.current.find((e) => e.id === entry.id);
      if (!now) return;
      const before = now.source;
      const onStage = now.status === 'playing';
      const action = { type: 'swap', id: now.id, source, stage: onStage } as const;
      if (showQueueReducer(queueNow.current, action) === queueNow.current) return;
      dispatch(action);
      // A place kept in the old video is no place in the new one
      forgetPlaceOf(now.id);
      if (onStage) {
        // From the top, with no count-in: the singer is at the microphone already
        startSong({ ...now, source }, 0);
        return;
      }
      toast.show(`${billedName(now)} now sings to “${source.title}”`, 'info', UNDO_MS, {
        label: 'Undo',
        onClick: () => dispatch({ type: 'swap', id: now.id, source: before }),
      });
    },
    [dispatch, forgetPlaceOf, keepFocusAfterPick, startSong, toast]
  );
  const changed = useCallback(
    (changes: ShowChange[]) => {
      let line = queueNow.current;
      for (const change of changes) {
        const entry = line.find((e) => e.id === change.entry);
        if (entry?.status !== 'waiting') continue;
        const { id } = entry;
        const singer = billedName(entry);
        if (change.kind === 'song') {
          const before = entry.source;
          const action = { type: 'swap', id, source: change.source } as const;
          const swapped = showQueueReducer(line, action);
          // The song they have already, or one the wheel drew: nothing to do or to say
          if (swapped === line) continue;
          line = swapped;
          dispatch(action);
          // A place kept in the old song (it was cut off) is no place in the new one
          forgetPlaceOf(id);
          toast.show(`${singer} changed their song to “${change.source.title}”`, 'info', UNDO_MS, {
            label: 'Undo',
            onClick: () => dispatch({ type: 'swap', id, source: before }),
          });
        } else {
          const waiting = waitingEntries(line);
          const behind = waiting[waiting.findIndex((e) => e.id === id) + 1];
          if (!behind) continue;
          const action = { type: 'move', id, by: 1 } as const;
          line = showQueueReducer(line, action);
          dispatch(action);
          toast.show(`${singer} let ${billedName(behind)} go first`, 'info', UNDO_MS, {
            label: 'Undo',
            onClick: () => dispatch({ type: 'move', id, by: -1 }),
          });
        }
      }
    },
    [toast, forgetPlaceOf]
  );
  // What a phone asks this screen to do is carried out by the handlers below, which need
  // the sync themselves: it reaches them through this
  const remoteHost = useRef<ShowRemoteHost | null>(null);
  const sync = useShowSync({
    start: night,
    queue,
    title,
    theme: themeId,
    turns,
    wheel,
    playing: player.isPlaying,
    cutOff,
    paused: signedOut,
    onTakenBack: takenBack,
    onChanges: changed,
    status: () => remoteHost.current?.status() ?? null,
    onCommands: (commands) => remoteHost.current?.run(commands),
  });

  const inShow = useMemo(
    () => ({ queue, inbox: sync.inbox, singers: history.singers }),
    [queue, sync.inbox, history.singers]
  );
  const { signup } = sync;
  // Once last call has passed the code takes no new songs: it leaves the TV's cards
  const lastCallOver = useLastCallPassed(signup.lastCall);
  const joinAddress =
    sync.enabled && signup.open && signup.on_stage && signup.code && !lastCallOver
      ? joinUrl(signup.code, window.location)
      : null;
  useEffect(() => setStageJoin(joinAddress), [joinAddress]);
  useEffect(
    () => setStageLastCall(joinAddress ? signup.lastCall : null),
    [joinAddress, signup.lastCall]
  );
  useEffect(
    () => setFirstTimersNight(sync.enabled && signup.first_timers),
    [sync.enabled, signup.first_timers]
  );

  // Cheers from the room's phones, while a song is on and phones can reach the show: they
  // float up the stage window and are counted for the singer
  const onCheers = useCallback((cheers: Cheers) => {
    stageLink.current?.cheer(cheers);
    const entry = playingEntry(queueNow.current);
    if (entry) setCrowd((all) => withCheers(all, crowdSongOf(entry), cheerCount(cheers)));
  }, []);
  useShowCheers({
    on: cheersOn && sync.enabled && signup.open && Boolean(current) && !signedOut,
    hostId: night?.hostId ?? null,
    onCheers,
  });

  // Signed in again: a song the ended sign-in would not load is tried once more
  const { retry } = player;
  const failed = player.trouble?.kind === 'failed';
  const lastSession = useRef(session);
  useEffect(() => {
    if (session === lastSession.current) return;
    lastSession.current = session;
    if (failed) retry();
  }, [session, failed, retry]);

  const waiting = useMemo(() => waitingEntries(queue), [queue]);
  const finished = useMemo(() => finishedEntries(queue), [queue]);

  // A window the browser would not open is said beside the button until one opens: the
  // host is told what to allow for as long as it takes them to find where
  const [stageBlocked, setStageBlocked] = useState(false);
  const openStage = useCallback(() => setStageBlocked(!stage.open()), [stage]);
  useEffect(() => {
    if (stage.isOpen) setStageBlocked(false);
  }, [stage.isOpen]);

  // An updated server: this screen offers its reload between songs. The stage window was
  // loaded apart and says its own build; when the two differ, the build the server serves
  // says which of them is the old one, so it is read at once
  const builds = useShowUpdatePrompt(current !== null);
  const { running: thisBuild, check: readServedBuild } = builds;
  const stageBuild = stage.isOpen ? stage.build : null;
  useEffect(() => {
    if (thisBuild !== null && stageBuild !== null && stageBuild !== thisBuild) readServedBuild();
  }, [thisBuild, stageBuild, readServedBuild]);
  const stageBehind = stageIsBehind(thisBuild, builds.served, stageBuild);
  // Loading the stage window again would cut off the song it shows: only between songs
  const offerStageReload = stageBehind && current === null;
  const reloadStage = useCallback(() => setStageBlocked(!stage.reload()), [stage]);

  // A song that did not join the end of the line says where it went. A singer added from
  // the phone comes with the id the phone gave the entry
  // One notice for the last singer who joined from a sign-up or the phone, not a pile of
  // them
  const joinedToast = useRef<string | null>(null);
  const sayJoined = useCallback(
    (said: string) => {
      if (joinedToast.current) toast.dismiss(joinedToast.current);
      joinedToast.current = toast.success(said);
    },
    [toast]
  );
  // Answers what is said of it: Add a singer says it under its own heading, and a singer
  // added from the phone is said in a notice
  const joinSinger = useCallback(
    (
      singer: string,
      source: ShowSource,
      drawn?: ShowRoulette,
      id: string = newEntryId(),
      partners: readonly string[] = []
    ): string => {
      const others = cleanPartners(partners, singer);
      dispatch({
        type: 'add',
        id,
        singer,
        source,
        turns,
        ...(others.length > 0 ? { partners: others } : {}),
        ...(drawn ? { roulette: drawn } : {}),
      });
      return joinedNote(queue, singer, turns, others);
    },
    [queue, turns]
  );
  const addSinger = useCallback(
    (...singer: Parameters<typeof joinSinger>) => sayJoined(joinSinger(...singer)),
    [joinSinger, sayJoined]
  );

  // A guest's sign-up joins the queue like a singer the host typed in, under the id the
  // server knows it by, so the guest's phone can be shown its place. The server is told it
  // has been dealt with
  const { settle } = sync;
  const addSignup = useCallback(
    (entry: ShowSignup) => {
      dispatch({
        type: 'add',
        id: entry.id,
        singer: entry.singer,
        source: entry.source,
        turns,
        ...(entry.partners ? { partners: entry.partners } : {}),
        ...(entry.first ? { first: true } : {}),
      });
      settle([entry.id]);
      sayJoined(joinedNote(queue, entry.singer, turns, entry.partners));
    },
    [queue, turns, settle, sayJoined]
  );
  // Turned away from the phone: there is nothing to press Undo on, so it is gone at once
  const turnAwayNow = useCallback(
    (entry: ShowSignup) => {
      settle([entry.id], true);
      toast.info(`${billedName(entry)}’s sign-up was turned away`);
    },
    [settle, toast]
  );
  // Turned away here: hidden under a notice with Undo, and the server is told when that
  // notice leaves (`useTurnAway`)
  const { hidden: turnedAway, turnAway } = useTurnAway(
    useCallback((entry: ShowSignup) => settle([entry.id], true), [settle])
  );
  const signUps = useMemo(
    () => (turnedAway.size === 0 ? sync.inbox : sync.inbox.filter((e) => !turnedAway.has(e.id))),
    [sync.inbox, turnedAway]
  );
  // A sign-up that waits for the host is said as it arrives
  useSignUpNotice(sync.inbox, !signup.auto);
  // Where the venue wants no ticket, sign-ups join as they arrive, one at a time so each
  // is placed after the one before it
  const firstSignup = signUps[0];
  useEffect(() => {
    if (signup.auto && firstSignup) addSignup(firstSignup);
  }, [signup.auto, firstSignup, addSignup]);

  // What the host does by hand to a singer can be taken back from the toast that says it.
  // The last one also stays under Now singing after its toast has left, and takes Ctrl+Z
  const { current: onNow, finish, skip } = player;
  const recall = useCallback(
    (id: string, head: boolean) => {
      sync.notePutBack(id);
      dispatch(head ? { type: 'recall', id, head: true } : { type: 'recall', id });
    },
    [sync]
  );
  const {
    step: undoNow,
    undone,
    offer: canTakeBack,
    takeBack,
    forget: forgetUndo,
  } = useShowUndo({ queue, onNowId: onNow?.id ?? null, recall, keys: true });
  const takeOff = useCallback(
    (id: string) => {
      const entry = queue.find((e) => e.id === id);
      dispatch({ type: 'set-aside', id });
      if (entry) canTakeBack(entry, `${billedName(entry)} is off the queue`, false);
    },
    [queue, canTakeBack]
  );
  // A singer who is called and is not there keeps their place: the line goes on behind
  // them until the host says they are back. The row says so, and is its own way back
  const hold = useCallback((id: string, on: boolean) => dispatch({ type: 'hold', id, on }), []);
  const rename = useCallback(
    (id: string, singer: string) => dispatch({ type: 'rename', id, singer }),
    []
  );
  // On a first-timers night the host says who is singing here for the first time, and who
  // is not: their word goes before the guest's and before the history's guess
  const sayFirst = useCallback(
    (id: string, on: boolean) => dispatch({ type: 'first', id, on }),
    []
  );
  const offStage = useCallback(
    (how: 'finish' | 'skip') => {
      const entry = onNow;
      if (how === 'finish') finish();
      else skip();
      if (!entry) return;
      const said =
        how === 'finish' ? `${billedName(entry)}’s song is over` : `${billedName(entry)} skipped`;
      // Called next again; the place the song was at is kept, so it can be resumed
      canTakeBack(entry, said, true);
    },
    [onNow, finish, skip, canTakeBack]
  );
  const endSong = useCallback(() => offStage('finish'), [offStage]);
  const skipSong = useCallback(() => offStage('skip'), [offStage]);
  // Going again is a new song from the top, not the one that was cut off
  const { forgetPlace } = player;
  const goAgain = useCallback(
    (id: string) => {
      forgetPlace(id);
      dispatch({ type: 'again', id, turns });
    },
    [forgetPlace, turns]
  );
  // An encore: the singer who just sang is called next, with the same song from the top
  encore.current = (id: string) => {
    forgetPlace(id);
    dispatch({ type: 'again', id });
    dispatch({ type: 'place', id, at: 0 });
  };

  // A new night: nobody waiting, nobody sung, no song to pick up. The name of the night and
  // whether singers take turns are the venue's and stay
  const { newNight: newNightOnServer } = sync;
  const newNight = useCallback(() => {
    dispatch({ type: 'clear' });
    forgetPlace();
    setOldQueue(null);
    forgetUndo();
    // A shout-out, the credits and the crowd's count were the night's that is over
    setShout(null);
    setCredits(null);
    setCrowd([]);
    setMicTrouble(null);
    // Sign-ups nobody collected belong to the night that is over
    newNightOnServer();
    toast.success('A new night: the queue is empty');
  }, [forgetPlace, forgetUndo, newNightOnServer, toast]);

  // A song nobody could find goes on the server's request list, with who asked and where
  const { requests, ask } = useSongRequests(undefined, { refreshOnFocus: true });
  const requestSong = useCallback(
    async (song: string, singer: string) => {
      const result = await ask(song, singer, title);
      if (!result.ok) {
        toast.error(result.error);
        return false;
      }
      const count = result.request?.count ?? 1;
      toast.success(
        count > 1
          ? `“${song}” has now been asked for ${count} times`
          : `“${song}” is on the request list`
      );
      return true;
    },
    [ask, title, toast]
  );

  // What the venue does not take: the server holds guests to it, this screen marks it
  const blocklist = useShowBlocklist(room, session);
  const { blocked } = blocklist;

  // The room's music while nobody sings: it goes down under a count-in, comes back after
  // the applause, leaves alone the songs people are about to sing, and closes the night
  // under the credits. A singer whose video is still being copied has not started
  const toSing = useMemo(
    () =>
      queue
        .filter((entry) => entry.status !== 'done')
        .map((entry) => {
          const told = billingOf(entry);
          return {
            title: entry.roulette?.shown ? told.title : entry.source.title,
            artist: told.artist ?? entry.source.artist,
          };
        }),
    [queue]
  );
  // The singer who is next comes up to the song the host picked for them, if any. One on
  // hold is not there to be called: the next is the first who is
  const nextUp = useMemo(() => nextEntry(queue), [queue]);
  const house = useHouseMusic({
    room,
    reloadKey: session,
    onStage: player.current !== null,
    countingIn: player.countingIn,
    waitingForSong: player.trouble?.kind === 'fetching',
    credits: credits?.play ?? null,
    songs: toSing,
    next: nextUp,
    listening: applause.phase?.kind === 'listening',
  });
  const nextSong = nextUp ? walkUpOf(house.music.walkUps, nextUp) : null;
  const nextWalkUp =
    nextUp && nextSong && house.music.downloads
      ? {
          song: houseSongName(nextSong),
          ready: nextSong.status === 'ready',
          standing:
            nextSong.status === 'failed'
              ? (nextSong.error ?? 'It could not be fetched.')
              : nextSong.status === 'ready'
                ? null
                : 'The server is getting it.',
          playing: house.walkUp?.entryId === nextUp.id,
          onCall: () => house.callUp(nextUp),
          onStop: house.stopWalkUp,
        }
      : null;
  // Tonight's singers, for the walk-up songs to be picked by name
  const singersTonight = useMemo(() => {
    const names = new Map<string, string>();
    for (const entry of queue) {
      for (const name of singersOf(entry)) {
        const key = singerKey(name);
        if (key && !names.has(key)) names.set(key, name);
      }
    }
    return [...names.values()];
  }, [queue]);

  // The host's phone: what it asks for is done with the handlers above
  remoteHost.current = useShowRemoteHost({
    queue,
    dispatch: (action) => {
      if (action.type === 'recall') sync.notePutBack(action.id);
      dispatch(action);
    },
    inbox: sync.inbox,
    turns,
    wheel,
    signup,
    player,
    shout,
    house: house.music.downloads
      ? {
          on: house.on,
          volume: house.volume,
          playing: house.sounding && house.track ? houseSongName(house.track) : '',
        }
      : null,
    walkUp:
      nextUp && nextWalkUp
        ? {
            entry: nextUp.id,
            song: nextWalkUp.song,
            ready: nextWalkUp.ready,
            playing: nextWalkUp.playing,
          }
        : null,
    addSinger,
    takeOff,
    hold,
    rename,
    endSong,
    skipSong,
    again: goAgain,
    addSignup,
    turnAway: turnAwayNow,
    spin: (id) => {
      const entry = queueNow.current.find((e) => e.id === id);
      if (entry) roulette.spinFor(entry);
    },
    setTurns,
    setWheel,
    setSignupOpen: (open) => sync.setSignup({ open }),
    setLastCall: (lastCall) => sync.setSignup({ lastCall }),
    setShout,
    setHouseOn: house.setOn,
    setHouseVolume: house.setVolume,
    callUp: (id) => {
      const entry = queueNow.current.find((e) => e.id === id);
      if (entry) house.callUp(entry);
    },
    stopWalkUp: house.stopWalkUp,
    pickVideo,
  });

  // Space plays and pauses the song on stage
  const { toggle } = player;
  const onStage = Boolean(current);

  // The credits: tonight's songs as the server wrote them down, every one of them in the
  // order sung; or the ones still in the queue, where the server has fewer (it could not be
  // reached, or the night is kept in this browser alone). A song takes them down
  const { readNight } = history;
  const lastNight = tonight(pastNights);
  const creditsPlay = useRef(0);
  const rollCredits = useCallback(async () => {
    const written = lastNight ? ((await readNight(lastNight.id)) ?? []) : [];
    const kept = sungInQueue(queueNow.current);
    const made = creditsOf(title, written.length >= kept.length ? written.map(creditOfPast) : kept);
    if (!made) {
      toast.info('Nobody has sung yet tonight');
      return;
    }
    // What the room made of the songs: the most cheered and the loudest applause
    const honours = [...made.honours, ...crowdHonours(crowdNow.current)];
    setCredits({ credits: { ...made, honours }, play: ++creditsPlay.current });
    if (!stage.isOpen) toast.info('The credits roll on the stage window, and none is open');
  }, [lastNight, readNight, title, stage.isOpen, toast]);
  useEffect(() => {
    if (onStage) setCredits(null);
  }, [onStage]);
  useEffect(() => {
    if (!onStage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== ' ' || e.repeat || e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey || isInputElement(e.target)) return;
      // Under a dialog (the stats, signing in again) the key is the dialog's, not the song's
      if (isModalActive()) return;
      // On a button, Space presses the button
      if (e.target instanceof HTMLElement && e.target.closest('button, a, [role="tab"]')) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onStage, toggle]);

  const welcomeLine = (
    <ShowWelcome onTour={() => putWelcomeAway(true)} onDismiss={() => putWelcomeAway(false)} />
  );

  return (
    <div className="flex min-h-screen flex-col bg-theme-bg font-theme-body text-theme-text">
      <header className="border-b-2 border-theme-border pt-[env(safe-area-inset-top,0px)]">
        {worn && <ThemeBulbs theme={worn} className="px-2 pt-2" />}
        <div className="mx-auto flex w-full max-w-screen-2xl flex-wrap items-end gap-x-6 gap-y-3 px-4 py-3 sm:px-8">
          {canLeave && (
            <ShowLeave
              singing={current ? billedName(current) : null}
              onLeave={() => {
                allowLeave();
                window.location.assign(window.location.pathname);
              }}
            />
          )}
          <div data-guide="show-night" className="min-w-[12rem] flex-1 sm:max-w-sm">
            <label htmlFor={titleId} className="block text-sm font-semibold text-theme-text">
              Name of the night
            </label>
            <Input
              id={titleId}
              value={titleText}
              maxLength={60}
              autoComplete="off"
              onChange={(e) => setTitleText(e.target.value)}
              onBlur={() => setTitleText(title)}
            />
          </div>
          <ShowThemePicker
            value={themeId}
            onChange={(next) => setThemeId(cleanShowTheme(next))}
            className="min-w-[10rem]"
          />
          {room !== MAIN_ROOM && (
            <p data-testid="show-room" className="text-sm text-theme-text-muted">
              A separate show ({room}).{' '}
              <a
                href={roomUrl(MAIN_ROOM, window.location)}
                className="inline-flex min-h-[44px] items-center font-semibold text-theme-text underline underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-focus mouse:min-h-[32px]"
              >
                Go to the main show
              </a>
            </p>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <div data-guide="show-header-tools" className="flex flex-wrap items-center gap-3">
              <Button
                variant="ghost"
                className="min-h-[44px]"
                leftIcon={<HelpCircle className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setHelpOpen(true)}
              >
                Help
              </Button>
              {/* What the room has sung is counted from the nights the server keeps */}
              {sync.enabled && (
                <Button
                  variant="ghost"
                  className="min-h-[44px]"
                  leftIcon={<BarChart3 className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => setStatsOpen(true)}
                >
                  Stats
                </Button>
              )}
            </div>
            {stage.canOpen && (
              <div data-guide="show-stage-window" className="flex flex-wrap items-center gap-3">
                {stageBlocked && !stage.isOpen ? (
                  <p
                    role="alert"
                    data-testid="show-stage-blocked"
                    className="max-w-xs text-sm font-semibold text-theme-warning"
                  >
                    {POPUP_BLOCKED}
                  </p>
                ) : (
                  <p role="status" className="text-sm text-theme-text-muted">
                    {stageBehind
                      ? 'The stage window is on an older version'
                      : stage.isOpen
                        ? 'The stage window is open'
                        : 'No stage window yet'}
                  </p>
                )}
                <Button
                  variant="secondary"
                  className="min-h-[44px]"
                  leftIcon={<MonitorUp className="h-4 w-4" aria-hidden="true" />}
                  onClick={offerStageReload ? reloadStage : openStage}
                >
                  {offerStageReload
                    ? 'Reload stage window'
                    : stage.isOpen
                      ? 'Show stage window'
                      : 'Open stage window'}
                </Button>
              </div>
            )}
          </div>
        </div>
      </header>

      <ShowJump targets={JUMP_TARGETS} />

      <main className="mx-auto grid w-full max-w-screen-2xl flex-1 gap-x-10 gap-y-10 px-4 py-6 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <h1 className="sr-only">{title}: host screen</h1>
        <div className="flex min-w-0 flex-col gap-10">
          {onPhone && phoneNote && (
            <ShowPhoneNote
              room={room}
              onDismiss={() => {
                markPhoneNoteRead();
                setPhoneNote(false);
              }}
            />
          )}
          {welcome && !twoColumns && welcomeLine}
          {oldQueue && (
            <div
              role="status"
              data-testid="show-old-queue"
              className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b-2 border-theme-border pb-4"
            >
              <p className="min-w-0 flex-1 text-base text-theme-text">
                {oldQueue.day
                  ? `This queue is from ${oldQueue.day}.`
                  : 'This queue is from an earlier night.'}{' '}
                <span className="text-theme-text-muted">
                  {waiting.length} waiting, {finished.length} sung.
                </span>
              </p>
              {/* Asked once more, as under the queue: it clears everybody and has no undo */}
              <InlineConfirm
                message={newNightQuestion(signUps.length)}
                confirmLabel="Clear the queue"
                keepLabel="Keep the queue"
                onConfirm={newNight}
                renderTrigger={({ ref, onClick }) => (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button ref={ref} variant="primary" className="min-h-[44px]" onClick={onClick}>
                      Start a new night
                    </Button>
                    <Button
                      variant="ghost"
                      className="min-h-[44px]"
                      onClick={() => setOldQueue(null)}
                    >
                      Keep this queue
                    </Button>
                  </div>
                )}
              />
            </div>
          )}
          <ErrorBoundary isolate>
            <div className="flex min-w-0 flex-col gap-3">
              <ShowNowSinging
                player={player}
                next={nextUp}
                held={waiting.length - calledEntries(waiting).length}
                theme={theme}
                onOpenStage={openStage}
                onFinish={endSong}
                onSkip={skipSong}
                onPickVideo={setPickingFor}
                nextNote={nextUp ? noteFor(nextUp) : null}
                walkOn={walkOn}
                onWalkOnChange={stage.canOpen ? setWalkOn : undefined}
                roulette={roulette}
                walkUp={nextWalkUp}
              />
              <ShowUndo step={undoNow} undone={undone} onUndo={takeBack} keys />
            </div>
          </ErrorBoundary>
          {!signup.auto && (
            <ErrorBoundary isolate>
              <ShowSignUps
                signups={signUps}
                onAdd={addSignup}
                onTurnAway={turnAway}
                blocked={blocked}
                taking={signup.open}
              />
            </ErrorBoundary>
          )}
          <ErrorBoundary isolate>
            <ShowQueueList
              waiting={waiting}
              finished={finished}
              videos={videos}
              blocked={blocked}
              busy={onStage}
              onStart={player.start}
              onMove={(id, by) => dispatch({ type: 'move', id, by })}
              onPlace={(id, at) => dispatch({ type: 'place', id, at })}
              onRemove={takeOff}
              onPickVideo={setPickingFor}
              onHold={hold}
              onRename={rename}
              onAgain={goAgain}
              turns={turns}
              onTurnsChange={setTurns}
              firstTimers={signup.first_timers}
              onFirstTimersChange={
                sync.enabled ? (first_timers) => sync.setSignup({ first_timers }) : undefined
              }
              isFirstTimer={firstTimer}
              onFirstTimer={sayFirst}
              walkUpOf={(entry) => walkUpOf(house.music.walkUps, entry)?.title ?? null}
              onClearFinished={() => dispatch({ type: 'clear-finished' })}
              // Offered once at a time: the line above asks the same while it is up
              onNewNight={oldQueue ? undefined : newNight}
              phoneSignUps={signUps.length}
            />
          </ErrorBoundary>
        </div>
        <div className="flex min-w-0 flex-col gap-10">
          {welcome && twoColumns && welcomeLine}
          {copiesFailing && (
            // Said once, where the next song is picked, not once for each singer it fails
            <p
              role="status"
              data-testid="show-copies-failing"
              className="border-b-2 border-theme-border pb-4 text-base text-theme-warning"
            >
              YouTube is not letting this server copy videos right now. A video that says
              &ldquo;Needs a copy first&rdquo; will not play: pick one with no note on its row, or a
              library song.
            </p>
          )}
          <ErrorBoundary isolate>
            <ShowDoorsCheck stageOpen={stage.isOpen} onOpenStage={openStage} />
          </ErrorBoundary>
          <ErrorBoundary isolate>
            <ShowAddSinger
              onAdd={(singer, source, drawn, partners) =>
                joinSinger(singer, source, drawn, undefined, partners)
              }
              onRequest={requestSong}
              blocked={blocked}
              singers={history.singers}
              sungBefore={history.sungBefore}
              tonight={inShow}
              taken={taken}
              wheel={wheel}
              onWheelChange={setWheel}
            />
          </ErrorBoundary>
          {sync.enabled && (
            <ErrorBoundary isolate>
              <ShowSignUpPanel
                signup={signup}
                onChange={sync.setSignup}
                onNewCode={sync.newCode}
                behind={sync.behind}
                behindSaid={sync.behindSaid}
              />
            </ErrorBoundary>
          )}
          {night && !sync.enabled && <ShowNoServer differs={night.differs} />}
          {stage.canOpen && (
            <ErrorBoundary isolate>
              <ShowShoutOut shout={shout} onPut={setShout} onTakeDown={() => setShout(null)} />
            </ErrorBoundary>
          )}
          <ErrorBoundary isolate>
            <ShowHouseMusic house={house} songsFold={folds['house-songs']} />
          </ErrorBoundary>
          {stage.canOpen && (
            <>
              <ErrorBoundary isolate>
                <ShowCrowd
                  cheers={
                    sync.enabled
                      ? {
                          on: cheersOn,
                          onChange: setCheersOn,
                          reachable: signup.open,
                          singer: current ? billedName(current) : null,
                          count: cheersFor(crowd, current?.id),
                        }
                      : undefined
                  }
                  applause={{
                    settings: applauseSettings,
                    onChange: setApplauseSettings,
                    phase: applause.phase,
                    onStop: applause.stop,
                    trouble: micTrouble,
                    stageOpen: stage.isOpen,
                  }}
                />
              </ErrorBoundary>
              <ErrorBoundary isolate>
                <ShowCredits
                  up={credits !== null}
                  sung={sung > 0 || lastNight !== null}
                  onStage={onStage}
                  onRoll={rollCredits}
                  onTakeDown={() => setCredits(null)}
                />
              </ErrorBoundary>
            </>
          )}
          {/* What a venue sets up once, and what it only reads: folded until asked for */}
          <ErrorBoundary isolate>
            <ShowFold fold={folds['walk-ups']}>
              <ShowWalkUps house={house} singers={singersTonight} />
            </ShowFold>
          </ErrorBoundary>
          <ErrorBoundary isolate>
            <ShowFold fold={folds['do-not-play']}>
              <ShowDoNotPlay blocked={blocked} onAdd={blocklist.add} onRemove={blocklist.remove} />
            </ShowFold>
          </ErrorBoundary>
          <ErrorBoundary isolate>
            <ShowFold fold={folds.requests}>
              <ShowRequests requests={requests} />
            </ShowFold>
          </ErrorBoundary>
          {sync.enabled && (
            <ErrorBoundary isolate>
              <ShowFold fold={folds.remote}>
                <ShowRemotePanel room={room} connected={sync.remoteOn} openToAll={openToAll} />
              </ShowFold>
            </ErrorBoundary>
          )}
          <ErrorBoundary isolate>
            <ShowFold fold={folds['past-nights']}>
              <ShowPastNights
                nights={history.nights}
                readNight={history.readNight}
                // A venue's show sign-in reads the history and removes nothing from it
                onRemove={canLeave ? history.remove : undefined}
              />
            </ShowFold>
          </ErrorBoundary>
          <ErrorBoundary isolate>
            <ShowFold fold={folds['most-sung']}>
              <ShowMostSung songs={history.mostSung} />
            </ShowFold>
          </ErrorBoundary>
        </div>
      </main>
      <ShowPickVideo entry={pickingFor} onPick={pickVideo} onClose={() => setPickingFor(null)} />

      {sync.enabled && (
        <ShowStats
          isOpen={statsOpen}
          onClose={() => setStatsOpen(false)}
          room={room}
          // A song just sung is counted once the queue without it is saved, a moment later
          reloadKey={sync.saves}
        />
      )}

      <ShowHelp
        isOpen={helpOpen}
        onClose={() => setHelpOpen(false)}
        onStartTour={() => {
          setHelpOpen(false);
          setTouring(true);
        }}
      />

      {/* No player and no tabs: the room's song keeps playing under the tour */}
      {touring && <GuideTour request={{ tour: 'show' }} onEnd={endTour} />}

      {house.audioProps && (
        <audio
          {...house.audioProps}
          data-testid="show-house-music-audio"
          crossOrigin="use-credentials"
          preload="auto"
          className="hidden"
          aria-hidden="true"
        />
      )}

      {house.walkAudioProps && (
        <audio
          {...house.walkAudioProps}
          data-testid="show-walk-up-audio"
          crossOrigin="use-credentials"
          preload="auto"
          className="hidden"
          aria-hidden="true"
        />
      )}

      {project?.master_audio_url && (
        <audio
          key={project.id}
          ref={audio.audioRef}
          data-testid="show-audio"
          src={project.master_audio_url}
          crossOrigin="use-credentials"
          preload="auto"
          onLoadedMetadata={audio.handleLoadedMetadata}
          {...audioEvents}
          className="hidden"
          aria-hidden="true"
        />
      )}
    </div>
  );
};
