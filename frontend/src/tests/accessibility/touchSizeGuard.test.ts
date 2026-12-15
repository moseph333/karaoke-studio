/**
 * Keeps controls and text fields finger-sized on every touch screen, however wide.
 *
 * A tablet, or a phone held sideways, is as wide as a desktop. A control that shrinks below
 * 44 px at a width breakpoint (`md:min-h-[32px]`) is then too small to touch, and a text
 * field whose text drops under 16 px (`text-base sm:text-sm`) makes iOS zoom the page in when
 * it takes focus. Both may shrink only for the `mouse:` screen, which asks what the pointer
 * is, not how wide the window is.
 */
import { describe, it, expect } from 'vitest';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const nodeRequire = eval('require') as (mod: string) => any;
const fs = nodeRequire('fs');
const path = nodeRequire('path');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const nodeProcess = (globalThis as any).process;

const frontendRoot: string = fs.existsSync(path.resolve(nodeProcess.cwd(), 'src/components'))
  ? nodeProcess.cwd()
  : path.resolve(nodeProcess.cwd(), 'frontend');
const srcRoot = path.join(frontendRoot, 'src');

const WIDTH_SCREENS = '(?:sm|md|lg|xl|2xl|studio)';
/** A minimum under 44 px set at a width breakpoint: `md:min-h-[36px]`. (`min-h-0` and
 *  `min-w-0` are left alone: they let a flex child shrink and sit on containers.) */
const MIN_SHRINKS_BY_WIDTH = new RegExp(
  `(?<![\\w:-])${WIDTH_SCREENS}:min-[hw]-\\[(\\d+)px\\]`,
  'g'
);
/** A fixed size under 44 px (Tailwind's 11) set at a width breakpoint: `sm:h-7`. */
const SIZE_SHRINKS_BY_WIDTH = new RegExp(
  `(?<![\\w:-])${WIDTH_SCREENS}:[hw]-(\\d+(?:\\.5)?)(?![\\w./-])`,
  'g'
);
/** 16 px text that drops to 14 or 13 px at a width breakpoint: the text-field recipe. */
const FIELD_TEXT_SHRINKS_BY_WIDTH = new RegExp(
  `\\btext-base\\b[^'"\`\\n]*(?<![\\w:-])${WIDTH_SCREENS}:text-(?:xs|sm)\\b|` +
    `(?<![\\w:-])${WIDTH_SCREENS}:text-(?:xs|sm)\\b[^'"\`\\n]*\\btext-base\\b`
);

/** A minimum height between 24 and 43 px with no `mouse:` in front of it: a control that
 *  is too short for a finger on every screen, not only on wide ones. (Smaller values are
 *  marks and checkboxes inside a taller target; larger ones are fine.) */
const SHORT_FOR_EVERY_POINTER = /(?<![\w:-])min-h-\[(2[4-9]|3\d|4[0-3])px\]/g;

/** Text set in pixels below the app's smallest size, 13 px (`text-xs`). */
const TEXT_UNDER_THE_SMALLEST = /(?<![\w-])text-\[(\d+)px\]/g;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir).flatMap((name: string) => {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) return name === 'tests' ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

const files = sourceFiles(srcRoot);
const relative = (file: string) => path.relative(srcRoot, file).split(path.sep).join('/');

describe('touch size guard', () => {
  it('reads the app’s sources', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it('shrinks controls for a mouse, never for a wide screen', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const rel = relative(file);
      const source: string = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(MIN_SHRINKS_BY_WIDTH)) {
        if (Number(match[1]) < 44) offenders.push(`${rel}: ${match[0]} (use mouse:)`);
      }
      for (const match of source.matchAll(SIZE_SHRINKS_BY_WIDTH)) {
        // Tailwind's spacing scale: 11 is 44 px
        if (Number(match[1]) < 11) offenders.push(`${rel}: ${match[0]} (use mouse:)`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('starts no control shorter than 44px: it is shrunk for a mouse, or not at all', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source: string = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(SHORT_FOR_EVERY_POINTER)) {
        offenders.push(`${relative(file)}: ${match[0]} (min-h-[44px] mouse:${match[0]})`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('sets no text smaller than 13px', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source: string = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(TEXT_UNDER_THE_SMALLEST)) {
        if (Number(match[1]) < 13) offenders.push(`${relative(file)}: ${match[0]} (use text-xs)`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps text fields at 16px on touch screens', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source: string = fs.readFileSync(file, 'utf8');
      source.split('\n').forEach((line, index) => {
        if (FIELD_TEXT_SHRINKS_BY_WIDTH.test(line)) {
          offenders.push(`${relative(file)}:${index + 1} (use mouse:text-sm)`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });

  it('defines the mouse screen by the pointer, at desktop width', () => {
    const config: string = fs.readFileSync(path.join(frontendRoot, 'tailwind.config.js'), 'utf8');
    const raw = /mouse:\s*\{\s*raw:\s*'([^']+)'/.exec(config)?.[1] ?? '';
    // Every alternative is desktop-wide and names a pointer that is not a finger
    const alternatives = raw.split(',').map((part) => part.trim());
    expect(alternatives.length).toBeGreaterThan(0);
    for (const alternative of alternatives) {
      expect(alternative).toContain('(min-width: 768px)');
      expect(alternative).toMatch(/\(pointer: (?:fine|none)\)/);
      expect(alternative).not.toContain('coarse');
    }
  });
});
