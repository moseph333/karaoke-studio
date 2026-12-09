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
 */

import React, { useEffect, useState } from 'react';
import type { StageBilling, StageShout } from '../../utils/stageLink';
import { QrCode } from '../ui/QrCode';
import { useLastCallLeft } from '../../hooks/useLastCall';
import { joinUrlShown } from '../../utils/showJoin';
import { clockLeft } from '../../utils/showNight';
import { countAt } from '../../utils/showWalkOn';
import { showTheme, themeVariables } from '../../utils/showThemes';
import { CardDressing } from '../show-theme/CardDressing';
import { cn } from '../../utils/cn';

const card = 'flex h-full flex-col items-center justify-center gap-6 px-10 text-center';
const label = 'text-xl font-semibold text-theme-text-muted sm:text-2xl';
/** The line over a themed card's name is lit in the theme's colour. */
const labelOf = (themed: boolean) => cn(label, themed && 'text-theme-accent');

/**
 * A show's card, in the night's theme when it has one: the theme's colours hold for
 * everything inside, and its dressing is drawn under the words. `isolate` keeps the dressing
 * above the card's ground and below what the card says.
 */
const ThemedCard: React.FC<{ theme?: string; testId: string; children: React.ReactNode }> = ({
  theme,
  testId,
  children,
}) => {
  const worn = showTheme(theme);
  return (
    <div
      className={cn(card, 'relative isolate bg-theme-bg text-theme-text')}
      data-testid={testId}
      data-show-theme={worn?.id}
      style={themeVariables(worn) as React.CSSProperties}
    >
      {worn && <CardDressing theme={worn} />}
      {children}
    </div>
  );
};

const songOf = (billing: StageBilling) =>
  billing.artist ? `${billing.title} · ${billing.artist}` : billing.title;

/** Who is coming up after the singer the card is about. */
const ComingUp: React.FC<{ heading: string; next: StageBilling[] }> = ({ heading, next }) =>
  next.length === 0 ? null : (
    <div data-testid="stage-coming-up" className="mt-4 flex max-w-4xl flex-col items-center gap-2">
      <p className={label}>{heading}</p>
      <ol className="flex flex-col gap-1">
        {next.map((billing, index) => (
          <li key={index} className="text-2xl text-theme-text sm:text-3xl">
            <span className="font-semibold">{billing.singer}</span>
            <span className="text-theme-text-muted"> · {billing.title}</span>
          </li>
        ))}
      </ol>
    </div>
  );

/** How the room signs up: the venue's code to scan, in a corner of the card. With last
 *  call called (`lastCall`, the host's clock), it counts down to it, and is gone once the
 *  time is up: the code takes no new songs then. */
const SignUpCode: React.FC<{ join?: string; lastCall?: number }> = ({ join, lastCall }) => {
  const left = useLastCallLeft(lastCall ?? null);
  return join && left !== 0 ? (
    <div
      data-testid="stage-sign-up"
      className="absolute bottom-[4vh] right-[4vh] flex items-end gap-[2vh] text-right"
    >
      <p className="max-w-[30vh] text-[2.8vh] font-semibold leading-tight text-theme-text">
        {left !== null && (
          <span
            data-testid="stage-last-call"
            className="ks-display mb-[1vh] block text-[4.4vh] font-black leading-none text-theme-accent"
          >
            Last call <span className="tabular-nums">{clockLeft(left)}</span>
          </span>
        )}
        Scan to sign up from your phone
        <span className="mt-[0.6vh] block break-all text-[1.6vh] font-normal text-theme-text-muted">
          {joinUrlShown(join)}
        </span>
      </p>
      <QrCode
        value={join}
        label="Scan to sign up from your phone"
        className="h-[30vh] w-[30vh] shrink-0"
      />
    </div>
  ) : null;
};

/** What the room's history says of the singer called; a first-timer who is welcomed
 *  (`FirstTimer`) has been told of already. */
const SingerNote: React.FC<{ note?: string; first?: boolean }> = ({ note, first }) =>
  note && !first ? (
    <p
      data-testid="stage-singer-note"
      className="ks-display text-[32px] font-black text-theme-accent sm:text-[56px]"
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
    width: `${size}vh`,
    height: `${index % 3 === 0 ? size * 2 : size}vh`,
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
        className="ks-display max-w-[90vw] text-balance border-b-2 border-theme-accent pb-[2vh] text-[36px] font-black text-theme-accent sm:text-[8vh]"
      >
        First time at the mic
      </p>
    </>
  ) : null;

/** The host's shout-out, at the head of a card between songs. */
const Shout: React.FC<{ shout?: StageShout }> = ({ shout }) =>
  shout ? (
    <>
      {shout.confetti && <Confetti />}
      <p
        data-testid="stage-shout"
        className="ks-display max-w-[90vw] text-balance break-words border-b-2 border-theme-accent pb-[2vh] text-[40px] font-black text-theme-accent sm:text-[9vh]"
      >
        {shout.text}
      </p>
    </>
  ) : null;

export const StudioIdleCard: React.FC = () => (
  <div className={card} data-testid="stage-idle">
    <h1 className="ks-display text-[64px] font-black text-theme-text sm:text-[128px]">
      Karaoke Studio
    </h1>
    <p className="max-w-xl text-lg text-theme-text-muted">
      Open a song in the studio and its stage shows here.
    </p>
  </div>
);

export const ShowIdleCard: React.FC<{
  title: string;
  next: StageBilling[];
  join?: string;
  lastCall?: number;
  shout?: StageShout;
  theme?: string;
}> = ({ title, next, join, lastCall, shout, theme }) => (
  <ThemedCard theme={theme} testId="stage-show-idle">
    <Shout shout={shout} />
    <h1 className="ks-display text-balance text-[64px] font-black text-theme-text sm:text-[128px]">
      {title}
    </h1>
    {next.length === 0 ? (
      <p className={labelOf(Boolean(showTheme(theme)))}>
        {join ? 'Pick your song from your phone.' : 'Tell the host what you want to sing.'}
      </p>
    ) : (
      <ComingUp heading="Coming up" next={next} />
    )}
    <SignUpCode join={join} lastCall={lastCall} />
  </ThemedCard>
);

export const UpNextCard: React.FC<{
  title: string;
  now: StageBilling;
  next: StageBilling[];
  join?: string;
  lastCall?: number;
  shout?: StageShout;
  theme?: string;
}> = ({ title, now, next, join, lastCall, shout, theme }) => (
  <ThemedCard theme={theme} testId="stage-up-next">
    {/* One line heads a card: the host's own words go before the welcome */}
    <Shout shout={shout} />
    <FirstTimer first={now.first && !shout} />
    <p className={labelOf(Boolean(showTheme(theme)))}>{title} · Up next</p>
    <h1 className="ks-display text-balance text-[72px] font-black text-theme-text sm:text-[144px]">
      {now.singer}
    </h1>
    <p className="max-w-5xl text-balance text-3xl text-theme-text sm:text-5xl">{songOf(now)}</p>
    <SingerNote note={now.note} first={now.first && !shout} />
    <ComingUp heading="Then" next={next} />
    <SignUpCode join={join} lastCall={lastCall} />
  </ThemedCard>
);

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
      <p className={label}>
        {title} · {now.first ? 'A big welcome for' : 'Give it up for'}
      </p>
      <h1 className="ks-display text-balance text-[72px] font-black text-theme-text sm:text-[144px]">
        {now.singer}
      </h1>
      <p className="max-w-5xl text-balance text-3xl text-theme-text sm:text-5xl">{songOf(now)}</p>
      <SingerNote note={now.note} first={now.first} />
      <p
        data-testid="stage-count"
        className="ks-display text-[120px] font-black tabular-nums text-theme-accent sm:text-[24vh]"
      >
        {count}
      </p>
    </div>
  );
};
