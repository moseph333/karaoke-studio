/**
 * A picture that loads as it comes into view says so before it says where it is.
 *
 * React sets an element's attributes in the order they are written, and Safari's engine
 * starts loading a picture the moment its address is set. The library wrote the address
 * first, so every cover was fetched at once, lazy or not, and the WebKit that came with
 * Playwright 1.66 then fetched each a second time when it scrolled into view: twelve
 * requests for six covers, which browser-tests/tests/home.spec.ts counts.
 */
import { describe, expect, it } from 'vitest';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const nodeRequire = eval('require') as (mod: string) => any;
const fs = nodeRequire('fs');
const path = nodeRequire('path');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cwd: string = (globalThis as any).process.cwd();
const srcRoot: string = fs.existsSync(path.resolve(cwd, 'src/components'))
  ? path.resolve(cwd, 'src')
  : path.resolve(cwd, 'frontend/src');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir).flatMap((name: string) => {
    const file = path.join(dir, name);
    if (fs.statSync(file).isDirectory()) return name === 'tests' ? [] : sourceFiles(file);
    return name.endsWith('.tsx') ? [file] : [];
  });
}

/** What gives a picture its address: `src`, `srcSet`, or a spread that may hold them. */
const ADDRESS = /\bsrc(?:Set)?=|\{\.\.\./;

/** The pictures of a file that set `loading` after their address. */
export function lateLoading(source: string): string[] {
  return (source.match(/<img\b[\s\S]*?\/>/g) ?? []).filter((tag) => {
    const loading = tag.search(/\bloading=/);
    const address = tag.search(ADDRESS);
    return loading !== -1 && address !== -1 && address < loading;
  });
}

describe('a picture that loads lazily', () => {
  it('sets loading before its address, in every component', () => {
    const late = sourceFiles(srcRoot).flatMap((file) =>
      lateLoading(fs.readFileSync(file, 'utf8')).map(() => path.relative(srcRoot, file))
    );

    expect(late).toEqual([]);
  });

  it('is found when the address comes first, written out or spread', () => {
    expect(lateLoading('<img src={a} alt="" loading="lazy" />')).toHaveLength(1);
    expect(lateLoading('<img {...coverArt(p)} alt="" loading="lazy" />')).toHaveLength(1);
    expect(lateLoading('<img srcSet={a} loading="lazy" src={b} />')).toHaveLength(1);
  });

  it('is left alone when loading comes first, or is not asked for', () => {
    expect(lateLoading('<img alt="" loading="lazy" {...coverArt(p)} />')).toEqual([]);
    expect(lateLoading('<img alt="" loading="lazy" src={a} />')).toEqual([]);
    expect(lateLoading('<img {...coverArt(p)} alt="" />')).toEqual([]);
  });
});
