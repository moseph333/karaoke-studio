/**
 * The remote (`/?remote=1`): the show, run from the host's phone.
 *
 * The karaoke computer's host screen plays the songs and keeps the queue. This screen has no
 * player and writes no queue: it reads the night the host screen saved and what that screen
 * says of its player (`useShowRemote`), and every press is a command the host screen carries
 * out as if its own button had been pressed (`utils/showRemote`). What was asked for is
 * shown at once, and the night the server holds a moment later.
 *
 * It is laid out for one hand at a bar. Who is on is at the top, and Play or Pause and
 * "Song is over" stay in sight as the page is scrolled (`RemoteNowSinging`); the last song
 * ended or singer taken off can be put back from under it until the next song (`ShowUndo`);
 * under it are three tabs: the queue (with the sign-ups guests left), Add a singer (the
 * host screen's own, so a song is searched for and picked the same way), and the things
 * for the room (sign-up by phone with its last call, a shout-out, the house music). The lists are the host screen's components:
 * a song the roulette drew is "Karaoke roulette" here too, and a song the venue does not
 * take is marked.
 *
 * Without a host screen there is nobody to ask: the screen says so, and offers the way to
 * open one.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useShowBlocklist } from '../../hooks/useShowBlocklist';
import { useShowHistory } from '../../hooks/useShowHistory';
import { useShowRemote } from '../../hooks/useShowRemote';
import { useShowThemeOnPage } from '../../hooks/useShowThemeOnPage';
import { useShowUndo } from '../../hooks/useShowUndo';
import { useShowVideos } from '../../hooks/useShowVideos';
import { useSignUpNotice } from '../../hooks/useSignUpNotice';
import { useSongRequests } from '../../hooks/useSongRequests';
import { useToast } from '../../hooks/useToast';
import { useTurnAway } from '../../hooks/useTurnAway';
import { cn } from '../../utils/cn';
import { FeedbackButton } from '../feedback/FeedbackButton';
import { joinUrl, joinUrlShown } from '../../utils/joinLink';
import { CLOSING_SIGNUP_NOTE, type ShowSignup } from '../../utils/showNight';
import {
  billedName,
  calledEntries,
  cleanPartners,
  finishedEntries,
  joinedNote,
  newEntryId,
  nextEntry,
  playingEntry,
  waitingEntries,
  type ShowEntry,
  type ShowQueue,
  type ShowSource,
} from '../../utils/showQueue';
import { besideByPlace, besideByStep } from '../../utils/showRemote';
import { MAIN_ROOM, roomUrl, showRoom } from '../../utils/showRoom';
import { DEFAULT_WHEEL, rouletteTaken, type ShowRoulette } from '../../utils/showRoulette';
import { showTheme } from '../../utils/showThemes';
import { ThemeBulbs } from '../show-theme/ThemeBulbs';
import { ShowAddSinger } from '../show/ShowAddSinger';
import { ShowLastCall } from '../show/ShowLastCall';
import { ShowQueueList } from '../show/ShowQueueList';
import { ShowShoutOut } from '../show/ShowShoutOut';
import { ShowSignUps } from '../show/ShowSignUps';
import { ShowUndo } from '../show/ShowUndo';
import { Switch, Tabs } from '../ui';
import { QrCode } from '../ui/QrCode';
import { focusRing } from '../ui/variants';
import { RemoteHouseMusic } from './RemoteHouseMusic';
import { RemoteNowSinging } from './RemoteNowSinging';
import { ShowPickVideo } from '../show/ShowPickVideo';

const NO_QUEUE: ShowQueue = [];
const NO_SIGNUPS: ShowSignup[] = [];

type RemoteTab = 'queue' | 'add' | 'room';
const tabId = (tab: RemoteTab) => `remote-tab-${tab}`;
const panelId = (tab: RemoteTab) => `remote-panel-${tab}`;

export interface RemoteScreenProps {
  /** Goes up each time the host signs in while the screen is open (`useShowAuth`). */
  session?: number;
}

export const RemoteScreen: React.FC<RemoteScreenProps> = ({ session = 0 }) => {
  const { toast } = useToast();
  const [room] = useState(() => showRoom());
  const [tab, setTab] = useState<RemoteTab>('queue');
  const [pickingFor, setPickingFor] = useState<ShowEntry | null>(null);
  const refused = useCallback((message: string) => toast.warning(message), [toast]);
  const { night, away, send } = useShowRemote({ session, onRefused: refused });

  const title = night?.title ?? 'Karaoke night';
  useShowThemeOnPage(night?.theme ?? '');
  const worn = showTheme(night?.theme ?? '');
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · Remote`;
    return () => {
      document.title = previous;
    };
  }, [title]);

  const queue = night?.queue ?? NO_QUEUE;
  const inbox = night?.inbox ?? NO_SIGNUPS;
  const turns = night?.turns ?? true;
  const wheel = night?.wheel ?? DEFAULT_WHEEL;
  const current = useMemo(() => playingEntry(queue), [queue]);
  const waiting = useMemo(() => waitingEntries(queue), [queue]);
  const finished = useMemo(() => finishedEntries(queue), [queue]);
  const taken = useMemo(() => rouletteTaken(queue), [queue]);
  const sung = useMemo(() => queue.filter((entry) => entry.status === 'done').length, [queue]);

  // What the host screen's lists are told of, read here the same way
  const videoIds = useMemo(() => {
    const ids = new Set<string>();
    for (const entry of queue) {
      if (entry.source.kind === 'youtube' && entry.status !== 'done') {
        ids.add(entry.source.videoId);
      }
    }
    return Array.from(ids);
  }, [queue]);
  const { videos } = useShowVideos(videoIds);
  const history = useShowHistory(room, session, sung);
  const tonight = useMemo(
    () => ({ queue, inbox, singers: history.singers }),
    [queue, inbox, history.singers]
  );
  const { blocked } = useShowBlocklist(room, session);
  const { ask } = useSongRequests(session, { refreshOnFocus: true });

  // --- The song on stage -----------------------------------------------------------------
  // Ending or skipping a song with a thumb is easily done by mistake: the toast takes it
  // back, as the host screen's does, and the singer is called next again. The last such
  // action also stays under Now singing after its toast has left, until the next song
  const recall = useCallback(
    (id: string, head: boolean) =>
      send(head ? { name: 'recall', entry: id, head: true } : { name: 'recall', entry: id }),
    [send]
  );
  const undo = useShowUndo({ queue, onNowId: current?.id ?? null, recall });
  const { offer } = undo;
  const offStage = useCallback(
    (entry: ShowEntry, how: 'end' | 'skip') => {
      if (!send({ name: how, entry: entry.id })) return;
      const said =
        how === 'end' ? `${billedName(entry)}’s song is over` : `${billedName(entry)} skipped`;
      offer(entry, said, true);
    },
    [send, offer]
  );

  // --- The queue -------------------------------------------------------------------------
  const takeOff = useCallback(
    (id: string) => {
      const entry = queue.find((e) => e.id === id);
      if (!send({ name: 'take-off', entry: id }) || !entry) return;
      offer(entry, `${billedName(entry)} is off the queue`, false);
    },
    [queue, send, offer]
  );
  // A singer is moved beside another singer, not by a count of places: the host screen's
  // line may have changed by the time it hears
  const move = useCallback(
    (id: string, beside: { anchor: string; after: boolean } | null) => {
      if (beside) send({ name: 'move', entry: id, ...beside });
    },
    [send]
  );
  const waitingIds = useMemo(() => waiting.map((entry) => entry.id), [waiting]);

  const addSinger = useCallback(
    (singer: string, source: ShowSource, drawn?: ShowRoulette, partners?: string[]) => {
      const others = cleanPartners(partners ?? [], singer);
      const said = joinedNote(queue, singer, turns, others);
      const added = send({
        name: 'add',
        entry: newEntryId(),
        singer,
        source,
        ...(others.length > 0 ? { partners: others } : {}),
        ...(drawn ? { roulette: drawn } : {}),
      });
      // Said under Add a singer's heading, where the thumb is
      return added ? said : undefined;
    },
    [queue, turns, send]
  );
  const addSignup = useCallback(
    (signup: ShowSignup) => {
      const said = joinedNote(queue, signup.singer, turns, signup.partners);
      if (send({ name: 'signup-add', entry: signup.id })) toast.success(said);
    },
    [queue, turns, send, toast]
  );
  // Hidden under a notice with Undo; the host screen is asked when that notice leaves
  const { hidden: turnedAway, turnAway } = useTurnAway(
    useCallback(
      (signup: ShowSignup) => void send({ name: 'signup-turn-away', entry: signup.id }),
      [send]
    )
  );
  const signUps = useMemo(
    () => (turnedAway.size === 0 ? inbox : inbox.filter((e) => !turnedAway.has(e.id))),
    [inbox, turnedAway]
  );

  // A song nobody could find goes on the server's request list, with who asked and where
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

  const signup = night?.signup;
  const waitingSignups = signup && !signup.auto ? signUps.length : 0;
  // A sign-up that waits for the host is said as it arrives, whichever tab is up
  useSignUpNotice(inbox, signup ? !signup.auto : false);
  const tabs = [
    {
      id: 'queue' as const,
      label: 'Queue',
      controls: panelId('queue'),
      testId: 'remote-tab-queue',
      badge:
        waitingSignups > 0 ? (
          <span className="font-theme-body text-base font-semibold normal-case tabular-nums text-theme-accent">
            +{waitingSignups}
            <span className="sr-only"> signed up by phone</span>
          </span>
        ) : undefined,
    },
    {
      id: 'add' as const,
      label: 'Add a singer',
      controls: panelId('add'),
      testId: 'remote-tab-add',
    },
    {
      id: 'room' as const,
      label: 'The room',
      controls: panelId('room'),
      testId: 'remote-tab-room',
    },
  ];
  const panel = (id: RemoteTab) => ({
    id: panelId(id),
    role: 'tabpanel' as const,
    'aria-labelledby': tabId(id),
    // Kept mounted, so a name half typed in Add a singer outlasts a look at the queue. The
    // attribute takes it out of the accessibility tree; the class wins over `flex`
    hidden: tab !== id,
    className: cn('flex-col gap-8', tab === id ? 'flex' : 'hidden'),
  });
  const guestUrl = signup?.open && signup.code ? joinUrl(signup.code, window.location) : null;

  return (
    <div className="flex min-h-screen flex-col bg-theme-bg font-theme-body text-theme-text">
      <header className="border-b-2 border-theme-border pt-[env(safe-area-inset-top,0px)]">
        {worn && <ThemeBulbs theme={worn} className="px-2 pt-2" />}
        <div className="mx-auto w-full max-w-screen-md px-4 py-3 sm:px-8">
          <p className="text-sm font-semibold uppercase tracking-wide text-theme-text-muted">
            Remote{room !== MAIN_ROOM ? ` · ${room}` : ''}
          </p>
          <h1 className="ks-display break-words text-[32px] font-black leading-[0.95] text-theme-text">
            {title}
          </h1>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-screen-md flex-1 flex-col gap-6 px-4 py-5 pb-[calc(env(safe-area-inset-bottom,0px)+2rem)] sm:px-8">
        {night === null ? (
          <p role="status" data-testid="remote-finding" className="text-lg text-theme-text-muted">
            {away ? 'The server is not answering. Still trying.' : 'Finding the show…'}
          </p>
        ) : (
          <>
            {!night.hostOn && (
              <div
                role="alert"
                data-testid="remote-no-host"
                className="border-b-2 border-theme-border pb-4 text-base text-theme-warning"
              >
                <p>
                  No host screen is running the show, so nothing can be started from here. Open the
                  show on the karaoke computer: this phone steers that screen. If a song is still
                  playing in the room, leave it be: this phone steers again as soon as that screen
                  answers.
                </p>
                <a
                  href={roomUrl(room, window.location)}
                  className={cn(
                    'inline-flex min-h-[44px] items-center font-semibold text-theme-text underline underline-offset-4',
                    focusRing
                  )}
                >
                  Run the show on this screen instead
                </a>
              </div>
            )}

            <RemoteNowSinging
              current={current}
              next={nextEntry(queue)}
              held={waiting.length - calledEntries(waiting).length}
              status={night.hostOn ? night.status : null}
              statusAt={night.statusAt}
              onCommand={send}
              onPickVideo={current ? () => setPickingFor(current) : undefined}
              walkUp={night.hostOn ? (night.status?.walkUp ?? null) : null}
              onFinish={(entry) => offStage(entry, 'end')}
              onSkip={(entry) => offStage(entry, 'skip')}
              hostAway={!night.hostOn}
            />
            <ShowUndo step={undo.step} undone={undo.undone} onUndo={undo.takeBack} />

            <Tabs
              items={tabs}
              value={tab}
              onChange={setTab}
              ariaLabel="The show"
              getTabId={tabId}
              fullWidth
              className="gap-x-4"
            />

            <div {...panel('queue')}>
              {!night.signup.auto && (
                <ShowSignUps
                  signups={signUps}
                  onAdd={addSignup}
                  onTurnAway={turnAway}
                  blocked={blocked}
                  taking={night.signup.open}
                />
              )}
              <ShowQueueList
                waiting={waiting}
                finished={finished}
                videos={videos}
                blocked={blocked}
                busy={current !== null}
                nowHeadingId="remote-now-heading"
                onStart={(entry) => send({ name: 'start', entry: entry.id })}
                onMove={(id, by) => move(id, besideByStep(waitingIds, id, by))}
                onPlace={(id, at) => move(id, besideByPlace(waitingIds, id, at))}
                onRemove={takeOff}
                onHold={(id, on) => send({ name: 'hold', entry: id, on })}
                onRename={(id, singer) => send({ name: 'rename', entry: id, singer })}
                onAgain={(id) => send({ name: 'again', entry: id })}
                turns={turns}
                onTurnsChange={(on) => send({ name: 'turns', on })}
                onClearFinished={() => send({ name: 'clear-finished' })}
              />
            </div>

            <div {...panel('add')}>
              <ShowAddSinger
                onAdd={addSinger}
                onRequest={requestSong}
                blocked={blocked}
                singers={history.singers}
                sungBefore={history.sungBefore}
                tonight={tonight}
                taken={taken}
                wheel={wheel}
                onWheelChange={(picked) => send({ name: 'wheel', wheel: picked })}
              />
            </div>

            <div {...panel('room')}>
              <section aria-labelledby="remote-signup-heading" data-testid="remote-signup">
                <h2
                  id="remote-signup-heading"
                  className="ks-display text-[28px] font-black text-theme-text"
                >
                  Sign up by phone
                </h2>
                <p className="text-sm text-theme-text-muted">
                  Guests scan a code, type their name and pick their song.
                </p>
                <Switch
                  className="mt-3"
                  checked={night.signup.open}
                  onChange={(on) => send({ name: 'signup', on })}
                  label="Take sign-ups by phone"
                  description={night.signup.open ? CLOSING_SIGNUP_NOTE : undefined}
                  testId="remote-signup-open"
                />
                {night.signup.open && (
                  // A length of time goes to the host screen, whose clock is not this phone's
                  <div className="mt-3">
                    <ShowLastCall
                      lastCall={night.signup.lastCall}
                      onChange={(lastCall) =>
                        send(
                          lastCall === null
                            ? { name: 'last-call', seconds: 0, off: true }
                            : {
                                name: 'last-call',
                                seconds: Math.max(0, Math.round((lastCall - Date.now()) / 1000)),
                                at: lastCall,
                              }
                        )
                      }
                    />
                  </div>
                )}
                {guestUrl && (
                  // A guest at the bar scans it off the host's phone
                  <div className="mt-3 flex flex-wrap items-start gap-4">
                    <QrCode
                      value={guestUrl}
                      label="The sign-up code, for a guest to scan"
                      testId="remote-signup-qr"
                      className="h-36 w-36 shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className="text-sm text-theme-text-muted">
                        Hold this up for a guest to scan, or they open:
                      </p>
                      <p className="break-all font-mono text-sm text-theme-text">
                        {joinUrlShown(guestUrl)}
                      </p>
                    </div>
                  </div>
                )}
              </section>
              <ShowShoutOut
                shout={night.status?.shout ?? null}
                onPut={(shout) =>
                  send({ name: 'shout', text: shout.text, confetti: shout.confetti })
                }
                onTakeDown={() => send({ name: 'shout-down' })}
              />
              {night.hostOn && night.status?.house && (
                <RemoteHouseMusic house={night.status.house} onCommand={send} />
              )}
            </div>
          </>
        )}
        <FeedbackButton screen="remote" />
      </main>
      <ShowPickVideo
        entry={pickingFor}
        onPick={(entry: ShowEntry, source: ShowSource) => {
          setPickingFor(null);
          send({ name: 'swap', entry: entry.id, source });
        }}
        onClose={() => setPickingFor(null)}
      />
    </div>
  );
};
