/**
 * Export's chord and lyric sheet: the way to the sheet page (to read on a phone or tablet,
 * print, or save as a PDF) and the same sheet as a plain-text download.
 *
 * The page is opened by the palette's command, which asks about unsaved lyric edits first:
 * the sheet is a page of its own and shows the lyrics as they are saved.
 */

import React, { useState } from 'react';
import { Download, FileText, Loader2 } from 'lucide-react';
import { ProjectState } from '../../types';
import { apiFetch, readApiError } from '../../api';
import { useToast } from '../../hooks/useToast';
import { useCommandPalette } from '../commandPalette/context';
import { Button } from '../ui/Button';
import { cn } from '../../utils/cn';
import { sheetTextPath } from '../../utils/sheet';
import { OPEN_SHEET_COMMAND, openSheet } from '../../utils/sheetLink';
import {
  EXPORT_DOWNLOAD_BTN,
  EXPORT_ERROR,
  EXPORT_HEADING,
  EXPORT_NOTE,
  EXPORT_SECTION,
} from './exportStyles';

export interface ExportSheetSectionProps {
  project: ProjectState;
  /** The key set in Audio mix, which the sheet opens in. */
  semitones: number;
}

/** How far the song is moved, in words: "its own key", "2 semitones up". */
function keyInWords(semitones: number): string {
  if (!semitones) return 'the song’s own key';
  const steps = Math.abs(semitones);
  return `${steps} semitone${steps === 1 ? '' : 's'} ${semitones > 0 ? 'up' : 'down'}`;
}

/** The file name a download's Content-Disposition gives, or null. */
function namedBy(disposition: string | null): string | null {
  if (!disposition) return null;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  }
  return /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? null;
}

export const ExportSheetSection: React.FC<ExportSheetSectionProps> = ({ project, semitones }) => {
  const { toast } = useToast();
  const palette = useCommandPalette();
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chordCount = project.chords?.filter((c) => c.chord !== 'N').length ?? 0;

  const open = () => {
    if (!palette?.runCommand(OPEN_SHEET_COMMAND)) openSheet(project.id);
  };

  const download = async () => {
    try {
      setDownloading(true);
      setError(null);
      const res = await apiFetch(sheetTextPath(project.id, { semitones, capo: 0, mode: 'plain' }));
      if (!res.ok) throw new Error(await readApiError(res, 'The sheet could not be downloaded'));
      const blob = await res.blob();
      const filename =
        namedBy(res.headers.get('Content-Disposition')) ??
        `${project.artist || 'Karaoke'} - ${project.title || 'Track'} (Chords).txt`;
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1500);
      toast.success('Download started!');
    } catch (err: unknown) {
      console.error('Download chord sheet failed:', err);
      setError(err instanceof Error ? err.message : 'The sheet could not be downloaded');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <section aria-labelledby="export-chord-sheet-heading" className={EXPORT_SECTION}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 id="export-chord-sheet-heading" className={EXPORT_HEADING}>
          Chord and lyric sheet
        </h3>
        {chordCount > 0 && (
          <span className={EXPORT_NOTE}>
            {chordCount} chord{chordCount === 1 ? '' : 's'}
          </span>
        )}
      </div>
      <p className="text-sm text-theme-text-muted">
        The lyrics with each chord over its word, for guitar, piano and playing live. The sheet
        opens as a page to read on a phone or tablet, print, or save as a PDF, in the key you have
        set ({keyInWords(semitones)}). Key, capo and lyrics only are chosen on the page.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
        <Button
          variant="secondary"
          className="min-h-[44px] sm:w-auto"
          leftIcon={<FileText className="h-4 w-4" aria-hidden="true" />}
          onClick={open}
          data-testid="open-chord-sheet-btn"
        >
          Open the sheet
        </Button>
        <button
          type="button"
          data-testid="download-chord-sheet-btn"
          onClick={() => void download()}
          disabled={downloading}
          className={cn(EXPORT_DOWNLOAD_BTN, 'sm:w-auto sm:justify-start')}
        >
          <span className="min-w-0 text-left">
            <span className="block text-sm font-semibold text-theme-text">Download as text</span>
            <span className="block truncate text-xs font-normal text-theme-text-muted">
              Plain text, chords over the words
            </span>
          </span>
          {downloading ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
        </button>
      </div>
      {error && (
        <div role="alert" className={EXPORT_ERROR}>
          {error}
        </div>
      )}
    </section>
  );
};
