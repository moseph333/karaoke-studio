/**
 * A show's "Sign up by phone": the switch that opens it, the venue's code as a QR with its
 * address, and how sign-ups are handled.
 *
 * A guest scans the code, types their name and picks their song. What happens next is the
 * venue's choice: each sign-up waits for the host to add it (the moment a singer hands over
 * their ticket, where the venue uses tickets), or joins the queue by itself. The code stays
 * the same from night to night, so it can be printed on the venue's slips; "New code"
 * replaces it when it has got about.
 */

import React from 'react';
import { Button, InlineConfirm, Switch } from '../ui';
import { QrCode } from '../ui/QrCode';
import { focusRing } from '../ui/variants';
import { cn } from '../../utils/cn';
import { joinUrl, joinUrlShown, slipsUrl } from '../../utils/showJoin';
import type { ShowSignupSettings } from '../../utils/showNight';

export interface ShowSignUpPanelProps {
  signup: ShowSignupSettings;
  onChange: (change: Partial<Pick<ShowSignupSettings, 'open' | 'auto' | 'on_stage'>>) => void;
  onNewCode: () => void;
  /** The server has not taken the latest changes: it cannot be reached. */
  behind?: boolean;
}

export const ShowSignUpPanel: React.FC<ShowSignUpPanelProps> = ({
  signup,
  onChange,
  onNewCode,
  behind = false,
}) => {
  const url = signup.code ? joinUrl(signup.code, window.location) : null;
  return (
    <section aria-labelledby="show-signup-heading" data-testid="show-signup-panel">
      <h2 id="show-signup-heading" className="ks-display text-[28px] font-black text-theme-text">
        Sign up by phone
      </h2>
      <p className="text-sm text-theme-text-muted">
        Guests scan a code, type their name and pick their song.
      </p>
      <Switch
        className="mt-3"
        checked={signup.open}
        onChange={(open) => onChange({ open })}
        label="Take sign-ups by phone"
        testId="show-signup-open"
      />
      {signup.open && !url && (
        <p role="status" className="mt-3 text-sm text-theme-text-muted">
          {behind
            ? 'The server cannot be reached, so there is no code yet. It is made as soon as it answers.'
            : 'Making the code…'}
        </p>
      )}
      {signup.open && url && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-start gap-4">
            <QrCode
              value={url}
              label="The sign-up code, to scan with a phone"
              testId="show-signup-qr"
              className="h-36 w-36 shrink-0"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-sm text-theme-text-muted">Or open on a phone:</p>
              <p
                data-testid="show-signup-url"
                className="break-all font-mono text-sm text-theme-text"
              >
                {joinUrlShown(url)}
              </p>
              <a
                href={slipsUrl(signup.code, window.location)}
                target="_blank"
                rel="noreferrer"
                className={cn(
                  'inline-flex min-h-[44px] items-center text-sm font-semibold text-theme-text underline underline-offset-4 mouse:min-h-[32px]',
                  focusRing
                )}
              >
                Print slips with this code
              </a>
            </div>
          </div>
          <Switch
            checked={signup.on_stage}
            onChange={(on_stage) => onChange({ on_stage })}
            label="Show the code on the TV between singers"
            testId="show-signup-on-stage"
          />
          <Switch
            checked={signup.auto}
            onChange={(auto) => onChange({ auto })}
            label="Add sign-ups to the queue by themselves"
            description={
              signup.auto
                ? 'Everybody who signs up joins the queue, by turns.'
                : 'Each sign-up waits for you to add it: when the singer hands over their ticket.'
            }
            testId="show-signup-auto"
          />
          <InlineConfirm
            message="Make a new code? Slips and screens showing this one stop working."
            confirmLabel="Make a new code"
            keepLabel="Keep this code"
            onConfirm={onNewCode}
            renderTrigger={(trigger) => (
              <Button ref={trigger.ref} variant="ghost" size="sm" onClick={trigger.onClick}>
                New code
              </Button>
            )}
          />
          {behind && (
            <p role="status" className="text-sm font-semibold text-theme-warning">
              The server cannot be reached. Sign-ups arrive when it is back.
            </p>
          )}
        </div>
      )}
    </section>
  );
};
