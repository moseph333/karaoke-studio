/**
 * A song's sheet on paper: the title, the key line, and the stanzas with each chord over the
 * word it starts on.
 *
 * A word and its chords are one unit that wraps as a whole, so a line breaks cleanly at any
 * width and in any typeface, and a chord never slides off its syllable; a chord wider than
 * its word pushes the next word along instead of running into the next chord. The page is
 * black on white whatever the app's colours, on a screen and on paper alike.
 *
 * While chords are being fixed, every chord and every word is a button: a chord opens what
 * can be done to it, a word takes a new chord.
 */

import React from 'react';
import { cn } from '../../utils/cn';
import { focusRing } from '../ui/variants';
import {
  PASSAGE_NAMES,
  type Sheet,
  type SheetChord,
  type SheetLine,
  type SheetSection,
  type SheetWord,
} from '../../utils/sheet';

// Paper is white: these are the sheet's own colours, not the app's
export const PAPER = { background: '#ffffff', color: '#000000' } as const;
const FAINT = '#444444';
const RULE = '1px solid #000000';

export interface SheetPaperProps {
  sheet: Sheet;
  /** Chords are being fixed: chords and words are buttons. */
  fixing?: boolean;
  onPressChord?: (chord: SheetChord, word: SheetWord | null) => void;
  onPressWord?: (word: SheetWord) => void;
}

const fixButton = cn(
  'min-h-[44px] min-w-[44px] border px-1.5 mouse:min-h-[32px] mouse:min-w-[32px]',
  focusRing
);

const ChordNames: React.FC<{
  chords: SheetChord[];
  word: SheetWord | null;
  fixing: boolean;
  onPressChord?: SheetPaperProps['onPressChord'];
}> = ({ chords, word, fixing, onPressChord }) => (
  <>
    {chords.map((chord, i) => (
      <React.Fragment key={`${chord.name}-${chord.indexes.join('-')}`}>
        {i > 0 && ' '}
        {fixing ? (
          <button
            type="button"
            data-testid="sheet-chord"
            aria-label={`${chord.name}: change this chord`}
            onClick={() => onPressChord?.(chord, word)}
            className={fixButton}
            style={{ borderColor: '#000000', fontWeight: 700 }}
          >
            {chord.name}
          </button>
        ) : (
          <span data-testid="sheet-chord">{chord.name}</span>
        )}
      </React.Fragment>
    ))}
  </>
);

const Line: React.FC<{
  line: SheetLine;
  withChords: boolean;
  fixing: boolean;
  onPressChord?: SheetPaperProps['onPressChord'];
  onPressWord?: SheetPaperProps['onPressWord'];
}> = ({ line, withChords, fixing, onPressChord, onPressWord }) => {
  const hasChords = withChords && line.words.some((word) => word.chords.length > 0);
  return (
    <div data-testid="sheet-line" style={{ breakInside: 'avoid' }}>
      {line.part && (
        <p
          data-testid="sheet-part"
          style={{ margin: '0.5em 0 0', fontSize: '0.8em', fontWeight: 700, color: FAINT }}
          className="uppercase tracking-wide"
        >
          {line.part}
        </p>
      )}
      <p style={{ margin: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        {line.words.length === 0 && line.text}
        {line.words.map((word, i) => (
          <span
            key={i}
            data-testid="sheet-word"
            style={{
              display: 'inline-flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              marginRight: word.space ? '0.3em' : 0,
            }}
          >
            {hasChords && (
              <span
                style={{
                  minHeight: '1.3em',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  // A chord is kept clear of the next word's chord
                  paddingRight: word.chords.length ? '0.45em' : 0,
                }}
              >
                <ChordNames
                  chords={word.chords}
                  word={word}
                  fixing={fixing}
                  onPressChord={onPressChord}
                />
              </span>
            )}
            {fixing ? (
              <button
                type="button"
                aria-label={`${word.text}: add a chord here`}
                onClick={() => onPressWord?.(word)}
                className={fixButton}
                style={{ borderColor: '#bbbbbb', borderStyle: 'dashed', textAlign: 'left' }}
              >
                {word.text}
              </button>
            ) : (
              <span>{word.text}</span>
            )}
          </span>
        ))}
      </p>
      {line.romaji && (
        <p data-testid="sheet-romaji" style={{ margin: 0, fontSize: '0.8em', color: FAINT }}>
          {line.romaji}
        </p>
      )}
    </div>
  );
};

const Section: React.FC<{
  section: SheetSection;
  sheet: Sheet;
  fixing: boolean;
  onPressChord?: SheetPaperProps['onPressChord'];
  onPressWord?: SheetPaperProps['onPressWord'];
}> = ({ section, sheet, fixing, onPressChord, onPressWord }) => {
  if (section.kind === 'lines') {
    return (
      <div data-testid="sheet-stanza" style={{ marginTop: '1.1em' }}>
        {section.lines.map((line, i) => (
          <Line
            key={`${line.start}-${i}`}
            line={line}
            withChords={sheet.mode !== 'none'}
            fixing={fixing}
            onPressChord={onPressChord}
            onPressWord={onPressWord}
          />
        ))}
      </div>
    );
  }
  const name = section.kind === 'chords' ? null : PASSAGE_NAMES[section.kind];
  return (
    <p
      data-testid={`sheet-${section.kind}`}
      style={{
        margin: '1.1em 0 0',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        gap: '0 1.1em',
        breakInside: 'avoid',
      }}
    >
      {name && (
        <span style={{ fontSize: '0.8em', fontWeight: 700, color: FAINT }} className="uppercase">
          {name}
        </span>
      )}
      {section.chords.length > 0 ? (
        <span style={{ fontWeight: 700, display: 'flex', flexWrap: 'wrap', gap: '0 1.1em' }}>
          {section.chords.map((chord, i) => (
            <span key={i}>
              <ChordNames
                chords={[chord]}
                word={null}
                fixing={fixing}
                onPressChord={onPressChord}
              />
            </span>
          ))}
        </span>
      ) : (
        section.seconds != null && <span style={{ color: FAINT }}>{section.seconds} seconds</span>
      )}
    </p>
  );
};

export const SheetPaper: React.FC<SheetPaperProps> = ({
  sheet,
  fixing = false,
  onPressChord,
  onPressWord,
}) => (
  <article
    data-testid="sheet-paper"
    data-mode={sheet.mode}
    className="ks-sheet font-theme-body"
    style={{ ...PAPER, maxWidth: '190mm', margin: '0 auto', padding: '6mm 5mm 12mm' }}
  >
    <header style={{ borderBottom: RULE, paddingBottom: '0.5em' }}>
      <h1 style={{ margin: 0, fontSize: '1.7em', fontWeight: 800, lineHeight: 1.15 }}>
        {sheet.title}
      </h1>
      {sheet.artist && <p style={{ margin: '0.15em 0 0', fontSize: '1.05em' }}>{sheet.artist}</p>}
      {sheet.about && (
        <p data-testid="sheet-key-line" style={{ margin: '0.4em 0 0', fontSize: '0.9em' }}>
          {sheet.about}
        </p>
      )}
      {sheet.mode !== 'none' && sheet.has_chords && (
        <p style={{ margin: '0.15em 0 0', fontSize: '0.8em', color: FAINT }}>
          The chords were read from the recording and may be wrong.
        </p>
      )}
    </header>

    {sheet.sections.map((section, i) => (
      <Section
        key={i}
        section={section}
        sheet={sheet}
        fixing={fixing}
        onPressChord={onPressChord}
        onPressWord={onPressWord}
      />
    ))}
    {sheet.sections.length === 0 && (
      <p style={{ marginTop: '1.1em' }}>This song has no lyrics or chords yet.</p>
    )}
  </article>
);
