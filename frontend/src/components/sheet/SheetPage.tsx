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
 * plain or full chords or lyrics only, the key the sheet is written in, and a capo. The
 * controls are not printed.
 */

import React, { useEffect, useState } from 'react';
import { ArrowLeft, Download, Minus, Plus, Printer } from 'lucide-react';
import { useStudioAuth } from '../../hooks/useStudioAuth';
import { useUpdatePrompt } from '../../hooks/useUpdatePrompt';
import { cn } from '../../utils/cn';
import {
  CAPO_MAX,
  DEFAULT_SHEET_OPTIONS,
  SEMITONES_MAX,
  SheetError,
  fetchSheet,
  fretName,
  sheetTextPath,
  type Sheet,
  type SheetMode,
  type SheetOptions,
} from '../../utils/sheet';
import { songUrl } from '../../utils/sheetLink';
import { keyInWords } from '../../utils/songKey';
import { AuthModal } from '../AuthModal';
import { Button } from '../ui/Button';
import { SegmentedControl } from '../ui/SegmentedControl';
import { fieldFocus, focusRing } from '../ui/variants';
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
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [error, setError] = useState<SheetError | null>(null);
  const [reload, setReload] = useState(0);

  const asked: SheetOptions = options;
  const { semitones, capo, mode } = asked;

  useEffect(() => {
    const aborter = new AbortController();
    fetchSheet(songId, { semitones, capo, mode }, aborter.signal)
      .then((found) => {
        setSheet(found);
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
  const suggestion = sheet.capo_suggestion?.capo !== sheet.capo ? sheet.capo_suggestion : null;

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
              value={options.mode}
              onChange={(value) => {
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

          {sheet.mode !== 'none' && sheet.has_chords && (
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
        </div>

        {error && error.status !== 401 && (
          <p role="alert" className="mt-1 text-sm text-theme-danger">
            {error.message}
          </p>
        )}
      </header>

      <SheetPaper sheet={sheet} />
      {gate}
    </div>
  );
};

export default SheetPage;
