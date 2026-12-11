/**
 * The stage window's cards are sized by the screen: no fixed pixels, a name set as large as
 * its length allows and never on more than two lines, and the sign-up code in a column of
 * its own beside the words, so nothing runs off a 720p TV or under the code.
 */

import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { ShowIdleCard, UpNextCard, WalkOnCard } from '../../components/stage-window/StageCards';
import { CODE_COLUMN, fittedSize, wordsRoom } from '../../components/stage-window/cardType';
import { readFrontendFile } from '../helpers/frontendFiles';

const ADDRESS = 'https://karaoke.example.com/?join=K7Q2M9XD';
const LONG = 'Maximiliana Featherstonehaugh-Cholmondeley & Bartholomew Wolfeschle';

/** The size a card gave an element, in u. */
const sizeOf = (element: HTMLElement): number => {
  const match = /^calc\(([\d.]+) \* var\(--u\)\)$/.exec(element.style.fontSize);
  if (!match) throw new Error(`not sized in u: "${element.style.fontSize}"`);
  return Number(match[1]);
};

/** A capital of the display face, at its average: what `fittedSize` reckons with. */
const LETTER = 0.5;
const widthOf = (text: string, size: number) => text.length * LETTER * size;

describe('the size of a name on a card', () => {
  it('is the largest for a short name and smaller for a longer one', () => {
    const limits = { most: 18, least: 7, room: 160 };

    expect(fittedSize('Ana', limits)).toBe(18);
    expect(fittedSize('Christopher-Alexander', limits)).toBeLessThan(18);
    expect(fittedSize(LONG, limits)).toBeLessThan(fittedSize('Christopher-Alexander', limits));
  });

  it('keeps the name inside the room it has', () => {
    const limits = { most: 18, least: 7, room: 120 };
    for (const name of ['Bo', 'Christopher-Alexander', 'Bartholomew Wolfeschlegelstein']) {
      expect(widthOf(name, fittedSize(name, limits))).toBeLessThanOrEqual(120.5);
    }
  });

  it('never goes under the smallest size, however long the name', () => {
    expect(fittedSize('x'.repeat(300), { most: 18, least: 7, room: 120 })).toBe(7);
  });

  it('has less room beside the sign-up code', () => {
    expect(wordsRoom(true)).toBe(wordsRoom(false) - CODE_COLUMN);
  });
});

describe('a card that calls a singer', () => {
  const next = [{ singer: 'Bo', title: 'Jolene' }];

  it('sets a short name large and a long one small enough for two lines', () => {
    const { rerender } = render(
      <UpNextCard title="Friday" now={{ singer: 'Ana', title: 'Halo' }} next={next} />
    );
    expect(sizeOf(screen.getByRole('heading', { level: 1 }))).toBe(18);

    rerender(<UpNextCard title="Friday" now={{ singer: LONG, title: 'Halo' }} next={next} />);
    const name = screen.getByRole('heading', { level: 1 });
    // Two lines hold it, with room to spare for where the lines break
    expect(widthOf(LONG, sizeOf(name))).toBeLessThanOrEqual(wordsRoom(false) * 1.75);
    expect(name).toHaveClass('line-clamp-2');
  });

  it('sets the name smaller while the code stands beside it', () => {
    const name = 'Christopher-Alexander';
    const { rerender } = render(
      <UpNextCard title="Friday" now={{ singer: name, title: 'Halo' }} next={next} />
    );
    const alone = sizeOf(screen.getByRole('heading', { level: 1 }));

    rerender(
      <UpNextCard title="Friday" now={{ singer: name, title: 'Halo' }} next={next} join={ADDRESS} />
    );
    const beside = sizeOf(screen.getByRole('heading', { level: 1 }));

    expect(beside).toBeLessThan(alone);
    expect(widthOf(name, beside)).toBeLessThanOrEqual(wordsRoom(true) + 0.5);
  });

  it('keeps the code out of the words: a column of its own', () => {
    render(
      <UpNextCard
        title="Friday"
        now={{ singer: 'Ana', title: 'Halo' }}
        next={next}
        join={ADDRESS}
      />
    );
    const card = screen.getByTestId('stage-up-next');
    const words = within(card).getByTestId('stage-card-words');
    const code = within(card).getByTestId('stage-sign-up');

    expect(words).toContainElement(screen.getByRole('heading', { level: 1 }));
    expect(words).not.toContainElement(code);
    // In the flow of the card, where it takes room, not laid over it
    expect(code.parentElement).toBe(card);
    expect(code.className).not.toMatch(/\babsolute\b/);
  });

  it('gives the words the whole card once last call has passed and the code is gone', () => {
    const name = 'Christopher-Alexander';
    render(
      <UpNextCard
        title="Friday"
        now={{ singer: name, title: 'Halo' }}
        next={next}
        join={ADDRESS}
        lastCall={Date.now() - 1000}
      />
    );

    expect(screen.queryByTestId('stage-sign-up')).toBeNull();
    expect(widthOf(name, sizeOf(screen.getByRole('heading', { level: 1 })))).toBeGreaterThan(
      wordsRoom(true)
    );
  });

  it('cuts a long song and a long row short instead of wrapping on', () => {
    render(
      <UpNextCard
        title="Friday"
        now={{ singer: 'Ana', title: 'A song with a very long name '.repeat(8), artist: 'Band' }}
        next={[{ singer: 'Bo', title: 'Another very long name '.repeat(8) }]}
      />
    );

    expect(screen.getByText(/^A song with a very long name/)).toHaveClass('line-clamp-2');
    expect(within(screen.getByTestId('stage-coming-up')).getByRole('listitem')).toHaveClass(
      'truncate'
    );
  });
});

describe('the night’s name and the host’s words', () => {
  it('are sized by their length too', () => {
    const { rerender } = render(<ShowIdleCard title="Friday" next={[]} />);
    const short = sizeOf(screen.getByRole('heading', { level: 1 }));

    rerender(
      <ShowIdleCard
        title="Friday night karaoke at the Rusty Anchor Bar and Grill, all"
        next={[]}
        shout={{ text: 'Happy 30th birthday Samantha and congratulations Alex!!!!!!!' }}
        join={ADDRESS}
      />
    );

    expect(sizeOf(screen.getByRole('heading', { level: 1 }))).toBeLessThan(short);
    expect(sizeOf(screen.getByTestId('stage-shout'))).toBeLessThan(9);
    expect(screen.getByTestId('stage-shout')).toHaveClass('line-clamp-2');
  });
});

describe('the walk-on card', () => {
  it('fits the singer’s name as the other cards do', () => {
    render(
      <WalkOnCard title="Friday" now={{ singer: LONG, title: 'Halo' }} until={Date.now() + 3000} />
    );

    expect(sizeOf(screen.getByRole('heading', { level: 1 }))).toBeLessThan(11.1);
  });
});

describe('the cards’ type', () => {
  const FILES = ['StageCards', 'StageApplause', 'StageRoulette', 'StageCredits', 'cardType'];

  it.each(FILES)('%s sizes nothing in fixed pixels or by a width breakpoint', (file) => {
    const source = readFrontendFile(
      `src/components/stage-window/${file}.tsx`.replace('cardType.tsx', 'cardType.ts')
    );

    // A size in px is the same on a 720p TV and a 4K one: unreadable on one of them
    expect(
      source.match(/\b(?:text|gap|p[xytrbl]?|m[xytrbl]?|max-w|w|h)-\[\d+(?:\.\d+)?px\]/g)
    ).toBeNull();
    // Tailwind's type scale is fixed pixels as well
    expect(source.match(/\btext-(?:xs|sm|base|lg|\d?xl)\b/g)).toBeNull();
    expect(source.match(/\b(?:sm|md|lg|xl|2xl):/g)).toBeNull();
  });
});
