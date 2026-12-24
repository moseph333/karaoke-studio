/**
 * An unobtrusive way to open the feedback dialog from Help or a failure notice.
 */

import React, { useState } from 'react';
import { Button } from '../ui/Button';
import { FeedbackDialog } from './FeedbackDialog';
import type { FeedbackKind } from '../../utils/clientReports';
import type { PageScreen } from '../../utils/pageScreen';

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
      <FeedbackDialog
        open={open}
        onClose={() => setOpen(false)}
        screen={screen}
        kind={kind}
        note={note}
        joinCode={joinCode}
        onSent={onSent}
      />
    </>
  );
};
