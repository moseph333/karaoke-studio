/**
 * A song's chord and lyric sheet (`/?sheet=<song id>`): a page to read on a phone or a
 * tablet on a music stand, to print, or to save as a PDF from the print dialog.
 *
 * It opens in the studio's own window with a way back to the song: a new tab from an
 * installed iPhone app would be Safari, which holds no sign-in. It asks the server for the
 * sheet (`GET /api/project/{id}/sheet`) and for nothing else of the song, so it sits behind
 * the studio's sign-in as every song does.
 *
 * The controls at the top are the reader's and change the sheet alone, never the track:
 * plain or full chords or lyrics only, the key the sheet is written in, and a capo. "Fix the
 * chords" turns every chord and word into a button and saves each change at once, with Undo.
 * The controls are not printed.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Download, Minus, Pencil, Plus, Printer, Undo2 } from 'lucide-react';
import { apiFetch, readApiError } from '../../api';
import { useStudioAuth } from '../../hooks/useStudioAuth';
import { useUpdatePrompt } from '../../hooks/useUpdatePrompt';
import type { ChordSegment } from '../../types';
import {
  addChord,
  canMoveChord,
  countNamed,
  moveChord,
  removeChords,
  renameChords,
  renameEvery,
} from '../../utils/chordEdits';
import { writeChord } from '../../utils/chords';
import { cn } from '../../utils/cn';
import {
  CAPO_MAX,
  DEFAULT_SHEET_OPTIONS,
  SEMITONES_MAX,
  SheetError,
  fetchSheet,
  fretName,
  sheetTextPath,
  wordsInOrder,
  type Sheet,
  type SheetChord,
  type SheetMode,
  type SheetOptions,
  type SheetWord,
} from '../../utils/sheet';
import { songUrl } from '../../utils/sheetLink';
import { keyInWords } from '../../utils/songKey';
import { AuthModal } from '../AuthModal';
import { Button } from '../ui/Button';
import { SegmentedControl } from '../ui/SegmentedControl';
import { fieldFocus, focusRing } from '../ui/variants';
import { SheetChordDialog, type ChordTarget } from './SheetChordDialog';
import { PAPER, SheetPaper } from './SheetPaper';

export interface SheetPageProps {
  songId: string;
}

// The type on a screen and on paper: larger for lyrics alone, which are read from further
// away. Paper keeps its margins, and the page is white under the sheet when printed.
const SHEET_CSS = `
.ks-sheet { font-size: 17px; line-height: 1.4; }
.ks-sheet[data-mode='none'] { font-size: 22px; line-height: 1.5; }
@page { margin: 14mm; }
@media print {
  html, body { background: #ffffff !important; }
  .ks-sheet { font-size: 11.5pt; padding: 0 !important; max-width: none !important; }
  .ks-sheet[data-mode='none'] { font-size: 15pt; }
}
`;

const MODES: ReadonlyArray<{ value: SheetMode; label: string }> = [
  { value: 'plain', label: 'Plain' },
  { value: 'full', label: 'Full' },
  { value: 'none', label: 'Lyrics only' },
];

const UNDO_STEPS = 20;

const stepper = cn(
  'flex min-h-[44px] min-w-[44px] items-center justify-center border border-theme-border text-theme-text transition-colors hover:bg-theme-text hover:text-theme-text-inverse disabled:cursor-not-allowed disabled:opacity-40 mouse:min-h-[32px] mouse:min-w-[32px]',
  focusRing
);
const labelCls = 'text-sm font-semibold text-theme-text';

/** How far the sheet is moved from the song's own key, in words. */
function movedInWords(semitones: number): string {
  if (!semitones) return 'the song’s own key';
  const steps = Math.abs(semitones);
  return `${steps} semitone${steps === 1 ? '' : 's'} ${semitones > 0 ? 'up' : 'down'}`;
}

export const SheetPage: React.FC<SheetPageProps> = ({ songId }) => {
  useUpdatePrompt();
  const auth = useStudioAuth();
  const [options, setOptions] = useState<SheetOptions>(DEFAULT_SHEET_OPTIONS);
  const [fixing, setFixing] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [error, setError] = useState<SheetError | null>(null);
  const [reload, setReload] = useState(0);
  // Which asking the sheet on screen answers: behind `reload` while a newer one is on its way
  const [drawn, setDrawn] = useState(-1);

  // While chords are fixed the sheet shows them as they are stored: full names, no capo
  const asked: SheetOptions = fixing ? { ...options, mode: 'full', capo: 0 } : options;
  const { semitones, capo, mode } = asked;

  useEffect(() => {
    const aborter = new AbortController();
    fetchSheet(songId, { semitones, capo, mode }, aborter.signal)
      .then((found) => {
        setSheet(found);
        setDrawn(reload);
        setError(null);
      })
      .catch((err: unknown) => {
        if (aborter.signal.aborted) return;
        setError(err instanceof SheetError ? err : new SheetError('The sheet did not open', 0));
      });
    return () => aborter.abort();
  }, [songId, semitones, capo, mode, reload, auth.authToken]);

  useEffect(() => {
    document.title = sheet ? `${sheet.title}: chords and lyrics` : 'Chords and lyrics';
  }, [sheet]);

  // --- Fixing chords by hand ---------------------------------------------------------------
  const [stored, setStored] = useState<ChordSegment[] | null>(null);
  const chordsRevRef = useRef(0);
  const [undo, setUndo] = useState<ChordSegment[][]>([]);
  const [saving, setSaving] = useState(false);
  const [fixError, setFixError] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [pressed, setPressed] = useState<
    { chord: SheetChord; word: SheetWord | null } | { word: SheetWord } | null
  >(null);

  // The chords the page held when "Fix the chords" was last switched off. Switched on again,
  // the stored chords are read anew: while the page only showed the sheet nobody was watching
  // for a change made somewhere else, and the next save, which sends the whole list, would
  // have put the old chords back over it.
  const heldRef = useRef<ChordSegment[] | null>(null);

  useEffect(() => {
    if (!fixing || stored) return;
    let stale = false;
    apiFetch(`/api/project/${encodeURIComponent(songId)}/chords`)
      .then(async (res) => {
        if (!res.ok) throw new Error(await readApiError(res, 'The chords could not be read'));
        return res.json();
      })
      .then((data) => {
        if (stale) return;
        const read = Array.isArray(data?.chords) ? (data.chords as ChordSegment[]) : [];
        if (typeof data?.chords_rev === 'number') chordsRevRef.current = data.chords_rev;
        const held = heldRef.current;
        heldRef.current = null;
        if (held && JSON.stringify(held) !== JSON.stringify(read)) {
          // Changed elsewhere meanwhile: the sheet is drawn anew, and the undo steps, which
          // hold whole lists from before that change, are dropped
          setUndo([]);
          setReload((n) => n + 1);
          setSaid('The chords were changed somewhere else. The sheet shows them as they are now.');
        }
        setStored(read);
      })
      .catch((err: unknown) => {
        if (!stale)
          setFixError(err instanceof Error ? err.message : 'The chords could not be read');
      });
    return () => {
      stale = true;
    };
  }, [fixing, stored, songId]);

  const savingRef = useRef(false);
  const storedRef = useRef(stored);
  storedRef.current = stored;

  // Every save sends the whole list, so chords changed somewhere else since this page read
  // them (the studio in another tab) would be saved over. Coming back to the page reads
  // them again; when they differ the sheet is drawn anew, and the undo steps, which hold
  // whole lists from before that change, are dropped.
  useEffect(() => {
    if (!fixing) return;
    const lookAgain = () => {
      const had = storedRef.current;
      if (!had || savingRef.current || document.visibilityState === 'hidden') return;
      apiFetch(`/api/project/${encodeURIComponent(songId)}/chords`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          // Not when this page changed them meanwhile: its own are the newer ones
          if (!Array.isArray(data?.chords) || storedRef.current !== had || savingRef.current)
            return;
          if (JSON.stringify(data.chords) === JSON.stringify(had)) return;
          if (typeof data?.chords_rev === 'number') chordsRevRef.current = data.chords_rev;
          setStored(data.chords as ChordSegment[]);
          setUndo([]);
          setPressed(null);
          setReload((n) => n + 1);
          setSaid('The chords were changed somewhere else. The sheet shows them as they are now.');
        })
        .catch(() => {
          // Not reachable just now: the next save says so
        });
    };
    window.addEventListener('focus', lookAgain);
    document.addEventListener('visibilitychange', lookAgain);
    return () => {
      window.removeEventListener('focus', lookAgain);
      document.removeEventListener('visibilitychange', lookAgain);
    };
  }, [fixing, songId]);
  const save = useCallback(
    // `previous` is what the change replaced, kept as an undo step; an Undo passes none,
    // and its own step is dropped only once it is saved, so a failed Undo can be tried again
    async (next: ChordSegment[], done: string, previous: ChordSegment[] | null) => {
      if (savingRef.current) return;
      savingRef.current = true;
      setSaving(true);
      setFixError(null);
      try {
        const res = await apiFetch(`/api/project/${encodeURIComponent(songId)}/chords`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chords: next, rev: chordsRevRef.current }),
        });
        if (!res.ok) throw new Error(await readApiError(res, 'The change could not be saved'));
        const data = await res.json().catch(() => null);
        if (typeof data?.chords_rev === 'number') chordsRevRef.current = data.chords_rev;
        else chordsRevRef.current += 1;
        setStored(Array.isArray(data?.chords) ? (data.chords as ChordSegment[]) : next);
        setUndo((steps) =>
          previous ? [...steps.slice(-(UNDO_STEPS - 1)), previous] : steps.slice(0, -1)
        );
        setSaid(done);
        setPressed(null);
        setReload((n) => n + 1);
      } catch (err: unknown) {
        setFixError(err instanceof Error ? err.message : 'The change could not be saved');
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [songId]
  );

  /** A chord typed on the sheet, as the song stores it: moved back to its own key. */
  const toStored = (typed: string): string => {
    const moved = sheet?.semitones ?? 0;
    return moved ? writeChord(typed, -moved, sheet?.key?.own ?? null) : typed;
  };

  const words = sheet ? wordsInOrder(sheet) : [];
  const pressedChord = pressed && 'chord' in pressed ? pressed : null;
  const pressedWordAt = pressedChord?.word ? words.indexOf(pressedChord.word) : -1;
  const storedName =
    pressedChord && stored ? (stored[pressedChord.chord.indexes[0]]?.chord ?? null) : null;
  let target: ChordTarget | null = null;
  if (pressedChord) {
    const canMove = pressedWordAt >= 0 && !pressedChord.chord.carried;
    // Only where the chord can go: a short chord is over before the next word begins, and
    // none starts before the chord before it. A press that changed nothing said nothing.
    const canStartOn = (word: SheetWord | undefined) =>
      canMove &&
      stored !== null &&
      word !== undefined &&
      canMoveChord(stored, pressedChord.chord.indexes[0], word.start);
    target = {
      kind: 'chord',
      name: pressedChord.chord.name,
      sameName: stored && storedName ? countNamed(stored, storedName) : 1,
      canMoveEarlier: canStartOn(words[pressedWordAt - 1]),
      canMoveLater: canStartOn(words[pressedWordAt + 1]),
    };
  } else if (pressed && !('chord' in pressed)) {
    target = { kind: 'word', word: pressed.word.text };
  }

  // After a save the stored chords are the new ones at once, but the sheet on screen is the
  // old one until it is fetched again, and its chords point at the old places in the list:
  // a press in between would change the chord next to the one pressed. It is not taken.
  const sheetIsCurrent = drawn === reload;
  const waitingForSheet = fixing && (saving || !sheetIsCurrent);

  const change = (next: ChordSegment[], done: string) => {
    if (!stored) return;
    if (JSON.stringify(next) === JSON.stringify(stored)) {
      setPressed(null);
      return;
    }
    void save(next, done, stored);
  };

  // --- What the page shows -----------------------------------------------------------------
  const back = (
    <a
      href={songUrl(songId)}
      data-testid="sheet-back"
      className={cn(
        'ks-display inline-flex min-h-[44px] items-center gap-2 text-[20px] text-theme-text transition-colors hover:text-theme-accent',
        focusRing
      )}
    >
      <ArrowLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
      Back to the song
    </a>
  );

  const gate = (
    <AuthModal
      isOpen={auth.showAuthModal}
      onSuccess={auth.handleAuthSuccess}
      requirePassword={auth.authRequired}
    />
  );

  if (!sheet) {
    const signedOut = error?.status === 401 || auth.isAuthLocked;
    return (
      <div className="min-h-screen bg-theme-bg px-4 py-3 font-theme-body text-theme-text sm:px-8">
        {back}
        <p
          role={error && !signedOut ? 'alert' : 'status'}
          data-testid="sheet-status"
          className="mt-6 text-base"
        >
          {signedOut
            ? 'Sign in to read this sheet.'
            : error
              ? error.status === 404
                ? 'This song is not in the library.'
                : error.message
              : 'Opening the sheet…'}
        </p>
        {error && !signedOut && error.status !== 404 && (
          <Button className="mt-4" variant="secondary" onClick={() => setReload((n) => n + 1)}>
            Try again
          </Button>
        )}
        {gate}
      </div>
    );
  }

  const moved = sheet.semitones;
  // From the key last asked for, not the one last drawn: two quick presses move it twice
  const moveKey = (by: number) =>
    setOptions((o) => ({
      ...o,
      semitones: Math.max(
        -SEMITONES_MAX,
        Math.min(SEMITONES_MAX, (o.semitones ?? sheet.semitones) + by)
      ),
    }));
  const suggestion =
    !fixing && sheet.capo_suggestion?.capo !== sheet.capo ? sheet.capo_suggestion : null;

  return (
    <div style={{ ...PAPER, minHeight: '100vh' }} className="font-theme-body">
      <style>{SHEET_CSS}</style>
      <header
        data-testid="sheet-controls"
        className="border-b-2 border-theme-border bg-theme-bg px-4 py-2 text-theme-text print:hidden sm:px-8"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
          {back}
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={sheetTextPath(songId, asked)}
              download
              data-testid="sheet-download"
              className={cn(
                'inline-flex min-h-[44px] items-center gap-1.5 px-2 text-sm font-semibold text-theme-text-muted transition-colors hover:text-theme-text',
                focusRing
              )}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Download as text
            </a>
            <Button
              variant="primary"
              className="min-h-[44px]"
              leftIcon={<Printer className="h-4 w-4" aria-hidden="true" />}
              onClick={() => window.print()}
            >
              Print
            </Button>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-theme-border-subtle pt-2">
          <div className="flex items-center gap-2">
            <span id="sheet-chords-label" className={labelCls}>
              Chords
            </span>
            <SegmentedControl
              value={fixing ? 'full' : options.mode}
              onChange={(value) => {
                setFixing(false);
                setOptions((o) => ({ ...o, mode: value }));
              }}
              options={MODES}
              semantics="radio"
              ariaLabel="Chords"
              size="sm"
              optionClassName="min-w-[44px] mouse:min-w-0"
              testId="sheet-mode"
            />
          </div>

          <div className="flex items-center gap-2" role="group" aria-labelledby="sheet-key-label">
            <span id="sheet-key-label" className={labelCls}>
              Sheet key
            </span>
            <button
              type="button"
              className={stepper}
              aria-label="Sheet key one semitone down"
              disabled={moved <= -SEMITONES_MAX}
              onClick={() => moveKey(-1)}
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <span
              data-testid="sheet-key"
              aria-live="polite"
              className="min-w-[7.5rem] text-center text-sm"
            >
              <strong className="font-semibold">
                {sheet.key ? keyInWords(sheet.key.name) : movedInWords(moved)}
              </strong>
              {sheet.key && moved !== 0 && (
                <span className="block text-xs text-theme-text-muted">{movedInWords(moved)}</span>
              )}
            </span>
            <button
              type="button"
              className={stepper}
              aria-label="Sheet key one semitone up"
              disabled={moved >= SEMITONES_MAX}
              onClick={() => moveKey(1)}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {sheet.mode !== 'none' && sheet.has_chords && !fixing && (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="sheet-capo" className={labelCls}>
                Capo
              </label>
              <select
                id="sheet-capo"
                data-testid="sheet-capo"
                value={sheet.capo}
                onChange={(e) => setOptions((o) => ({ ...o, capo: Number(e.target.value) }))}
                className={cn(
                  'min-h-[44px] border border-theme-border bg-theme-bg px-2 text-base text-theme-text mouse:min-h-[32px] mouse:text-sm',
                  fieldFocus
                )}
              >
                {Array.from({ length: CAPO_MAX + 1 }, (_, fret) => (
                  <option key={fret} value={fret}>
                    {fretName(fret)}
                  </option>
                ))}
              </select>
              {suggestion && (
                <button
                  type="button"
                  data-testid="sheet-capo-suggestion"
                  onClick={() => setOptions((o) => ({ ...o, capo: suggestion.capo }))}
                  className={cn(
                    'min-h-[44px] text-left text-sm text-theme-text-muted underline underline-offset-2 transition-colors hover:text-theme-text mouse:min-h-[32px]',
                    focusRing
                  )}
                >
                  Capo {suggestion.capo} gives {suggestion.chords.slice(0, 5).join(', ')}
                </button>
              )}
            </div>
          )}

          {sheet.sections.length > 0 || fixing ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={fixing ? 'primary' : 'secondary'}
                size="sm"
                className="min-h-[44px] mouse:min-h-[32px]"
                aria-pressed={fixing}
                leftIcon={<Pencil className="h-4 w-4" aria-hidden="true" />}
                onClick={() => {
                  if (!fixing && stored) {
                    // Switched on again: read the stored chords anew (see `heldRef`)
                    heldRef.current = stored;
                    setStored(null);
                  }
                  setFixing((on) => !on);
                  setSaid('');
                  setFixError(null);
                }}
                data-testid="sheet-fix"
              >
                Fix the chords
              </Button>
              {fixing && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-[44px] mouse:min-h-[32px]"
                  disabled={undo.length === 0 || saving}
                  leftIcon={<Undo2 className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => {
                    const previous = undo[undo.length - 1];
                    if (!previous) return;
                    void save(previous, 'The last change is undone.', null);
                  }}
                >
                  Undo
                </Button>
              )}
            </div>
          ) : null}
        </div>

        {fixing && (
          <p className="mt-2 text-sm text-theme-text-muted">
            Press a chord to rename, move or remove it. Press a word to add a chord there. Every
            change is saved at once, for the stage and the video too.
          </p>
        )}
        <p role="status" data-testid="sheet-said" className="mt-1 text-sm text-theme-text">
          {said}
        </p>
        {fixError && (
          <p role="alert" className="mt-1 text-sm text-theme-danger">
            {fixError}
          </p>
        )}
        {error && error.status !== 401 && (
          // The sheet on screen is the one from before: a change is saved but not drawn, or
          // an option was chosen and its sheet did not come. Without a way to ask again the
          // page took no press on a chord and said only why
          <div
            role="alert"
            data-testid="sheet-not-drawn"
            className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-theme-danger"
          >
            <span>
              {sheetIsCurrent
                ? error.message
                : `The change is saved, but the sheet could not be drawn again. ${error.message}`}
            </span>
            <Button
              variant="secondary"
              size="sm"
              className="min-h-[44px] mouse:min-h-[32px]"
              onClick={() => setReload((n) => n + 1)}
            >
              Draw the sheet again
            </Button>
          </div>
        )}
      </header>

      {/* While a change is saved or the changed sheet is on its way, a press is not taken:
          the paper says so to a screen reader and looks it */}
      <div
        data-testid="sheet-paper-state"
        aria-busy={waitingForSheet}
        style={waitingForSheet ? { opacity: 0.55 } : undefined}
      >
        <SheetPaper
          sheet={sheet}
          fixing={fixing && stored !== null}
          onPressChord={(chord, word) => {
            if (sheetIsCurrent && !saving) setPressed({ chord, word });
          }}
          onPressWord={(word) => {
            if (sheetIsCurrent && !saving) setPressed({ word });
          }}
        />
      </div>

      <SheetChordDialog
        target={target}
        busy={saving}
        onClose={() => setPressed(null)}
        onRename={(name) => {
          if (!stored || !pressedChord) return;
          change(
            renameChords(stored, pressedChord.chord.indexes, toStored(name)),
            `${pressedChord.chord.name} is now ${name}.`
          );
        }}
        onRenameEvery={(name) => {
          if (!stored || !pressedChord || !storedName) return;
          change(
            renameEvery(stored, storedName, toStored(name)),
            `Every ${pressedChord.chord.name} is now ${name}.`
          );
        }}
        onMove={(direction) => {
          if (!stored || !pressedChord || pressedWordAt < 0) return;
          const to = words[pressedWordAt + (direction === 'earlier' ? -1 : 1)];
          if (!to) return;
          change(
            moveChord(stored, pressedChord.chord.indexes[0], to.start),
            `${pressedChord.chord.name} now starts on “${to.text}”.`
          );
        }}
        onRemove={() => {
          if (!stored || !pressedChord) return;
          change(
            removeChords(stored, pressedChord.chord.indexes),
            `${pressedChord.chord.name} is removed.`
          );
        }}
        onAdd={(name) => {
          if (!stored || !pressed || 'chord' in pressed) return;
          change(
            addChord(stored, pressed.word.start, toStored(name)),
            `${name} is added on “${pressed.word.text}”.`
          );
        }}
      />
      {gate}
    </div>
  );
};

export default SheetPage;
