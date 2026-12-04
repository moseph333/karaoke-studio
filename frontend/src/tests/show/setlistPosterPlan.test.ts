/**
 * Where a setlist's words go on its picture: the sheet is as tall as the songs need, the
 * songs are set as large as fits, nothing leaves the sheet or sits on anything else, and a
 * night too long for the tallest sheet says how many songs were left off.
 */

import { describe, expect, it } from 'vitest';
import {
  POSTER_WIDTH,
  planPoster,
  wrapped,
  type Measure,
  type PosterInput,
  type PosterPlan,
  type PosterText,
} from '../../utils/setlistPoster';

/** Letters about as wide as the faces draw them: condensed capitals, and a wider text face. */
const measure: Measure = (text, face, _weight, size) =>
  [...text].length * size * (face === 'display' ? 0.4 : 0.5);

const MARGIN = 84;

const setlist = (songs: number, more: Partial<PosterInput> = {}): PosterInput => ({
  singer: 'Dana',
  night: 'Friday at Sluggos',
  day: 'Friday 27 November 2026',
  songs: Array.from({ length: songs }, (_, index) => ({
    title: `Artist ${index + 1} - Song number ${index + 1}`,
    artist: '',
  })),
  credit: 'Karaoke Studio',
  ...more,
});

const texts = (plan: PosterPlan): PosterText[] =>
  plan.marks.filter((mark): mark is PosterText => mark.kind === 'text');

const titles = (plan: PosterPlan): PosterText[] =>
  texts(plan).filter((mark) => /^ARTIST \d+/.test(mark.text));

/** Every mark is on the sheet, inside its margins. */
function expectOnSheet(plan: PosterPlan): void {
  for (const mark of plan.marks) {
    if (mark.kind === 'rule') {
      expect(mark.x).toBeGreaterThanOrEqual(MARGIN);
      expect(mark.x + mark.width).toBeLessThanOrEqual(POSTER_WIDTH - MARGIN);
      expect(mark.y + mark.height).toBeLessThanOrEqual(plan.height - MARGIN);
      continue;
    }
    const width = measure(mark.text, mark.face, mark.weight, mark.size);
    const left = mark.align === 'right' ? mark.x - width : mark.x;
    expect(left, mark.text).toBeGreaterThanOrEqual(MARGIN);
    expect(left + width, mark.text).toBeLessThanOrEqual(POSTER_WIDTH - MARGIN + 0.5);
    expect(mark.y - mark.size, mark.text).toBeGreaterThanOrEqual(0);
    expect(mark.y, mark.text).toBeLessThanOrEqual(plan.height - MARGIN + mark.size);
  }
}

describe('the sheet', () => {
  it('is square for a few songs', () => {
    for (const songs of [1, 2, 3]) {
      expect(planPoster(setlist(songs), measure).height, `${songs} songs`).toBe(1080);
    }
  });

  it('never shrinks the songs to keep the sheet square', () => {
    const plan = planPoster(setlist(4), measure);

    expect(plan.height).toBe(1350);
    expect(plan.scale).toBeGreaterThanOrEqual(1);
  });

  it('is four by five for most nights', () => {
    for (const songs of [4, 6, 9]) {
      expect(planPoster(setlist(songs), measure).height, `${songs} songs`).toBe(1350);
    }
  });

  it('is nine by sixteen for a long night, with every song on it', () => {
    const plan = planPoster(setlist(16), measure);

    expect(plan.height).toBe(1920);
    expect(plan.shown).toBe(16);
    expect(titles(plan)).toHaveLength(16);
  });

  it.each([1, 2, 3, 5, 8, 12, 16, 24, 60])('holds everything it draws of %i songs', (songs) => {
    expectOnSheet(planPoster(setlist(songs), measure));
  });
});

describe('the songs', () => {
  it('are set larger the fewer there are', () => {
    const size = (songs: number) => titles(planPoster(setlist(songs), measure))[0].size;

    expect(size(1)).toBeGreaterThan(size(5));
    expect(size(5)).toBeGreaterThan(size(9));
  });

  it('are numbered, in the order they were sung, each under the one before', () => {
    const plan = planPoster(setlist(5), measure);

    expect(titles(plan).map((mark) => mark.text)).toEqual([
      'ARTIST 1 - SONG NUMBER 1',
      'ARTIST 2 - SONG NUMBER 2',
      'ARTIST 3 - SONG NUMBER 3',
      'ARTIST 4 - SONG NUMBER 4',
      'ARTIST 5 - SONG NUMBER 5',
    ]);
    const ys = titles(plan).map((mark) => mark.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(new Set(ys).size).toBe(5);
    const numbers = texts(plan).filter((mark) => /^\d$/.test(mark.text));
    expect(numbers.map((mark) => mark.text)).toEqual(['1', '2', '3', '4', '5']);
    // A number stands on its song's first line
    expect(numbers.map((mark) => mark.y)).toEqual(ys);
  });

  it('carry an artist under the title where one is known', () => {
    const plan = planPoster(
      setlist(0, { songs: [{ title: 'Neon Skyline', artist: 'The Midnight Static' }] }),
      measure
    );
    const title = texts(plan).find((mark) => mark.text === 'NEON SKYLINE');
    const artist = texts(plan).find((mark) => mark.text === 'The Midnight Static');

    expect(title?.color).toBe('text');
    expect(artist?.color).toBe('muted');
    expect(artist?.y).toBeGreaterThan(title?.y ?? Infinity);
    expect(artist?.x).toBe(title?.x);
  });

  it('take two lines for a long title, and are cut short past that', () => {
    const long = 'A very long song title that goes on and on '.repeat(6).trim();
    const plan = planPoster(setlist(0, { songs: [{ title: long, artist: '' }] }), measure);
    const lines = texts(plan).filter((mark) => mark.text.startsWith('A VERY LONG'));
    const cut = texts(plan).filter((mark) => mark.text.endsWith('…'));

    expect(lines).toHaveLength(1);
    expect(cut).toHaveLength(1);
    expectOnSheet(plan);
  });

  it('say how many were left off when the night is too long for the tallest sheet', () => {
    const plan = planPoster(setlist(60), measure);
    const more = texts(plan).find((mark) => /^and \d+ more$/.test(mark.text));

    expect(plan.height).toBe(1920);
    expect(plan.shown).toBeLessThan(60);
    expect(plan.shown).toBeGreaterThan(12);
    expect(more?.text).toBe(`and ${60 - plan.shown} more`);
    expect(titles(plan)).toHaveLength(plan.shown);
    // The foot still counts every song sung
    expect(texts(plan).some((mark) => mark.text === '60 songs')).toBe(true);
  });
});

describe('the head', () => {
  it('names the singer in the one yellow, in capitals, and says what the sheet is', () => {
    const plan = planPoster(setlist(3), measure);
    const accent = texts(plan).filter((mark) => mark.color === 'accent');

    expect(accent.map((mark) => mark.text)).toEqual(['DANA']);
    expect(texts(plan)[0].text).toBe('SETLIST');
    expect(texts(plan).some((mark) => mark.text === 'FRIDAY AT SLUGGOS')).toBe(true);
    expect(texts(plan).some((mark) => mark.text === 'Friday 27 November 2026')).toBe(true);
  });

  it('sets a short name larger than a long one', () => {
    const name = (singer: string) =>
      texts(planPoster(setlist(3, { singer }), measure)).filter((mark) => mark.color === 'accent');

    expect(name('Bo')[0].size).toBeGreaterThan(name('Bartholomew')[0].size);
  });

  it('puts a name too long for one line on two', () => {
    const plan = planPoster(
      setlist(3, { singer: 'Bartholomew Montgomery and Anastasia Featherstonehaugh' }),
      measure
    );
    const name = texts(plan).filter((mark) => mark.color === 'accent');

    expect(name).toHaveLength(2);
    expect(name[1].y).toBeGreaterThan(name[0].y);
    expectOnSheet(plan);
  });

  it('counts the songs at the foot, with what made the picture', () => {
    const one = texts(planPoster(setlist(1), measure));
    const three = texts(planPoster(setlist(3), measure));

    expect(one.some((mark) => mark.text === '1 song')).toBe(true);
    expect(three.some((mark) => mark.text === '3 songs')).toBe(true);
    const credit = three.find((mark) => mark.text === 'Karaoke Studio');
    expect(credit?.align).toBe('right');
    expect(texts(planPoster(setlist(3, { credit: undefined }), measure))).toHaveLength(
      three.length - 1
    );
  });
});

describe('breaking a text into lines', () => {
  const width = (text: string) => measure(text, 'body', 500, 10);

  it('breaks between words', () => {
    expect(wrapped('one two three four', 45, 3, measure, 'body', 500, 10)).toEqual([
      'one two',
      'three',
      'four',
    ]);
  });

  it('cuts the last line short when there is more', () => {
    const lines = wrapped('one two three four five six', 45, 2, measure, 'body', 500, 10);

    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith('…')).toBe(true);
    for (const line of lines) expect(width(line)).toBeLessThanOrEqual(45);
  });

  it('cuts a word wider than a line', () => {
    const [line] = wrapped('Supercalifragilistic', 45, 1, measure, 'body', 500, 10);

    expect(line.endsWith('…')).toBe(true);
    expect(width(line)).toBeLessThanOrEqual(45);
  });
});
