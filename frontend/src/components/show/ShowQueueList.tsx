/**
 * A show's queue: the singers still to go, in order, with the controls to call one, move one
 * and take one off; under it, the singers who have been on, who can go again.
 *
 * A waiting singer is moved by dragging their row (by its grip with a finger, anywhere on it
 * with a mouse) or, one place at a time, with the row's arrow buttons. The first switch under
 * the singers says whether they take turns: where a song that joins the line is put
 * (`showQueue.turnPlace`). It moves nobody who is already waiting.
 *
 * A row starts its singer only while nobody is on: with a song on stage the host ends or
 * skips it first, from "Now singing", so one press on a row cannot cut a singer off. A
 * waiting singer whose song the venue does not take (`utils/showBlocklist`) is marked
 * "Do not play": the host added it, or it joined before the list named it. A song the
 * roulette drew reads "Karaoke roulette" until the wheel has been spun for it.
 *
 * A singer who is called and is not there is put on hold from their row: they keep their
 * place, the row says "On hold", and the singers behind them are called meanwhile. The same
 * button ends the hold when they are back; so does starting their song.
 *
 * On a first-timers night (the second switch under the singers) each row says whether
 * its singer is here for the first time, and a button on the row is the host's word on it:
 * yes or no, whatever the guest's phone or the room's history said. The TV welcomes the
 * ones marked.
 *
 * "Clear the list" and "Start a new night" (everybody, waiting and sung) ask first, in
 * place: neither has an undo.
 *
 * Moved from the keyboard, a singer's arrow keeps the focus as the row moves, so it can be
 * pressed again. An arrow that can go no further (the first singer's up, the last one's
 * down) is marked `aria-disabled`, not disabled: a disabled button drops the focus the
 * moment the singer arrives there. Where the singer now stands is said in a live region.
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Hand,
  Pencil,
  PartyPopper,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import { useFocusKept } from '../../hooks/useFocusKept';
import { useReorderDrag } from '../../hooks/useReorderDrag';
import { videoNote, type ShowVideoInfo } from '../../hooks/useShowVideos';
import { newNightQuestion } from '../../utils/showNight';
import { cn } from '../../utils/cn';
import { focusRing } from '../ui/variants';
import { ordinal } from '../../utils/format';
import { blockedBy, doNotPlayNote, type BlockEntry } from '../../utils/showBlocklist';
import { billedName, calledEntries, type ShowEntry } from '../../utils/showQueue';
import { ROULETTE_NAME, isRouletteHidden } from '../../utils/showRoulette';
import { Button, IconButton, InlineConfirm, Switch } from '../ui';
import { ShowRenameSinger } from './ShowRenameSinger';

export interface ShowQueueListProps {
  waiting: ShowEntry[];
  finished: ShowEntry[];
  videos: Record<string, ShowVideoInfo>;
  /** The venue's do-not-play list: a waiting singer's song that matches it is marked. */
  blocked?: readonly BlockEntry[];
  /** Somebody is on stage: the rows offer no Start until their song is ended or skipped. */
  busy: boolean;
  onStart: (entry: ShowEntry) => void;
  onMove: (id: string, by: -1 | 1) => void;
  /** A singer's row was dropped at a place in the queue; 0 is the head of the line. */
  onPlace: (id: string, at: number) => void;
  onRemove: (id: string) => void;
  /** Opens the search for another video, for a waiting singer whose video cannot be played. */
  onPickVideo?: (entry: ShowEntry) => void;
  /** Puts a waiting singer who is not there on hold, or ends that; without it the rows have
   *  no button for it. */
  onHold?: (id: string, on: boolean) => void;
  /** Gives a waiting singer another name, to tell two of one name apart; without it the
   *  rows have no button for it. */
  onRename?: (id: string, singer: string) => void;
  onAgain: (id: string) => void;
  onClearFinished: () => void;
  /** Empties the queue and the list of who has sung; without it the list does not offer to. */
  onNewNight?: () => void;
  /** How many sign-ups from phones a new night would clear with the queue: its question
   *  says so. */
  phoneSignUps?: number;
  /** Whether a song that joins the line is put by turns; without `onTurnsChange` the list
   *  has no switch for it. */
  turns?: boolean;
  onTurnsChange?: (turns: boolean) => void;
  /** Whether it is a first-timers night; without `onFirstTimersChange` the list has no
   *  switch for it. */
  firstTimers?: boolean;
  onFirstTimersChange?: (on: boolean) => void;
  /** Whether a waiting singer is here for the first time, as the rows say it on a
   *  first-timers night. */
  isFirstTimer?: (entry: ShowEntry) => boolean;
  /** The host says a waiting singer is, or is not, here for the first time; without it
   *  the rows have no button for it. */
  onFirstTimer?: (id: string, on: boolean) => void;
  /** The song a waiting singer walks up to, when the host picked one: said on their row. */
  walkUpOf?: (entry: ShowEntry) => string | null;
  /** The heading of the panel that says who is on: where the focus goes once a row's
   *  Start has put its singer there. */
  nowHeadingId?: string;
}

// A row wraps at any width: its buttons go under the singer once the name would be left
// less than 10rem. Held on one line from the `sm` width up, the buttons took their 300 px
// first and the name got what was left, as little as a few letters.
const row = 'flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-theme-border-subtle py-2';
const heading = 'ks-display text-[28px] font-black text-theme-text focus:outline-none';
/** A row takes the focus only when the row that had it has left: it is no tab stop. */
const rowFocus =
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-theme-focus';

const SongLine: React.FC<{
  entry: ShowEntry;
  note?: string | null;
  /** That the venue does not take the song, in words. */
  warning?: string | null;
  /** The song the singer walks up to. */
  walkUp?: string | null;
  /** The singer is here for the first time, on a first-timers night. */
  first?: boolean;
  /** Opens the search for another video, where the note says this one cannot be played. */
  onPickVideo?: () => void;
}> = ({ entry, note, warning, walkUp, first, onPickVideo }) => (
  <div className="min-w-0 flex-1 basis-40">
    {/* Who is next is read from here: whole, on a second line if it must */}
    <p className="break-words text-base font-semibold text-theme-text">{billedName(entry)}</p>
    {first && (
      <p data-testid="queue-first-timer" className="text-sm font-semibold text-theme-text">
        First time here
      </p>
    )}
    {entry.hold && (
      <p data-testid="queue-on-hold" className="text-sm font-semibold text-theme-warning">
        On hold
      </p>
    )}
    {isRouletteHidden(entry) ? (
      // The wheel's secret until it is spun, on this screen too
      <p className="truncate text-sm text-theme-text-muted">{ROULETTE_NAME}</p>
    ) : (
      <p className="truncate text-sm text-theme-text-muted">
        {entry.source.title}
        {entry.source.kind === 'library' && entry.source.artist ? ` · ${entry.source.artist}` : ''}
        {entry.source.kind === 'youtube' ? ' · Video' : ''}
      </p>
    )}
    {walkUp && (
      <p data-testid="queue-walk-up" className="truncate text-sm text-theme-text-muted">
        Walks up to {walkUp}
      </p>
    )}
    {note && <p className="text-sm text-theme-warning">{note}</p>}
    {/* The note says to pick another video: this is what picks one */}
    {onPickVideo && note?.includes('Pick another video') && (
      <button
        type="button"
        onClick={onPickVideo}
        aria-label={`Pick another video for ${billedName(entry)}`}
        data-testid="queue-pick-video"
        className={cn(
          'inline-flex min-h-[44px] items-center text-sm font-semibold text-theme-text underline underline-offset-4 mouse:min-h-[32px]',
          focusRing
        )}
      >
        Pick another video
      </button>
    )}
    {warning && (
      <p
        data-testid="queue-warning"
        className="break-words text-sm font-semibold text-theme-warning"
      >
        {warning}
      </p>
    )}
  </div>
);

function refusedNote(blocked: readonly BlockEntry[], entry: ShowEntry): string | null {
  // Said of a song the wheel has not told, too: the venue's list comes before the surprise
  const refused = blockedBy(blocked, entry.source.title, entry.source.artist);
  return refused ? doNotPlayNote(refused) : null;
}

export const ShowQueueList: React.FC<ShowQueueListProps> = ({
  waiting,
  finished,
  videos,
  blocked = [],
  busy,
  onStart,
  onPickVideo,
  onMove,
  onPlace,
  onRemove,
  onHold,
  onRename,
  onAgain,
  onClearFinished,
  onNewNight,
  phoneSignUps = 0,
  turns = false,
  onTurnsChange,
  firstTimers = false,
  onFirstTimersChange,
  isFirstTimer,
  onFirstTimer,
  walkUpOf,
  nowHeadingId = 'show-now-heading',
}) => {
  // A row that leaves the list (its singer taken off, started, or going again) takes the
  // pressed button with it: the focus goes to the row now in its place, or to the heading
  const keepFocus = useFocusKept();
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const sungList = useRef<HTMLUListElement>(null);
  const rowAt = (list: HTMLElement | null, at: number) =>
    list ? ((list.children[Math.min(at, list.children.length - 1)] ?? null) as HTMLElement) : null;
  const takeOff = (id: string, at: number) => {
    keepFocus(() => rowAt(listRef.current, at) ?? queueHeading.current);
    onRemove(id);
  };
  const start = (entry: ShowEntry) => {
    keepFocus(() => document.getElementById(nowHeadingId) ?? queueHeading.current);
    onStart(entry);
  };
  const again = (id: string, at: number) => {
    keepFocus(() => rowAt(sungList.current, at) ?? queueHeading.current);
    onAgain(id);
  };
  // The move just asked for: once the list has it, the new place is said and the arrow
  // that was pressed gets the focus back if the move took it
  const moved = useRef<{ id: string; by: -1 | 0 | 1 } | null>(null);
  const [said, setSaid] = useState('');
  const { listRef, draggingId, rowProps, placeOf } = useReorderDrag<HTMLOListElement>({
    ids: waiting.map((entry) => entry.id),
    onReorder: (id, at) => {
      moved.current = { id, by: 0 };
      onPlace(id, at);
    },
  });
  const move = (id: string, index: number, by: -1 | 1) => {
    // The first singer cannot go up, nor the last one down
    if (by < 0 ? index === 0 : index === waiting.length - 1) return;
    moved.current = { id, by };
    onMove(id, by);
  };
  const hold = (entry: ShowEntry) => {
    const on = !entry.hold;
    onHold?.(entry.id, on);
    setSaid(
      on
        ? `${billedName(entry)} is on hold and keeps their place`
        : `${billedName(entry)} is back in the line`
    );
  };
  // The row whose singer is being given another name: its form is in place of its buttons
  const [renaming, setRenaming] = useState<string | null>(null);
  const stillWaiting = renaming !== null && waiting.some((entry) => entry.id === renaming);
  useEffect(() => {
    // A singer who left the waiting list (started, turned away) and comes back (Again, Undo)
    // is not asked for another name by a form left open
    if (renaming !== null && !stillWaiting) setRenaming(null);
  }, [renaming, stillWaiting]);
  const toRenameButton = (id: string) => () =>
    listRef.current?.querySelector<HTMLElement>(`[data-rename="${id}"]`);
  const rename = (entry: ShowEntry, singer: string) => {
    keepFocus(toRenameButton(entry.id));
    setRenaming(null);
    onRename?.(entry.id, singer);
    setSaid(`${entry.singer} is now ${singer}`);
  };
  const stopRenaming = (entry: ShowEntry) => {
    keepFocus(toRenameButton(entry.id));
    setRenaming(null);
  };
  // Only a first-timers night says who is new, and asks the host
  const firstOf = (entry: ShowEntry) => firstTimers && isFirstTimer?.(entry) === true;
  const sayFirst = (entry: ShowEntry) => {
    const on = !firstOf(entry);
    onFirstTimer?.(entry.id, on);
    setSaid(
      on
        ? `${billedName(entry)} is singing here for the first time`
        : `${billedName(entry)} has sung here before`
    );
  };
  const held = waiting.length - calledEntries(waiting).length;
  const order = waiting.map((entry) => entry.id).join(' ');
  useLayoutEffect(() => {
    const last = moved.current;
    if (!last) return;
    moved.current = null;
    const at = waiting.findIndex((entry) => entry.id === last.id);
    if (at < 0) return;
    setSaid(`${billedName(waiting[at])} is now ${ordinal(at + 1)} of ${waiting.length}`);
    if (last.by === 0) return;
    const focused = document.activeElement;
    if (focused && focused !== document.body) return;
    const arrows = listRef.current?.querySelectorAll<HTMLElement>('[data-move]') ?? [];
    for (const arrow of Array.from(arrows)) {
      if (arrow.dataset.move === `${last.id}:${last.by}`) arrow.focus();
    }
    // Run when the order changes; `waiting` is read as it is then
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="show-queue-heading" data-guide="show-queue">
        <h2 id="show-queue-heading" ref={queueHeading} tabIndex={-1} className={heading}>
          Queue
          <span className="ml-2 font-theme-body text-base font-semibold normal-case tabular-nums text-theme-text-muted">
            {waiting.length}
          </span>
          {held > 0 && (
            <span
              data-testid="show-queue-held"
              className="ml-2 font-theme-body text-base font-semibold normal-case tabular-nums text-theme-warning"
            >
              {held} on hold
            </span>
          )}
        </h2>
        <p role="status" aria-live="polite" data-testid="show-queue-said" className="sr-only">
          {said}
        </p>
        {waiting.length === 0 ? (
          <p className="border-b border-theme-border-subtle py-3 text-sm text-theme-text-muted">
            Nobody is waiting. Add a singer and their song.
          </p>
        ) : (
          <ol ref={listRef} data-testid="show-queue">
            {waiting.map((entry, index) => (
              <li
                key={entry.id}
                data-queue-entry={entry.id}
                {...rowProps(entry.id, index)}
                className={cn(
                  row,
                  'cursor-grab select-none',
                  rowFocus,
                  draggingId === entry.id
                    ? 'relative z-10 cursor-grabbing border-theme-border bg-theme-surface-raised outline outline-2 outline-theme-border'
                    : draggingId &&
                        'transition-transform duration-150 motion-reduce:transition-none'
                )}
                data-testid="show-queue-row"
                data-dragging={draggingId === entry.id || undefined}
                tabIndex={-1}
              >
                <span
                  data-drag-handle
                  className="flex min-h-[44px] min-w-[44px] shrink-0 touch-none items-center gap-0.5 text-sm tabular-nums text-theme-text-muted"
                >
                  <GripVertical className="h-4 w-4" aria-hidden="true" />
                  <span className="w-6 text-right">{placeOf(index) + 1}</span>
                </span>
                <SongLine
                  entry={entry}
                  note={
                    entry.source.kind === 'youtube' ? videoNote(videos[entry.source.videoId]) : null
                  }
                  warning={refusedNote(blocked, entry)}
                  walkUp={walkUpOf?.(entry)}
                  first={firstOf(entry)}
                  onPickVideo={onPickVideo ? () => onPickVideo(entry) : undefined}
                />
                {renaming === entry.id && onRename ? (
                  <ShowRenameSinger
                    entry={entry}
                    onSave={(singer) => rename(entry, singer)}
                    onCancel={() => stopRenaming(entry)}
                  />
                ) : (
                  <div className="flex min-w-0 flex-wrap items-center gap-1">
                    {!busy && (
                      <Button
                        variant="secondary"
                        className="min-h-[44px]"
                        leftIcon={<Play className="h-4 w-4" aria-hidden="true" />}
                        aria-label={`Start ${billedName(entry)}`}
                        onClick={() => start(entry)}
                      >
                        Start
                      </Button>
                    )}
                    <IconButton
                      icon={<ArrowUp className="h-4 w-4" aria-hidden="true" />}
                      label={`Move ${billedName(entry)} up`}
                      className="min-h-[44px] min-w-[44px]"
                      aria-disabled={index === 0 || undefined}
                      data-move={`${entry.id}:-1`}
                      onClick={() => move(entry.id, index, -1)}
                    />
                    <IconButton
                      icon={<ArrowDown className="h-4 w-4" aria-hidden="true" />}
                      label={`Move ${billedName(entry)} down`}
                      className="min-h-[44px] min-w-[44px]"
                      aria-disabled={index === waiting.length - 1 || undefined}
                      data-move={`${entry.id}:1`}
                      onClick={() => move(entry.id, index, 1)}
                    />
                    {onHold && (
                      <IconButton
                        icon={<Hand className="h-4 w-4" aria-hidden="true" />}
                        label={
                          entry.hold
                            ? `${billedName(entry)} is back`
                            : `Put ${billedName(entry)} on hold`
                        }
                        className={cn(
                          'min-h-[44px] min-w-[44px]',
                          entry.hold && 'text-theme-warning'
                        )}
                        data-hold={entry.hold ? 'on' : 'off'}
                        onClick={() => hold(entry)}
                      />
                    )}
                    {firstTimers && onFirstTimer && (
                      <IconButton
                        icon={<PartyPopper className="h-4 w-4" aria-hidden="true" />}
                        label={`First time here: ${billedName(entry)}`}
                        aria-pressed={firstOf(entry)}
                        className={cn(
                          'min-h-[44px] min-w-[44px]',
                          firstOf(entry) && 'text-theme-accent'
                        )}
                        data-first={firstOf(entry) ? 'on' : 'off'}
                        onClick={() => sayFirst(entry)}
                      />
                    )}
                    {onRename && (
                      <IconButton
                        icon={<Pencil className="h-4 w-4" aria-hidden="true" />}
                        label={`Rename ${entry.singer}`}
                        className="min-h-[44px] min-w-[44px]"
                        data-rename={entry.id}
                        onClick={() => setRenaming(entry.id)}
                      />
                    )}
                    <IconButton
                      icon={<X className="h-4 w-4" aria-hidden="true" />}
                      label={`Take ${billedName(entry)} off the queue`}
                      className="min-h-[44px] min-w-[44px]"
                      onClick={() => takeOff(entry.id, index)}
                    />
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
        {/* Set once a night, so under the singers: between the heading and the first of them
            they cost a row of every screen the queue is read from */}
        {(onTurnsChange || onFirstTimersChange) && (
          <div
            className="mt-3 flex flex-col gap-x-8 gap-y-1 sm:flex-row"
            data-testid="show-queue-rules"
          >
            {onTurnsChange && (
              <Switch
                checked={turns}
                onChange={onTurnsChange}
                label="Take turns"
                description="Everyone waiting sings before anyone sings again"
                testId="show-turns"
                className="w-full sm:w-auto"
              />
            )}
            {onFirstTimersChange && (
              <Switch
                checked={firstTimers}
                onChange={onFirstTimersChange}
                label="First-timers night"
                description="The TV welcomes anyone singing here for the first time"
                testId="show-first-timers"
                className="w-full sm:w-auto"
              />
            )}
          </div>
        )}
      </section>

      {finished.length > 0 && (
        <section aria-labelledby="show-sung-heading">
          <div className="flex items-end justify-between gap-3">
            <h2 id="show-sung-heading" className={heading}>
              Sung tonight
            </h2>
            <InlineConfirm
              message="Clear the list of who has sung? They cannot be put back from it after."
              confirmLabel="Clear it"
              keepLabel="Keep the list"
              onConfirm={onClearFinished}
              renderTrigger={({ ref, onClick }) => (
                <Button ref={ref} variant="ghost" className="min-h-[44px]" onClick={onClick}>
                  Clear the list
                </Button>
              )}
            />
          </div>
          <ul ref={sungList} data-testid="show-sung">
            {finished.map((entry, index) => (
              <li key={entry.id} tabIndex={-1} className={cn(row, rowFocus)}>
                <SongLine entry={entry} note={entry.status === 'skipped' ? 'Skipped' : null} />
                <Button
                  variant="ghost"
                  className="min-h-[44px] shrink-0"
                  leftIcon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                  aria-label={`Again: put ${billedName(entry)} back in the queue`}
                  onClick={() => again(entry.id, index)}
                >
                  Again
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {onNewNight && !busy && waiting.length + finished.length > 0 && (
        <div>
          <InlineConfirm
            message={newNightQuestion(phoneSignUps)}
            confirmLabel="Clear the queue"
            keepLabel="Keep the queue"
            onConfirm={onNewNight}
            renderTrigger={({ ref, onClick }) => (
              <Button ref={ref} variant="ghost" className="min-h-[44px]" onClick={onClick}>
                Start a new night
              </Button>
            )}
          />
        </div>
      )}
    </div>
  );
};
