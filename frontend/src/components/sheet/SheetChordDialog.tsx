/**
 * Fixing one chord on the sheet, or adding one at a word.
 *
 * A pressed chord can be renamed, renamed everywhere it stands ("change every Fmaj7 to F"),
 * moved one word earlier or later, or removed (the chord before it then sounds on). A
 * pressed word takes a new chord. The name typed is a chord of the key the sheet is written
 * in; the page stores it in the song's own key.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Dialog, DialogFooter, DialogHeader } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { fieldFocus } from '../ui/variants';
import { isImeKeyEvent } from '../../utils/imeComposition';

export type ChordTarget =
  | {
      kind: 'chord';
      /** The chord as the sheet shows it. */
      name: string;
      /** How many chords of the song carry the same stored name. */
      sameName: number;
      canMoveEarlier: boolean;
      canMoveLater: boolean;
    }
  | { kind: 'word'; word: string };

export interface SheetChordDialogProps {
  target: ChordTarget | null;
  busy?: boolean;
  onClose: () => void;
  onRename: (name: string) => void;
  onRenameEvery: (name: string) => void;
  onMove: (direction: 'earlier' | 'later') => void;
  onRemove: () => void;
  onAdd: (name: string) => void;
}

const inputCls = `w-full min-h-[44px] border border-theme-border bg-transparent px-3 py-2 text-base text-theme-text placeholder:text-theme-text-muted ${fieldFocus} mouse:text-sm`;

export const SheetChordDialog: React.FC<SheetChordDialogProps> = ({
  target,
  busy = false,
  onClose,
  onRename,
  onRenameEvery,
  onMove,
  onRemove,
  onAdd,
}) => {
  const [name, setName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const shown = target?.kind === 'chord' ? target.name : '';
  useEffect(() => {
    setName(shown);
  }, [target, shown]);

  if (!target) return null;
  const typed = name.trim();
  const isChord = target.kind === 'chord';
  const changed = isChord && typed !== '' && typed !== target.name;
  const submit = () => {
    if (!typed || busy) return;
    if (isChord) {
      if (changed) onRename(typed);
      else onClose();
    } else {
      onAdd(typed);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      titleId="sheet-chord-title"
      descriptionId="sheet-chord-desc"
      size="sm"
      showDragHandle
      initialFocusRef={inputRef}
      testId="sheet-chord-dialog"
    >
      <DialogHeader
        title={isChord ? `Chord ${target.name}` : 'Add a chord'}
        titleId="sheet-chord-title"
        description={
          isChord
            ? 'Type the right chord, move it, or take it out.'
            : `The chord starts on “${target.word}”.`
        }
        descriptionId="sheet-chord-desc"
        onClose={onClose}
        closeLabel="Close without changing the chord"
      />

      <label htmlFor="sheet-chord-name" className="block text-sm font-semibold text-theme-text">
        {isChord ? 'The chord' : 'The new chord'}
      </label>
      <input
        id="sheet-chord-name"
        ref={inputRef}
        type="text"
        value={name}
        maxLength={32}
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        placeholder="For example Am or F#7"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (isImeKeyEvent(e)) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            submit();
          }
        }}
        className={`${inputCls} mt-1.5`}
      />

      {isChord && (
        <div className="mt-4 flex flex-col gap-2">
          {target.sameName > 1 && (
            <Button
              variant="secondary"
              disabled={!changed || busy}
              onClick={() => onRenameEvery(typed)}
              data-testid="sheet-rename-every"
            >
              {changed
                ? `Change all ${target.sameName} ${target.name} chords to ${typed}`
                : `Change all ${target.sameName} ${target.name} chords`}
            </Button>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              disabled={!target.canMoveEarlier || busy}
              onClick={() => onMove('earlier')}
            >
              One word earlier
            </Button>
            <Button
              variant="secondary"
              className="flex-1"
              disabled={!target.canMoveLater || busy}
              onClick={() => onMove('later')}
            >
              One word later
            </Button>
          </div>
          <Button variant="secondary" disabled={busy} onClick={onRemove}>
            Remove this chord
          </Button>
        </div>
      )}

      <DialogFooter>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="primary"
          disabled={busy || !typed || (isChord && !changed)}
          onClick={submit}
          data-testid="sheet-chord-save"
        >
          {isChord ? 'Rename' : 'Add the chord'}
        </Button>
      </DialogFooter>
    </Dialog>
  );
};
