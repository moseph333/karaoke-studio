/**
 * The host screen's way back to the studio, "Back to the songs".
 *
 * It is the first thing on the screen, and leaving stops the room's song: the song plays
 * from this page. So while somebody is singing it asks first, in place (`ui/InlineConfirm`);
 * between songs it is the plain link it always was.
 */

import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { InlineConfirm } from '../ui';

export interface ShowLeaveProps {
  /** Who is on stage, as the screen bills them; null between songs. */
  singing: string | null;
  /** Leaves for the studio, once the host has said yes. */
  onLeave: () => void;
}

const look =
  'inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-theme-text-muted hover:text-theme-text focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-focus';

export const ShowLeave: React.FC<ShowLeaveProps> = ({ singing, onLeave }) => {
  if (singing === null) {
    return (
      <a href={window.location.pathname} className={look}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to the songs
      </a>
    );
  }
  return (
    <InlineConfirm
      message={`${singing} is singing. Leave the show? The song stops.`}
      confirmLabel="Leave the show"
      keepLabel="Stay"
      onConfirm={onLeave}
      renderTrigger={({ ref, onClick }) => (
        <button ref={ref} type="button" onClick={onClick} className={look}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to the songs
        </button>
      )}
    />
  );
};
