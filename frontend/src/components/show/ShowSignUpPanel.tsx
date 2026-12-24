/**
 * A show's "Sign up by phone": the switch that opens it, the venue's code as a QR with its
 * address, and how sign-ups are handled.
 *
 * A guest scans the code, types their name and picks their song. What happens next is the
 * venue's choice: each sign-up joins the queue by itself, which a new room starts with, or
 * waits for the host to add it (the moment a singer hands over their ticket, where the
 * venue uses tickets). The code stays the same from night to night, so it can be printed
 * on the venue's slips; "New code" replaces it when it has got about.
 *
 * The host also says how many songs one phone may have waiting at once, and calls last
 * call (`ShowLastCall`): from then, or from a few minutes on, phones take no new songs.
 */

import React from 'react';
import { Button, InlineConfirm, SegmentedControl, Switch } from '../ui';
import { QrCode } from '../ui/QrCode';
import { focusRing } from '../ui/variants';
import { cn } from '../../utils/cn';
import { joinUrl, joinUrlShown, slipsUrl } from '../../utils/showJoin';
import {
  CLOSING_SIGNUP_NOTE,
  PHONE_SONGS,
  cleanPhoneSongs,
  type ShowSignupSettings,
} from '../../utils/showNight';
import { ShowLastCall } from './ShowLastCall';

export interface ShowSignUpPanelProps {
  signup: ShowSignupSettings;
  onChange: (
    change: Partial<Pick<ShowSignupSettings, 'open' | 'auto' | 'on_stage' | 'limit' | 'lastCall'>>
  ) => void;
  onNewCode: () => void;
  /** The server has not taken the latest changes: it cannot be reached. */
  behind?: boolean;
  /** Why the last save was not taken, in words. */
  behindSaid?: string;
}

// 1 to 5: each said in full to a screen reader, and to somebody who presses it by voice
const PHONE_SONG_OPTIONS = Array.from(
  { length: PHONE_SONGS.max - PHONE_SONGS.min + 1 },
  (_, index) => PHONE_SONGS.min + index
).map((songs) => ({
  value: String(songs),
  label: String(songs),
  ariaLabel: `${songs} ${songs === 1 ? 'song' : 'songs'} a phone`,
}));

export const ShowSignUpPanel: React.FC<ShowSignUpPanelProps> = ({
  signup,
  onChange,
  onNewCode,
  behind = false,
  behindSaid = '',
}) => {
  const url = signup.code ? joinUrl(signup.code, window.location) : null;
  return (
    <section
      aria-labelledby="show-signup-heading"
      data-testid="show-signup-panel"
      data-guide="show-signup"
    >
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
        description={signup.open ? CLOSING_SIGNUP_NOTE : undefined}
        testId="show-signup-open"
      />
      {signup.open && !url && (
        <p role="status" className="mt-3 text-sm text-theme-text-muted">
          {behind
            ? behindSaid ||
              'The server cannot be reached, so there is no code yet. It is made as soon as it answers.'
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
                : 'Each sign-up waits for you to add it: you see who signed up before they join the line.'
            }
            testId="show-signup-auto"
          />
          <div className="space-y-2">
            <p id="show-phone-songs-label" className="text-sm font-semibold text-theme-text">
              Songs one phone can have waiting
            </p>
            <SegmentedControl
              value={String(signup.limit)}
              onChange={(picked) => onChange({ limit: cleanPhoneSongs(Number(picked)) })}
              options={PHONE_SONG_OPTIONS}
              semantics="radio"
              ariaLabel="Songs one phone can have waiting"
              size="sm"
              // One digit is too narrow to press: each option is as wide as it is tall
              optionClassName="min-w-[44px] mouse:min-w-[32px]"
              testId="show-phone-songs"
            />
            <p className="text-sm text-theme-text-muted">
              A phone signs up for another once one of its songs is sung. Your own Add a singer is
              never held to it.
            </p>
          </div>
          <ShowLastCall
            lastCall={signup.lastCall}
            onChange={(lastCall) => onChange({ lastCall })}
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
              {behindSaid || 'The server cannot be reached. Sign-ups arrive when it is back.'}
            </p>
          )}
        </div>
      )}
    </section>
  );
};
