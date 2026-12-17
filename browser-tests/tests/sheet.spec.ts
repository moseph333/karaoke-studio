/**
 * The chord and lyric sheet (`/?sheet=<song>`): a page a player reads on a phone or a
 * tablet, prints, or saves as a PDF. What only a real browser shows: every chord sits over
 * its own word and none runs into the next, on a phone's width as on a desk's; the page is
 * black on white; printed, it loses its controls; and the way in from the studio and back
 * stays in one window.
 */

import type { Page } from '@playwright/test';
import { violations } from './support/axe';
import { FRESH, LOCKED, PASSPHRASES, SONG } from './support/servers';
import { expect, openSong, sidewaysOverflow, test } from './support/fixtures';

const paper = (page: Page) => page.getByTestId('sheet-paper');

async function openSheet(page: Page, id: string = SONG.id): Promise<void> {
  await page.goto(`/?sheet=${id}`);
  await expect(paper(page)).toBeVisible();
}

interface Placed {
  word: string;
  chord: string;
  /** The chord's box and its word's, in page pixels. */
  chordBox: { left: number; right: number; bottom: number };
  wordBox: { left: number; top: number };
}

/** Every chord on the sheet with the word it sits over, as the browser laid them out. */
const placedChords = (page: Page): Promise<Placed[]> =>
  page.evaluate(() => {
    const found: Placed[] = [];
    for (const unit of document.querySelectorAll('[data-testid="sheet-word"]')) {
      const chord = unit.querySelector('[data-testid="sheet-chord"]');
      const word = unit.lastElementChild;
      if (!chord || !word || word === chord.parentElement) continue;
      const c = chord.getBoundingClientRect();
      const w = word.getBoundingClientRect();
      found.push({
        word: word.textContent ?? '',
        chord: chord.textContent ?? '',
        chordBox: { left: c.left, right: c.right, bottom: c.bottom },
        wordBox: { left: w.left, top: w.top },
      });
    }
    return found;
  });

/** Chords on one row that touch or overlap: the "C#mF#" of the old text sheet. */
const gluedChords = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const boxes = [...document.querySelectorAll('[data-testid="sheet-chord"]')].map((chord) => ({
      name: chord.textContent ?? '',
      box: chord.getBoundingClientRect(),
    }));
    const glued: string[] = [];
    for (let i = 1; i < boxes.length; i += 1) {
      const before = boxes[i - 1];
      const after = boxes[i];
      const sameRow = Math.abs(before.box.top - after.box.top) < 2;
      if (sameRow && after.box.left - before.box.right < 3) {
        glued.push(`${before.name}${after.name}`);
      }
    }
    return glued;
  });

async function expectASheetThatReads(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: SONG.title })).toBeVisible();
  await expect(paper(page)).toContainText(SONG.firstLine.split(' ')[0]);

  const placed = await placedChords(page);
  expect(placed.length).toBeGreaterThan(10);
  for (const { word, chord, chordBox, wordBox } of placed) {
    // Over its word: above it, and starting where the word starts
    expect(chordBox.bottom, `${chord} over "${word}"`).toBeLessThanOrEqual(wordBox.top + 1);
    expect(Math.abs(chordBox.left - wordBox.left), `${chord} over "${word}"`).toBeLessThan(2);
  }
  expect(await gluedChords(page)).toEqual([]);
  expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);

  // Paper: black on white whatever the app's colours
  const colours = await paper(page).evaluate((sheet) => {
    const style = getComputedStyle(sheet);
    return [style.color, style.backgroundColor];
  });
  expect(colours).toEqual(['rgb(0, 0, 0)', 'rgb(255, 255, 255)']);
}

test.describe('the sheet on a desk @everywhere', () => {
  test('puts every chord over its word, black on white', async ({ page }) => {
    await openSheet(page);

    await expectASheetThatReads(page);
    // The demo song is a duet: its parts are named where the singer changes
    await expect(page.getByTestId('sheet-part').first()).toBeVisible();
    await expect(page.getByTestId('sheet-key-line')).toContainText('Key: C major');
  });

  test('prints the sheet without its controls', async ({ page }) => {
    await openSheet(page);
    await expect(page.getByTestId('sheet-controls')).toBeVisible();

    await page.emulateMedia({ media: 'print' });

    await expect(page.getByTestId('sheet-controls')).toBeHidden();
    await expect(paper(page)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: SONG.title })).toBeVisible();
    expect(await gluedChords(page)).toEqual([]);
  });

  test('changes the sheet, never the song: full chords, lyrics only, key and capo', async ({
    page,
  }) => {
    await openSheet(page);
    const chordsOnPaper = () => paper(page).getByTestId('sheet-chord');
    const withChords = await chordsOnPaper().count();

    await page.getByRole('radio', { name: 'Lyrics only' }).click();
    await expect(chordsOnPaper()).toHaveCount(0);
    await expect(paper(page)).toContainText(SONG.firstLine.split(' ')[0]);
    // Larger type for lyrics alone
    const large = await paper(page).evaluate((sheet) =>
      parseFloat(getComputedStyle(sheet).fontSize)
    );
    expect(large).toBeGreaterThanOrEqual(20);

    await page.getByRole('radio', { name: 'Plain' }).click();
    await expect(chordsOnPaper()).toHaveCount(withChords);

    // Up three semitones: C major reads E flat major, with flats
    for (let press = 0; press < 3; press += 1) {
      await page.getByRole('button', { name: 'Sheet key one semitone up' }).click();
    }
    await expect(page.getByTestId('sheet-key')).toContainText('E flat major');
    await expect(page.getByTestId('sheet-key-line')).toContainText(
      'Key: E flat major (3 semitones up from C major).'
    );
    await expect(chordsOnPaper().first()).toHaveText(/^(Eb|Ab|Bb|Cm)$/);
    // In E flat a capo on the third fret gives the song's own open shapes back
    await page.getByTestId('sheet-capo-suggestion').click();
    await expect(page.getByLabel('Capo')).toHaveValue('3');
    await expect(page.getByTestId('sheet-key-line')).toContainText('Capo 3, play in C major.');
    await expect(chordsOnPaper().first()).toHaveText(/^(C|F|G|Am)$/);

    // The song itself is where it was
    const song = await (await page.request.get(`/api/project/${SONG.id}`)).json();
    expect(song.semitones ?? 0).toBe(0);
  });

  test('is reached from the studio in the same window, and leads back', async ({
    page,
    context,
  }) => {
    await openSong(page);
    await page.keyboard.press('c');
    await page.getByRole('button', { name: 'Sheet: open the chord and lyric sheet' }).click();

    await expect(page).toHaveURL(new RegExp(`[?&]sheet=${SONG.id}\\b`));
    await expect(paper(page)).toBeVisible();
    expect(context.pages()).toHaveLength(1);

    await page.getByRole('link', { name: 'Back to the song' }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]project=${SONG.id}\\b`));
    await expect(page.getByTestId('stage-frame')).toBeVisible();
  });

  test('passes axe, reading and while chords are fixed', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'axe runs in Chromium');
    await openSheet(page);
    expect(await violations(page)).toEqual([]);

    await page.getByRole('button', { name: 'Fix the chords' }).click();
    await expect(page.getByRole('button', { name: /: change this chord$/ }).first()).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });
});

test.describe('the sheet on a phone @phone', () => {
  test('keeps every chord over its word on a phone', async ({ page }) => {
    await openSheet(page);

    await expectASheetThatReads(page);
  });

  test('wraps a line that is too long for the screen, chords and all', async ({ page }) => {
    // The narrowest phone still sold, with the type at its largest for a sheet with chords
    await page.setViewportSize({ width: 320, height: 640 });
    await openSheet(page);
    await page.getByRole('radio', { name: 'Full' }).click();
    await expect(paper(page)).toHaveAttribute('data-mode', 'full');
    await paper(page).evaluate((sheet) => {
      sheet.style.fontSize = '26px';
    });

    const rowsOfLongestLine = await page.evaluate(() => {
      const lines = [...document.querySelectorAll('[data-testid="sheet-line"] p')].filter((line) =>
        line.querySelector('[data-testid="sheet-word"]')
      );
      const tops = (line: Element) =>
        new Set(
          [...line.querySelectorAll('[data-testid="sheet-word"]')].map((unit) =>
            Math.round(unit.getBoundingClientRect().bottom)
          )
        ).size;
      return Math.max(...lines.map(tops));
    });
    expect(rowsOfLongestLine).toBeGreaterThan(1);
    await expectASheetThatReads(page);
  });

  test('has controls a finger can press', async ({ page }) => {
    await openSheet(page);

    const small = await page.getByTestId('sheet-controls').evaluate((controls) =>
      [...controls.querySelectorAll<HTMLElement>('button, a[href], select')]
        .map((control) => ({
          what: control.getAttribute('aria-label') || control.textContent || control.tagName,
          box: control.getBoundingClientRect(),
        }))
        .filter(({ box }) => box.width > 0 && (box.height < 43.5 || box.width < 43.5))
        .map(({ what, box }) => `${what.trim()} ${Math.round(box.width)}x${Math.round(box.height)}`)
    );
    expect(small).toEqual([]);
  });

  test('prints from a phone without its controls', async ({ page }) => {
    await openSheet(page);

    await page.emulateMedia({ media: 'print' });

    await expect(page.getByTestId('sheet-controls')).toBeHidden();
    await expect(paper(page)).toBeVisible();
  });
});

test.describe('fixing chords on the sheet', () => {
  // The demo song of a studio with no other songs: nothing else reads its chords
  test.use({ baseURL: FRESH.url });

  test('renames every chord of a name, and takes it back with Undo', async ({ page }) => {
    await page.request.post('/api/demo-song');
    await openSheet(page, 'demo-song');
    const stored = async (): Promise<string[]> => {
      const answer = await (await page.request.get('/api/project/demo-song/chords')).json();
      return answer.chords.map((chord: { chord: string }) => chord.chord);
    };
    const before = await stored();
    const amCount = before.filter((name) => name === 'Am').length;
    expect(amCount).toBeGreaterThan(1);

    await page.getByRole('button', { name: 'Fix the chords' }).click();
    await page.getByRole('button', { name: 'Am: change this chord' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Chord Am' });
    await dialog.getByRole('textbox', { name: 'The chord', exact: true }).fill('Am7');
    await dialog.getByRole('button', { name: `Change all ${amCount} Am chords to Am7` }).click();

    await expect(page.getByTestId('sheet-said')).toHaveText('Every Am is now Am7.');
    await expect(
      page.getByRole('button', { name: 'Am7: change this chord' }).first()
    ).toBeVisible();
    expect((await stored()).filter((name) => name === 'Am7')).toHaveLength(amCount);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('sheet-said')).toHaveText('The last change is undone.');
    expect(await stored()).toEqual(before);
  });
});

test.describe('the sheet of a studio with a passphrase', () => {
  test.use({ baseURL: LOCKED.url, expectedProblems: /\b401\b/ });

  test('asks for the sign-in, then shows the sheet where the reader was going', async ({
    page,
  }) => {
    await page.goto(`/?sheet=${SONG.id}`);

    const welcome = page.getByRole('dialog', { name: 'Welcome to Karaoke Studio' });
    await expect(welcome).toBeVisible();
    await expect(paper(page)).toBeHidden();
    await welcome.getByRole('textbox', { name: 'Studio passphrase' }).fill(PASSPHRASES.studio);
    await welcome.getByRole('textbox', { name: 'Your nickname' }).fill('Tester');
    await welcome.getByRole('button', { name: 'Enter Studio' }).click();

    await expect(paper(page)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`[?&]sheet=${SONG.id}\\b`));
  });
});
