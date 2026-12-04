/**
 * A show's shout-out: the host types a line ("Happy birthday Sam!") and it heads the stage
 * window's cards between songs, with confetti when asked for. One at a time: while one is
 * up the section shows it and the way to take it down. It never covers a song.
 */

import React, { useId, useState } from 'react';
import { SHOUT_MAX, cleanShout, type ShowShout } from '../../utils/showShout';
import { Button, Checkbox, Field, Input } from '../ui';

export interface ShowShoutOutProps {
  /** The shout-out that is up, or null. */
  shout: ShowShout | null;
  onPut: (shout: ShowShout) => void;
  onTakeDown: () => void;
}

export const ShowShoutOut: React.FC<ShowShoutOutProps> = ({ shout, onPut, onTakeDown }) => {
  const [text, setText] = useState('');
  const [confetti, setConfetti] = useState(false);
  const textId = useId();
  const typed = cleanShout(text);

  const put = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typed) return;
    onPut({ text: typed, confetti });
    setText('');
    setConfetti(false);
  };

  return (
    <section aria-labelledby="show-shout-heading">
      <h2 id="show-shout-heading" className="ks-display text-[28px] font-black text-theme-text">
        Shout-out
      </h2>
      <p className="text-sm text-theme-text-muted">
        A line for the room, on the stage window between songs.
      </p>
      {shout ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-theme-border-subtle py-1">
          <p
            role="status"
            data-testid="show-shout-up"
            className="min-w-0 flex-1 break-words text-sm"
          >
            <span className="font-semibold text-theme-text">{shout.text}</span>{' '}
            <span className="text-theme-text-muted">
              {shout.confetti ? 'Up now, with confetti' : 'Up now'}
            </span>
          </p>
          <Button variant="secondary" className="min-h-[44px] shrink-0" onClick={onTakeDown}>
            Take the shout-out down
          </Button>
        </div>
      ) : (
        <form onSubmit={put} className="mt-2 flex flex-col gap-1">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field label="What it says" htmlFor={textId}>
                <Input
                  id={textId}
                  value={text}
                  maxLength={SHOUT_MAX}
                  autoComplete="off"
                  placeholder="Happy birthday Sam!"
                  onChange={(e) => setText(e.target.value)}
                />
              </Field>
            </div>
            <Button type="submit" variant="secondary" className="min-h-[44px]" disabled={!typed}>
              Put it up
            </Button>
          </div>
          <Checkbox
            checked={confetti}
            onChange={setConfetti}
            label="With confetti"
            testId="show-shout-confetti"
          />
        </form>
      )}
    </section>
  );
};
