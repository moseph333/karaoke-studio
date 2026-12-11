/**
 * The stage window's cards: what the room sees when no song is on. Without a show it is the
 * app's name; a show names the night and who is coming up, and calls the next singer. While
 * the host takes sign-ups by phone and shows the code on the TV, each card carries it in a
 * corner as a QR. A night with a theme has its cards dressed in it (`ThemedCard`):
 * the theme's colours, bulbs along the edges and pieces drifting behind the words.
 *
 * Three things make a moment of it. The card that calls a singer says what the room's
 * history knows of them (`note`: "First time here", "10th song here"); on a first-timers
 * night a first-timer (`first`) is welcomed instead, with confetti. When the host starts
 * their song the walk-on card counts them in: 3, 2, 1, to the moment the host screen starts
 * the song (`until`, read off the one clock both windows share). And a shout-out the host
 * typed ("Happy birthday Sam!") heads the cards between songs, with confetti when asked:
 * flat pieces in the look's own colours that fall behind the words, never across them, and
 * none at all for somebody who asked their computer for less motion.
 *
 * Every size is in u, a share of the screen (`cardType`), and a name is set as large as its
 * length allows, so a card reads the same on a 720p TV as on a large one and nothing on it
 * runs off the screen. A card that carries the code keeps a column of its own for it on the
 * right: the words are centred in what is left, and never run under the code.
 */

import React, { useEffect, useState } from 'react';
import type { StageBilling, StageShout } from '../../utils/stageLink';
import { QrCode } from '../ui/QrCode';
import { useLastCallLeft, useLastCallPassed } from '../../hooks/useLastCall';
import { joinUrlParts } from '../../utils/showJoin';
import { clockLeft } from '../../utils/showNight';
import { countAt } from '../../utils/showWalkOn';
import { showTheme, themeVariables } from '../../utils/showThemes';
import { CardDressing } from '../show-theme/CardDressing';
import { cn } from '../../utils/cn';
import {
  card,
  cardLabel,
  cardLine,
  cardName,
  cardUnit,
  cardWords,
  CODE_COLUMN,
  fitted,
  nameFit,
  wordsRoom,
} from './cardType';

/** The line over a themed card's name is lit in the theme's colour. */
const labelOf = (themed: boolean) => cn(cardLabel, themed && 'text-theme-accent');

/**
 * A show's card, in the night's theme when it has one: the theme's colours hold for
 * everything inside, and its dressing is drawn under the words. `isolate` keeps the dressing
 * above the card's ground and below what the card says. What stands `beside` the words (the
 * sign-up code) has the right of the card to itself, or the foot of it in a window that is
 * taller than it is wide.
 */
const ThemedCard: React.FC<{
  theme?: string;
  testId: string;
  beside?: React.ReactNode;
  children: React.ReactNode;
}> = ({ theme, testId, beside, children }) => {
  const worn = showTheme(theme);
  return (
    <div
      className={cn(
        cardUnit,
        'relative isolate flex h-full bg-theme-bg text-theme-text portrait:flex-col'
      )}
      data-testid={testId}
      data-show-theme={worn?.id}
      style={themeVariables(worn) as React.CSSProperties}
    >
      {worn && <CardDressing theme={worn} />}
      <div className={cardWords} data-testid="stage-card-words">
        {children}
      </div>
      {beside}
    </div>
  );
};

/** Whether a card carries the sign-up code: the host shows it, and last call has not passed. */
function useCoded(join?: string, lastCall?: number): boolean {
  const passed = useLastCallPassed(lastCall ?? null);
  return Boolean(join) && !passed;
}

const songOf = (billing: StageBilling) =>
  billing.artist ? `${billing.title} · ${billing.artist}` : billing.title;

/** Who is coming up after the singer the card is about. */
const ComingUp: React.FC<{ heading: string; next: StageBilling[] }> = ({ heading, next }) =>
  next.length === 0 ? null : (
    <div
      data-testid="stage-coming-up"
      className="mt-[calc(1.2*var(--u))] flex max-w-full flex-col items-center gap-[calc(1*var(--u))]"
    >
      <p className={cardLabel}>{heading}</p>
      <ol className="flex max-w-full flex-col gap-[calc(0.4*var(--u))]">
        {next.map((billing, index) => (
          <li
            key={index}
            className="truncate text-[length:calc(3.8*var(--u))] leading-snug text-theme-text"
          >
            <span className="font-semibold">{billing.singer}</span>
            <span className="text-theme-text-muted"> · {billing.title}</span>
          </li>
        ))}
      </ol>
    </div>
  );

/** How wide the code's column is inside its margin, in u: what its lines are fitted to. */
const CODE_ROOM = CODE_COLUMN - 4;
/** A letter of the address is this wide on average, as a share of its size. */
const ADDRESS_LETTER = 0.5;
/** The largest and the smallest the place is set, in u. */
const PLACE_MOST = 3;
const PLACE_LEAST = 1.8;

/**
 * The address to type, for a phone whose camera reads no code: the place on one line, as
 * large as its length allows, and the venue's code under it in the largest type of the
 * column. Both are read from across the room. Only a place too long for one line at the
 * smallest size is broken, and the code never is.
 */
const TypedAddress: React.FC<{ join: string }> = ({ join }) => {
  const { place, code } = joinUrlParts(join);
  const fits = CODE_ROOM / (Math.max(1, place.length) * ADDRESS_LETTER);
  const placeSize = Math.round(Math.min(PLACE_MOST, Math.max(PLACE_LEAST, fits)) * 10) / 10;
  return (
    <p data-testid="stage-sign-up-address" className="flex max-w-full flex-col items-center">
      <span className="text-[length:calc(2.6*var(--u))] leading-tight text-theme-text-muted">
        or type this address
      </span>{' '}
      <span
        data-testid="stage-sign-up-place"
        className={cn(
          'max-w-full font-semibold leading-tight text-theme-text',
          fits >= PLACE_LEAST ? 'whitespace-nowrap' : 'break-all'
        )}
        style={{ fontSize: `calc(${placeSize} * var(--u))` }}
      >
        {place}
      </span>
      {code && (
        <span
          data-testid="stage-sign-up-code"
          className="ks-display max-w-full whitespace-nowrap font-black tabular-nums leading-none tracking-[0.06em] text-theme-text"
          style={fitted(code, { most: 7.5, least: 3.5, room: CODE_ROOM * 0.9 })}
        >
          {code}
        </span>
      )}
    </p>
  );
};

/** How the room signs up: the venue's code to scan, in a column of its own at the lower
 *  right of the card, with the address to type under it. With last call called (`lastCall`,
 *  the host's clock), it counts down to it, and is gone once the time is up: the code takes
 *  no new songs then. */
const SignUpCode: React.FC<{ join?: string; lastCall?: number }> = ({ join, lastCall }) => {
  const left = useLastCallLeft(lastCall ?? null);
  return join && left !== 0 ? (
    <div
      data-testid="stage-sign-up"
      className="flex w-[calc(44*var(--u))] shrink-0 flex-col items-center justify-end gap-[calc(1.4*var(--u))] pb-[calc(4*var(--u))] pr-[calc(4*var(--u))] text-center portrait:w-full portrait:pr-0"
    >
      {left !== null && (
        <p
          data-testid="stage-last-call"
          className="ks-display text-[length:calc(4.4*var(--u))] font-black leading-none text-theme-accent"
        >
          Last call <span className="tabular-nums">{clockLeft(left)}</span>
        </p>
      )}
      <p className="text-[length:calc(3*var(--u))] font-semibold leading-tight text-theme-text">
        Scan to sign up from your phone
      </p>
      <QrCode
        value={join}
        label="Scan to sign up from your phone"
        className="h-[calc(30*var(--u))] w-[calc(30*var(--u))] shrink-0"
      />
      <TypedAddress join={join} />
    </div>
  ) : null;
};

/** What the room's history says of the singer called; a first-timer who is welcomed
 *  (`FirstTimer`) has been told of already. */
const SingerNote: React.FC<{ note?: string; first?: boolean }> = ({ note, first }) =>
  note && !first ? (
    <p
      data-testid="stage-singer-note"
      className="ks-display max-w-full truncate text-[length:calc(6*var(--u))] font-black text-theme-accent"
    >
      {note}
    </p>
  ) : null;

const CONFETTI_PIECES = 48;
const CONFETTI_COLOURS = ['bg-theme-accent', 'bg-theme-text', 'bg-theme-text-muted'];

/** Where piece `index` falls, how big it is and how long it takes: the same every time, so
 *  the card draws the same on every render. */
function confettiPiece(index: number): React.CSSProperties {
  // Spread by multiples of primes: neighbours land far apart
  const seconds = 5 + ((index * 7) % 5);
  const size = 1.2 + ((index * 5) % 4) * 0.5;
  return {
    left: `${(index * 37) % 100}%`,
    width: `calc(${size} * var(--u))`,
    height: `calc(${index % 3 === 0 ? size * 2 : size} * var(--u))`,
    animationDuration: `${seconds}s`,
    // A negative delay starts a piece part-way down: the screen is full from the start
    animationDelay: `-${((index * 11) % 10) * 0.1 * seconds}s`,
  };
}

const Confetti: React.FC = () => (
  <div
    data-testid="stage-confetti"
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 -z-10 overflow-hidden motion-reduce:hidden"
  >
    {Array.from({ length: CONFETTI_PIECES }, (_, index) => (
      <span
        key={index}
        className={cn(
          'absolute top-0 animate-confetti-fall',
          CONFETTI_COLOURS[index % CONFETTI_COLOURS.length]
        )}
        style={confettiPiece(index)}
      />
    ))}
  </div>
);

/** A first-timers night's welcome for somebody singing here for the first time, at the
 *  head of the card that calls them: a line, and confetti behind the words. */
const FirstTimer: React.FC<{ first?: boolean }> = ({ first }) =>
  first ? (
    <>
      <Confetti />
      <p
        data-testid="stage-first-timer"
        className="ks-display max-w-full text-balance border-b-2 border-theme-accent pb-[calc(1.6*var(--u))] text-[length:calc(7*var(--u))] font-black text-theme-accent"
      >
        First time at the mic
      </p>
    </>
  ) : null;

/** The host's shout-out, at the head of a card between songs: on one line while it is
 *  short, on two when it is as long as the host may make it. */
const Shout: React.FC<{ shout?: StageShout; coded: boolean }> = ({ shout, coded }) =>
  shout ? (
    <>
      {shout.confetti && <Confetti />}
      <p
        data-testid="stage-shout"
        className="ks-display line-clamp-2 max-w-full text-balance border-b-2 border-theme-accent pb-[calc(1.6*var(--u))] font-black text-theme-accent [overflow-wrap:anywhere]"
        style={fitted(shout.text, { most: 9, least: 5.5, room: wordsRoom(coded), lines: 1.7 })}
      >
        {shout.text}
      </p>
    </>
  ) : null;

/**
 * The card a stage window waits on. `alone` says nothing has reached the window since it
 * opened: it then says where it must be for anything to reach it, since a window opened on
 * another device, or in another browser, would otherwise wait for ever without a word.
 */
export const StudioIdleCard: React.FC<{ alone?: boolean }> = ({ alone = false }) => (
  <div className={card} data-testid="stage-idle">
    <h1 className={cn(cardName, 'text-[length:calc(15*var(--u))]')}>Karaoke Studio</h1>
    <p className={cn(cardLabel, 'max-w-[calc(110*var(--u))] font-normal')}>
      Open a song in the studio and its stage shows here.
    </p>
    {alone && (
      <p
        data-testid="stage-alone"
        className="max-w-[calc(120*var(--u))] text-balance border-t-2 border-theme-border pt-[calc(2.4*var(--u))] text-[length:calc(3.2*var(--u))] leading-snug text-theme-text"
      >
        Nothing is sending to this window yet. It follows the studio, or a show’s host screen, open
        in this same browser on this computer. For a TV, connect it to that computer as a second
        screen and move this window onto it: opened on another device, this page stays empty.
      </p>
    )}
  </div>
);

export const ShowIdleCard: React.FC<{
  title: string;
  next: StageBilling[];
  join?: string;
  lastCall?: number;
  shout?: StageShout;
  theme?: string;
}> = ({ title, next, join, lastCall, shout, theme }) => {
  const coded = useCoded(join, lastCall);
  return (
    <ThemedCard
      theme={theme}
      testId="stage-show-idle"
      beside={<SignUpCode join={join} lastCall={lastCall} />}
    >
      <Shout shout={shout} coded={coded} />
      <h1
        className={cardName}
        style={fitted(title, { most: 15, least: 8, room: wordsRoom(coded), lines: 1.7 })}
      >
        {title}
      </h1>
      {next.length === 0 ? (
        <p className={labelOf(Boolean(showTheme(theme)))}>
          {join ? 'Pick your song from your phone.' : 'Tell the host what you want to sing.'}
        </p>
      ) : (
        <ComingUp heading="Coming up" next={next} />
      )}
    </ThemedCard>
  );
};

export const UpNextCard: React.FC<{
  title: string;
  now: StageBilling;
  next: StageBilling[];
  join?: string;
  lastCall?: number;
  shout?: StageShout;
  theme?: string;
}> = ({ title, now, next, join, lastCall, shout, theme }) => {
  const coded = useCoded(join, lastCall);
  return (
    <ThemedCard
      theme={theme}
      testId="stage-up-next"
      beside={<SignUpCode join={join} lastCall={lastCall} />}
    >
      {/* One line heads a card: the host's own words go before the welcome */}
      <Shout shout={shout} coded={coded} />
      <FirstTimer first={now.first && !shout} />
      <p className={cn(labelOf(Boolean(showTheme(theme))), 'max-w-full truncate')}>
        {title} · Up next
      </p>
      <h1 className={cardName} style={nameFit(now.singer, coded)}>
        {now.singer}
      </h1>
      <p className={cardLine}>{songOf(now)}</p>
      <SingerNote note={now.note} first={now.first && !shout} />
      <ComingUp heading="Then" next={next} />
    </ThemedCard>
  );
};

/** How often the count looks at the clock: often enough that a number never comes late. */
const COUNT_TICK_MS = 100;

/** The singer's song is about to start: their name, and 3, 2, 1 down to `until`. */
export const WalkOnCard: React.FC<{ title: string; now: StageBilling; until: number }> = ({
  title,
  now,
  until,
}) => {
  const [count, setCount] = useState(() => countAt(until - Date.now()));
  useEffect(() => {
    const tick = () => setCount(countAt(until - Date.now()));
    tick();
    const timer = setInterval(tick, COUNT_TICK_MS);
    return () => clearInterval(timer);
  }, [until]);
  return (
    <div className={cn(card, 'relative isolate')} data-testid="stage-walk-on">
      <FirstTimer first={now.first} />
      <p className={cn(cardLabel, 'max-w-full truncate')}>
        {title} · {now.first ? 'A big welcome for' : 'Give it up for'}
      </p>
      <h1 className={cardName} style={nameFit(now.singer)}>
        {now.singer}
      </h1>
      <p className={cardLine}>{songOf(now)}</p>
      <SingerNote note={now.note} first={now.first} />
      <p
        data-testid="stage-count"
        className="ks-display text-[length:calc(22*var(--u))] font-black tabular-nums leading-none text-theme-accent"
      >
        {count}
      </p>
    </div>
  );
};
