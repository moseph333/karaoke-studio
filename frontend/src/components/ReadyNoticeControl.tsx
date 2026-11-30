/**
 * On the screen a song is made on: what happens when it is ready (beside "What to expect",
 * which says the screen can be left), and the switch for a notice from the browser itself. The studio always says so on its own screen; the browser's
 * notice is for a tab in the background, and is only ever asked for by this button.
 */

import React, { useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { Button } from './ui/Button';
import { focusRing } from './ui/variants';
import { cn } from '../utils/cn';
import {
  askForSystemNotices,
  noticePermission,
  setSystemNotices,
  systemNoticesOn,
  type NoticePermission,
} from '../utils/readyNotice';

export const ReadyNoticeControl: React.FC<{ className?: string }> = ({ className }) => {
  const [permission, setPermission] = useState<NoticePermission>(noticePermission);
  const [on, setOn] = useState(systemNoticesOn);
  // Said only to somebody who has just pressed the button and was refused by the browser
  const [refused, setRefused] = useState(false);
  const [asking, setAsking] = useState(false);

  const turnOn = async () => {
    setAsking(true);
    try {
      const answer = await askForSystemNotices();
      setPermission(answer);
      setOn(answer === 'granted');
      setRefused(answer === 'denied');
    } finally {
      setAsking(false);
    }
  };

  const turnOff = () => {
    setSystemNotices(false);
    setOn(false);
  };

  return (
    <div data-testid="ready-notice" className={cn('space-y-2', className)}>
      <p className="max-w-prose text-pretty text-base text-theme-text">
        When the song is ready the studio says so, whichever of its screens you are on by then.
      </p>
      {on ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-theme-text-muted">
          <span className="inline-flex items-center gap-1.5 text-theme-accent">
            <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
            Your browser will show a notice too, also while this tab is in the background.
          </span>{' '}
          <button
            type="button"
            onClick={turnOff}
            className={cn(
              'inline-flex min-h-[44px] items-center font-semibold text-theme-text underline underline-offset-4 mouse:min-h-[32px]',
              focusRing
            )}
          >
            Turn the notice off
          </button>
        </p>
      ) : refused || permission === 'denied' ? (
        refused && (
          <p className="flex items-start gap-1.5 text-sm text-theme-text-muted" role="status">
            <BellOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            Notices are blocked for this site in your browser’s settings. The studio still says so
            here.
          </p>
        )
      ) : (
        permission !== 'unsupported' && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void turnOn()}
            loading={asking}
            leftIcon={<Bell className="h-4 w-4" aria-hidden="true" />}
            className="min-h-[44px]"
          >
            Notify me when it is ready
          </Button>
        )
      )}
    </div>
  );
};
