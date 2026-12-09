/**
 * A karaoke night's themes, as data (backend/assets/shared/show_themes.json): each
 * replaces only tokens the app has, keeps the contrast the app's own palette is held to,
 * and draws its bulbs and pieces the same every time.
 */

import { describe, expect, it } from 'vitest';
import {
  BULBS_PER_ROW,
  PIECE_SHAPES,
  SHOW_THEMES,
  SHOW_THEME_GROUPS,
  cleanShowTheme,
  shapePath,
  showTheme,
  themeBulbs,
  themePieces,
  themeVariables,
} from '../../utils/showThemes';
import { channels, contrast, readRootTokens } from '../helpers/cssTokens';

const HEX = /^#[0-9a-f]{6}$/;
const root = readRootTokens();
/** The app's colour tokens by name (`bg`, `accent`, ...), as the stylesheet defines them. */
const appColors = Object.fromEntries(
  Object.entries(root)
    .filter(([name, value]) => name.startsWith('--theme-') && HEX.test(value))
    .map(([name, value]) => [name.slice('--theme-'.length), value])
);
// Where text can sit: the page, dialogs, and the hover and pressed surfaces
const SURFACES = ['bg', 'surface', 'surface-subtle', 'surface-raised'];

describe('the themes', () => {
  it('are the occasions and the ones for any night, each under an id the server can keep', () => {
    expect(
      SHOW_THEME_GROUPS.map((group) => [group.label, group.themes.map((theme) => theme.name)])
    ).toEqual([
      [
        'Occasions',
        [
          'Lunar New Year',
          "Valentine's Day",
          'Mardi Gras',
          "St Patrick's Day",
          'Pride',
          'Fourth of July',
          'Halloween',
          'Friday the 13th',
          'Christmas',
          "New Year's Eve",
          'Birthday',
        ],
      ],
      [
        'Any night',
        [
          'Heartbreak Hotel',
          'Campfire',
          'Rainy night',
          'Starlight',
          'Disco',
          'Broadway',
          'Arcade',
          'Thunder',
          'Yacht rock',
          'Honky-tonk',
          'Autumn',
        ],
      ],
    ]);
    // Every theme is offered, once
    expect(SHOW_THEME_GROUPS.flatMap((group) => group.themes)).toHaveLength(SHOW_THEMES.length);
    const ids = SHOW_THEMES.map((theme) => theme.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z_]{1,39}$/);
    const names = SHOW_THEMES.map((theme) => theme.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('name a theme by its id, and nothing else', () => {
    expect(showTheme('christmas')?.name).toBe('Christmas');
    expect(showTheme('')).toBeNull();
    expect(showTheme('easter')).toBeNull();
    expect(showTheme(undefined)).toBeNull();
    expect(cleanShowTheme('halloween')).toBe('halloween');
    expect(cleanShowTheme('Halloween')).toBe('');
    expect(cleanShowTheme(7)).toBe('');
  });

  it.each(SHOW_THEMES)('$name replaces only colours the app has', (theme) => {
    for (const [token, color] of Object.entries(theme.tokens)) {
      expect(Object.keys(appColors), token).toContain(token);
      expect(color, token).toMatch(HEX);
    }
    // The page and a dialog are one ground, as in the app's own look
    expect(theme.tokens.surface).toBe(theme.tokens.bg);
  });

  it.each(SHOW_THEMES)('$name keeps the contrast the app is held to', (theme) => {
    const colors = { ...appColors, ...theme.tokens };
    const ratio = (fg: string, bg: string) => contrast(channels(colors[fg]), channels(colors[bg]));
    for (const surface of SURFACES) {
      expect(ratio('text', surface), `text on ${surface}`).toBeGreaterThanOrEqual(7);
      for (const name of ['text-muted', 'accent', 'success', 'warning', 'danger', 'focus']) {
        expect(ratio(name, surface), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(ratio('sung', 'bg')).toBeGreaterThanOrEqual(7);
    expect(ratio('accent-text', 'accent')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('accent-text', 'accent-hover')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('text-inverse', 'danger')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('border', 'bg')).toBeGreaterThanOrEqual(3);
  });

  it.each(SHOW_THEMES)('$name tells what is lit from a warning and an error', (theme) => {
    // The host reads these apart at a glance: the lit colour is never a status colour
    const colors = { ...appColors, ...theme.tokens };
    expect(colors.accent).not.toBe(colors.warning);
    expect(colors.accent).not.toBe(colors.danger);
    expect(colors.accent).not.toBe(colors.success);
  });

  it('give the colours as the properties the tokens are read from', () => {
    const variables = themeVariables(showTheme('christmas'));
    expect(variables['--theme-bg']).toBe('#07180f');
    expect(variables['--theme-bg-rgb']).toBe('7 24 15');
    expect(Object.keys(variables)).toHaveLength(
      2 * Object.keys(showTheme('christmas')!.tokens).length
    );
    expect(themeVariables(null)).toEqual({});
  });
});

describe('a theme’s bulbs and pieces', () => {
  it.each(SHOW_THEMES)('$name lights a row of bulbs in its colours, in turn', (theme) => {
    const bulbs = themeBulbs(theme);
    expect(bulbs).toHaveLength(BULBS_PER_ROW);
    for (const color of theme.bulbs) expect(color).toMatch(HEX);
    expect(bulbs.slice(0, theme.bulbs.length)).toEqual(theme.bulbs);
    expect(bulbs[theme.bulbs.length]).toBe(theme.bulbs[0]);
  });

  it.each(SHOW_THEMES)('$name scatters its pieces the same way every time', (theme) => {
    const pieces = themePieces(theme);
    expect(pieces).toHaveLength(theme.pieces.count);
    expect(themePieces(theme)).toEqual(pieces);
    const [small, large] = theme.pieces.size;
    const [quick, slow] = theme.pieces.seconds;
    for (const piece of pieces) {
      expect(theme.pieces.colors).toContain(piece.color);
      expect(piece.size).toBeGreaterThanOrEqual(small);
      expect(piece.size).toBeLessThanOrEqual(large);
      expect(piece.seconds).toBeGreaterThanOrEqual(quick);
      expect(piece.seconds).toBeLessThanOrEqual(slow);
      // Part-way across when the card opens, so the card is never empty at first
      expect(piece.startedAgo).toBeGreaterThanOrEqual(0);
      expect(piece.startedAgo).toBeLessThanOrEqual(piece.seconds);
      // It rests on the card, and its way starts and ends outside it
      expect(piece.x).toBeGreaterThanOrEqual(0);
      expect(piece.x).toBeLessThanOrEqual(100);
      expect(piece.y).toBeGreaterThanOrEqual(0);
      expect(piece.y).toBeLessThanOrEqual(100);
      const across = theme.pieces.motion === 'cross' ? 'x' : 'y';
      for (const end of [piece.from[across], piece.to[across]]) {
        expect(end < 0 || end > 100).toBe(true);
      }
      expect(piece.from[across]).not.toBe(piece.to[across]);
    }
  });

  it('moves each kind of piece its own way', () => {
    const way = (id: string) => {
      const [piece] = themePieces(showTheme(id)!);
      return { from: piece.from, to: piece.to };
    };
    // Snow and confetti fall, hearts rise
    expect(way('christmas').from.y).toBeLessThan(0);
    expect(way('christmas').to.y).toBeGreaterThan(100);
    expect(way('new_year').from.y).toBeLessThan(0);
    expect(way('valentines').from.y).toBeGreaterThan(100);
    expect(way('valentines').to.y).toBeLessThan(0);
    // Bats cross, from both sides, and stay off the bottom of the card where the code is
    const bats = themePieces(showTheme('halloween')!);
    expect(bats.some((bat) => bat.from.x < 0)).toBe(true);
    expect(bats.some((bat) => bat.from.x > 100)).toBe(true);
    for (const bat of bats) expect(bat.y).toBeLessThanOrEqual(75);
  });

  it('tells two themes with the same piece apart by its way and its pace', () => {
    const piece = (id: string) => showTheme(id)!.pieces;
    const first = (id: string) => themePieces(showTheme(id)!)[0];
    // A heartbreak's hearts are a valentine's, sinking
    expect(piece('heartbreak').shape).toBe(piece('valentines').shape);
    expect(first('heartbreak').from.y).toBeLessThan(0);
    expect(first('heartbreak').to.y).toBeGreaterThan(100);
    // One square is snow, an ember, a raindrop or a star
    for (const id of ['campfire', 'rain', 'starlight']) expect(piece(id).shape).toBe('snow');
    expect(first('campfire').from.y).toBeGreaterThan(100);
    expect(first('campfire').to.y).toBeLessThan(0);
    expect(first('rain').from.y).toBeLessThan(0);
    expect(piece('rain').seconds[1]).toBeLessThan(piece('christmas').seconds[0]);
    expect(first('starlight').from.y).toBe(first('starlight').y);
    expect(piece('starlight').seconds[0]).toBeGreaterThan(piece('christmas').seconds[1]);
    // A star falls on Broadway, rises on the Fourth of July and crosses a honky-tonk
    for (const id of ['broadway', 'fourth_of_july', 'honky_tonk']) {
      expect(piece(id).shape).toBe('star');
    }
    expect(first('broadway').to.y).toBeGreaterThan(100);
    expect(first('fourth_of_july').to.y).toBeLessThan(0);
    expect(first('honky_tonk').from.y).toBe(first('honky_tonk').y);
  });

  it('turns a piece that faces one way round when it goes the other', () => {
    // A cat is drawn facing right: the ones that cross from the right are mirrored
    expect(PIECE_SHAPES.cat.faces).toBe('right');
    const cats = themePieces(showTheme('friday_thirteenth')!);
    expect(cats.some((cat) => cat.mirrored)).toBe(true);
    for (const cat of cats) expect(cat.mirrored).toBe(cat.from.x > cat.to.x);
    // A bat looks the same both ways, and nothing that falls or rises is turned
    for (const id of ['halloween', 'honky_tonk', 'birthday', 'christmas']) {
      expect(themePieces(showTheme(id)!).every((each) => !each.mirrored)).toBe(true);
    }
  });

  it.each(SHOW_THEMES)('$name keeps the words readable over its larger pieces', (theme) => {
    // A piece wider than a letter's stroke passes behind whole letters: the words, which
    // are large, keep 3:1 over it. Snow and confetti are smaller than a stroke
    for (const color of theme.pieces.colors) expect(color).toMatch(HEX);
    if (theme.pieces.size[1] <= 3) return;
    const text = channels({ ...appColors, ...theme.tokens }.text);
    for (const color of theme.pieces.colors) {
      expect(contrast(text, channels(color)), color).toBeGreaterThanOrEqual(3);
    }
  });

  it('draws every shape from squares on an even grid', () => {
    for (const [name, { rows }] of Object.entries(PIECE_SHAPES)) {
      for (const row of rows) {
        expect(row, name).toMatch(/^[X.]+$/);
        expect(row.length, name).toBe(rows[0].length);
      }
    }
    expect(shapePath('snow')).toEqual({ path: 'M0 0h1v1H0z', width: 1, height: 1 });
    const heart = shapePath('heart');
    expect([heart.width, heart.height]).toEqual([7, 6]);
    // A run of squares is one rectangle: the top of a heart is two
    expect(heart.path.startsWith('M1 0h2v1H1zM4 0h2v1H4z')).toBe(true);
    // Every theme's piece is a shape there is, and no shape is left unused
    expect([...new Set(SHOW_THEMES.map((theme) => theme.pieces.shape))].sort()).toEqual(
      Object.keys(PIECE_SHAPES).sort()
    );
  });
});
