/**
 * What a guest reads when their code opens nothing: sign-up is not open yet, or the code was
 * typed with a wrong letter. The page cannot tell which, so it says both ways on: it opens
 * by itself when the host opens sign-up (it keeps asking), and the code can be typed again
 * here, without going back to the address bar. It used to say only to scan the code again,
 * which blamed the host and left a mistyped code with nothing to press.
 */

import React, { useId, useState } from 'react';
import { Button, Input } from '../ui';
import { JOIN_PARAM, cleanJoinCode } from '../../utils/joinLink';

export interface JoinNotOpenProps {
  /** The code the page was opened with. */
  code: string;
}

export const JoinNotOpen: React.FC<JoinNotOpenProps> = ({ code }) => {
  const fieldId = useId();
  const [typed, setTyped] = useState(code);
  const [wrong, setWrong] = useState(false);

  const use = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = cleanJoinCode(typed);
    if (!cleaned) {
      setWrong(true);
      return;
    }
    window.location.assign(
      `${window.location.pathname}?${JOIN_PARAM}=${encodeURIComponent(cleaned)}`
    );
  };

  return (
    <div className="space-y-4" data-testid="join-not-open">
      <p role="alert" data-testid="join-ended" className="text-lg text-theme-text">
        Sign-up is not open with this code right now. When the host opens it, this page opens by
        itself: there is no need to scan again.
      </p>
      <form className="space-y-2" onSubmit={use}>
        <label htmlFor={fieldId} className="block text-base font-semibold text-theme-text">
          The code on the screen
        </label>
        <p className="text-base text-theme-text-muted">
          Typed it in? Check it against the screen, letter by letter.
        </p>
        <div className="flex flex-wrap items-start gap-2">
          <Input
            id={fieldId}
            value={typed}
            maxLength={24}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="min-h-[44px] w-48 font-mono text-base uppercase"
            aria-invalid={wrong || undefined}
            aria-describedby={wrong ? `${fieldId}-wrong` : undefined}
            onChange={(event) => {
              setTyped(event.target.value);
              setWrong(false);
            }}
          />
          <Button type="submit" variant="secondary" className="min-h-[44px]">
            Use this code
          </Button>
        </div>
        {wrong && (
          <p id={`${fieldId}-wrong`} role="alert" className="text-base text-theme-danger">
            A code is letters and digits, eight of them.
          </p>
        )}
      </form>
    </div>
  );
};
