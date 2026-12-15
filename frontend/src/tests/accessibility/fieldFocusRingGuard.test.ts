/**
 * Keeps keyboard focus easy to find on every text field and select.
 *
 * Buttons show focus with a 2 px yellow ring set off from the control. Fields used to show
 * it with their border turning from off-white to yellow and a 1 px ring drawn on that same
 * border, which is too small a change to find the focus by. A field takes `fieldFocus`
 * (`components/ui/variants`), the buttons' ring with the border lit as well.
 */
import { describe, it, expect } from 'vitest';
import { fieldFocus, focusRing } from '../../components/ui/variants';
import { inputBase } from '../../components/ui/Field';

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

/** A 1 px focus ring: `focus:ring-1`, `focus-visible:ring-1`, `focus-within:ring-1`. */
const THIN_FOCUS_RING = /(?<![\w-])focus(?:-visible|-within)?:ring-1(?![\w-])/g;

/** A focus ring drawn at part strength: `focus-visible:ring-theme-focus/60`. */
const FAINT_FOCUS_RING = /(?<![\w-])focus(?:-visible|-within)?:ring-theme-focus\/\d+/g;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir).flatMap((name: string) => {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) return name === 'tests' ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

const files = sourceFiles(srcRoot);
const relative = (file: string) => path.relative(srcRoot, file).split(path.sep).join('/');

describe('field focus ring guard', () => {
  it('reads the app’s sources', () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it('draws no focus ring thinner than 2px', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source: string = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(THIN_FOCUS_RING)) {
        offenders.push(`${relative(file)}: ${match[0]} (use fieldFocus)`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('draws no focus ring at part strength', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source: string = fs.readFileSync(file, 'utf8');
      for (const match of source.matchAll(FAINT_FOCUS_RING)) {
        offenders.push(`${relative(file)}: ${match[0]} (use focusRing)`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the stage’s focus outline at 2px or more on a small stage', () => {
    const css: string = fs.readFileSync(path.join(srcRoot, 'index.css'), 'utf8');
    const rule = css.slice(css.indexOf('.ks-word:focus-visible'));
    expect(rule.slice(0, rule.indexOf('}'))).toContain(
      'outline: max(2px, calc(var(--u) * 0.3)) solid currentColor'
    );
  });

  it('gives a field the buttons’ ring and lights its border', () => {
    expect(fieldFocus).toContain(focusRing);
    expect(fieldFocus).toContain('focus:border-theme-accent');
    expect(focusRing).toContain('focus-visible:ring-2');
    expect(focusRing).toContain('focus-visible:ring-offset-2');
  });

  it('builds the shared text field on that recipe', () => {
    expect(inputBase).toContain(fieldFocus);
  });
});
