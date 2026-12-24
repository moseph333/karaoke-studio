/**
 * An unobtrusive way to open the feedback dialog from Help or a failure notice. The dialog
 * itself is loaded when the button is pressed, so the first screen does not carry it.
 */

import React, { Suspense, lazy, useState } from 'react';
import { Button } from '../ui/Button';
import type { FeedbackKind } from '../../utils/clientReports';
import type { PageScreen } from '../../utils/pageScreen';

const FeedbackDialog = lazy(() =>
  import('./FeedbackDialog').then((module) => ({ default: module.FeedbackDialog }))
);

export interface FeedbackButtonProps {
  screen?: PageScreen;
  kind?: FeedbackKind;
  note?: string;
  joinCode?: string;
  onSent?: (words: string) => void;
  variant?: 'ghost' | 'secondary';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const FeedbackButton: React.FC<FeedbackButtonProps> = ({
  screen,
  kind,
  note,
  joinCode,
  onSent,
  variant = 'ghost',
  size,
  className,
}) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size={size} className={className} onClick={() => setOpen(true)}>
        Send feedback
      </Button>
      {open && (
        <Suspense fallback={null}>
          <FeedbackDialog
            open={open}
            onClose={() => setOpen(false)}
            screen={screen}
            kind={kind}
            note={note}
            joinCode={joinCode}
            onSent={onSent}
          />
        </Suspense>
      )}
    </>
  );
};
