/**
 * In a guest's sign-up when the name they typed is already singing tonight, from another
 * phone or typed in by the host: asks whether that is them. "That’s me" signs the same
 * song up again as the same singer; "Change my name" takes them back to the name field to
 * add something to it. The words are also said through the page's live region (`join-said`),
 * so this block carries no role of its own.
 */

import React from 'react';
import { Button } from '../ui';
import { nameTakenQuestion } from '../../utils/showJoin';

export interface JoinNameTakenProps {
  /** The name somebody is already singing under. */
  name: string;
  /** The answer to "That’s me" is on its way: a second press does nothing. */
  busy: boolean;
  onSame: () => void;
  onChangeName: () => void;
}

export const JoinNameTaken: React.FC<JoinNameTakenProps> = ({
  name,
  busy,
  onSame,
  onChangeName,
}) => (
  <div data-testid="join-name-taken" className="space-y-3 border-y border-theme-border py-3">
    <p className="text-base text-theme-text">{nameTakenQuestion(name)}</p>
    <div className="flex flex-wrap gap-2">
      <Button
        variant="primary"
        size="lg"
        className="min-h-[48px]"
        aria-disabled={busy}
        onClick={() => {
          if (!busy) onSame();
        }}
      >
        That’s me
      </Button>
      <Button variant="ghost" size="lg" className="min-h-[48px]" onClick={onChangeName}>
        Change my name
      </Button>
    </div>
  </div>
);
