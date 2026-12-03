/**
 * The night's credits on the stage window: the night's name, everybody who sang with their
 * songs, how many there were, who opened and closed and sang the most, and thanks. They come
 * up from under the screen and leave over its top at one speed whatever their length (every
 * row is as tall as `utils/showCredits` says, so the length is known without measuring),
 * and leave a closing card behind: the night's name, "Good night" and the counts, which
 * stays until the host takes the credits down or starts a song.
 *
 * Somebody who asked their computer for less motion gets the closing card at once: the
 * app's own rule cuts every animation short (`index.css`), and the roll ends as it begins.
 */

import React, { useState } from 'react';
import type { StageCredits } from '../../utils/stageLink';
import { ROLL, creditsCounts, rollSeconds } from '../../utils/showCredits';

const tall = (hundredths: number): React.CSSProperties => ({ height: `${hundredths}vh` });
const row = 'flex w-full shrink-0 flex-col items-center justify-end';
const name = 'ks-display max-w-[90vw] truncate font-black leading-[1.15]';
const small = 'max-w-[90vw] truncate font-semibold text-theme-text-muted';

export const CreditsCard: React.FC<{ credits: StageCredits }> = ({ credits }) => {
  const [over, setOver] = useState(false);
  const counts = creditsCounts(credits);

  if (over) {
    return (
      <div
        data-testid="stage-credits-end"
        className="flex h-full flex-col items-center justify-center gap-6 px-10 text-center"
      >
        <p className="text-xl font-semibold text-theme-text-muted sm:text-2xl">{credits.title}</p>
        <h1 className="ks-display text-balance text-[72px] font-black text-theme-text sm:text-[144px]">
          Good night
        </h1>
        <p className="text-3xl text-theme-text sm:text-5xl">{counts}</p>
      </div>
    );
  }

  return (
    <div data-testid="stage-credits" className="relative h-full overflow-hidden">
      <div
        data-testid="stage-credits-roll"
        className="absolute inset-x-0 top-0 flex animate-credits-roll flex-col items-center text-center"
        style={{ animationDuration: `${rollSeconds(credits)}s` }}
        // Only the roll's own end: an animation inside it would bubble up here too
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) setOver(true);
        }}
      >
        <div className={row} style={tall(ROLL.head)}>
          <h1 className="ks-display max-w-[90vw] text-balance text-[9vh] font-black text-theme-text">
            {credits.title}
          </h1>
          <p className={`${small} mt-[2vh] text-[3vh]`}>Tonight’s singers</p>
        </div>

        <ul data-testid="stage-credits-cast" className="w-full">
          {credits.cast.map((part, index) => (
            <li key={index}>
              <div className={row} style={tall(ROLL.singer)}>
                <p className={`${name} text-[6.5vh] text-theme-text`}>{part.singer}</p>
              </div>
              {part.songs.map((song, at) => (
                <div key={at} className={row} style={tall(ROLL.song)}>
                  <p className={`${small} text-[2.8vh] leading-[4.5vh]`}>{song}</p>
                </div>
              ))}
            </li>
          ))}
        </ul>

        <div className={`${row} justify-center`} style={tall(ROLL.counts)}>
          <p className="ks-display text-[8vh] font-black tabular-nums text-theme-accent">
            {counts}
          </p>
        </div>

        {credits.honours.map((honour) => (
          <div key={honour.label} className={row} style={tall(ROLL.honour)}>
            <p className={`${small} text-[3vh]`}>{honour.label}</p>
            <p className={`${name} text-[6.5vh] text-theme-text`}>{honour.name}</p>
          </div>
        ))}

        <div className={row} style={tall(ROLL.thanks)}>
          <p className="ks-display text-[9vh] font-black text-theme-text">Thank you for singing</p>
        </div>
      </div>
    </div>
  );
};
