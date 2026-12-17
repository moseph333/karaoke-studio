/**
 * The form that gives a waiting singer another name, in their row: two people who came in
 * as "Chris" are told apart by the host as "Chris" and "Chris B". It asks for one name and
 * keeps the keys it uses to itself: Space, Enter and Escape in the field are the field's, not
 * the host screen's shortcuts (Space there pauses the room's song).
 */

import React, { useEffect, useRef, useState } from 'react';
import { SINGER_MAX, cleanSinger, type ShowEntry } from '../../utils/showQueue';
import { Button, Field, Input } from '../ui';

export interface ShowRenameSingerProps {
  entry: ShowEntry;
  onSave: (singer: string) => void;
  onCancel: () => void;
}

export const ShowRenameSinger: React.FC<ShowRenameSingerProps> = ({ entry, onSave, onCancel }) => {
  const [name, setName] = useState(entry.singer);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const id = `rename-${entry.id}`;

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const clean = cleanSinger(name);
    if (!clean) {
      setError('Type a name.');
      return;
    }
    if (clean === entry.singer) onCancel();
    else onSave(clean);
  };

  return (
    <form
      data-testid="show-rename"
      onSubmit={save}
      onKeyDown={(e) => {
        // The field's keys stay here: Space would pause the song, Escape close a panel
        if (e.key === 'Escape') onCancel();
        if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') e.stopPropagation();
      }}
      className="flex w-full flex-wrap items-end gap-2"
    >
      <Field
        label={`New name for ${entry.singer}`}
        htmlFor={id}
        error={error}
        className="w-full sm:w-auto sm:min-w-[14rem] sm:flex-1"
      >
        <Input
          ref={input}
          id={id}
          value={name}
          maxLength={SINGER_MAX}
          autoComplete="off"
          className="select-text"
          onChange={(e) => {
            setName(e.target.value);
            setError('');
          }}
        />
      </Field>
      <Button type="submit" variant="secondary" className="min-h-[44px]">
        Save name
      </Button>
      <Button type="button" variant="ghost" className="min-h-[44px]" onClick={onCancel}>
        Keep the old name
      </Button>
    </form>
  );
};
