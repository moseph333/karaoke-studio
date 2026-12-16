/**
 * A show's "Run it from your phone": the address of the remote (`/?remote=1`,
 * `utils/showRemote`), as a QR for the host's own phone.
 *
 * The host screen stays where the songs play. From the phone the host starts and ends
 * songs, adds singers and moves the queue while standing at the bar. The code is put away
 * until it is asked for: the screen already shows one for guests, and this one is not
 * theirs (it opens on a sign-in they do not have).
 */

import React, { useState } from 'react';
import { Button } from '../ui';
import { QrCode } from '../ui/QrCode';
import { joinUrlShown } from '../../utils/joinLink';
import { remoteUrl } from '../../utils/remoteLink';
import { FoldBody, FoldHeading } from './ShowFold';

export interface ShowRemotePanelProps {
  room: string;
  /** A remote is open somewhere: the host is running the show from a phone. */
  connected: boolean;
  /** This server asks nobody for a passphrase: the phone opens straight in. */
  openToAll?: boolean;
}

export const ShowRemotePanel: React.FC<ShowRemotePanelProps> = ({
  room,
  connected,
  openToAll = false,
}) => {
  const [shown, setShown] = useState(false);
  const url = remoteUrl(room, window.location);
  return (
    <section aria-labelledby="show-remote-heading" data-testid="show-remote-panel">
      <FoldHeading
        id="show-remote-heading"
        className="ks-display text-[28px] font-black text-theme-text"
        summary={connected ? 'Connected' : undefined}
      >
        Run it from your phone
      </FoldHeading>
      <FoldBody>
        <p className="text-sm text-theme-text-muted">
          Start and end songs, add singers and move the queue from wherever you stand. The songs
          keep playing from this screen.
        </p>
        <p
          role="status"
          data-testid="show-remote-connected"
          className="mt-2 text-sm font-semibold text-theme-text"
        >
          {connected ? 'A phone is running the show with this screen.' : ''}
        </p>
        <Button
          variant="secondary"
          className="mt-1 min-h-[44px]"
          aria-expanded={shown}
          aria-controls="show-remote-code"
          onClick={() => setShown((was) => !was)}
        >
          {shown ? 'Hide the code for your phone' : 'Show the code for your phone'}
        </Button>
        <div id="show-remote-code" hidden={!shown} className={shown ? 'mt-3' : 'hidden'}>
          {shown && (
            <div className="flex flex-wrap items-start gap-4">
              <QrCode
                value={url}
                label="The address of the remote, to scan with your own phone"
                testId="show-remote-qr"
                className="h-36 w-36 shrink-0"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-sm text-theme-text-muted">Or open on your phone:</p>
                <p
                  data-testid="show-remote-url"
                  className="break-all font-mono text-sm text-theme-text"
                >
                  {joinUrlShown(url)}
                </p>
                <p data-testid="show-remote-who" className="text-sm text-theme-text-muted">
                  {openToAll
                    ? 'This studio has no passphrase, so the phone opens straight in: anybody with this address can steer the show. It is for whoever runs the show, not for guests.'
                    : 'It asks for the passphrase this screen was opened with. It is for whoever runs the show, not for guests.'}
                </p>
              </div>
            </div>
          )}
        </div>
      </FoldBody>
    </section>
  );
};
