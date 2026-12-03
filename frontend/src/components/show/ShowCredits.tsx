/**
 * A show's credits, from the host's side: one button at the end of the night rolls
 * everybody who sang, with their songs, on the stage window (`stage-window/StageCredits`).
 * They take the place of the cards between songs, never of a song: the button waits while
 * somebody is on stage, and starting a song takes the credits down.
 */

import React, { useState } from 'react';
import { Button } from '../ui';

export interface ShowCreditsProps {
  /** The credits are on the stage window. */
  up: boolean;
  /** Somebody has sung tonight: there is something to roll. */
  sung: boolean;
  /** Somebody is on stage. */
  onStage: boolean;
  /** Gathers the night's songs and rolls them. */
  onRoll: () => Promise<void> | void;
  onTakeDown: () => void;
}

export const ShowCredits: React.FC<ShowCreditsProps> = ({
  up,
  sung,
  onStage,
  onRoll,
  onTakeDown,
}) => {
  const [gathering, setGathering] = useState(false);
  const roll = async () => {
    setGathering(true);
    try {
      await onRoll();
    } finally {
      setGathering(false);
    }
  };
  const why = !sung
    ? 'Nobody has sung yet tonight.'
    : onStage
      ? 'They roll once the song on stage is over.'
      : null;

  return (
    <section aria-labelledby="show-credits-heading">
      <h2 id="show-credits-heading" className="ks-display text-[28px] font-black text-theme-text">
        Credits
      </h2>
      <p className="text-sm text-theme-text-muted">
        For the end of the night: everybody who sang and their songs, rolled on the stage window.
      </p>
      {up && (
        <p role="status" data-testid="show-credits-up" className="mt-2 text-sm text-theme-text">
          The credits are on the stage window.
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          className="min-h-[44px]"
          disabled={why !== null}
          loading={gathering}
          loadingLabel="Rolling"
          onClick={() => void roll()}
        >
          {up ? 'Roll the credits again' : 'Roll the credits'}
        </Button>
        {up && (
          <Button variant="ghost" className="min-h-[44px]" onClick={onTakeDown}>
            Take the credits down
          </Button>
        )}
      </div>
      {why && <p className="mt-1 text-sm text-theme-text-muted">{why}</p>}
    </section>
  );
};
