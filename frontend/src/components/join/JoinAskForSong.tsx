/**
 * Under a guest's video search: asking the venue for the song that was looked for, when no
 * video of it will do. The request joins the list the host files to and the owner reads; it
 * does not put anybody in the line, and the page says so.
 */

import React, { useState } from 'react';
import { Button } from '../ui';
import type { AskedSong } from '../../utils/showJoin';

export interface JoinAskForSongProps {
  /** The words that were searched for. */
  song: string;
  /** Files the request; rejects with the reason, in words for the guest. */
  onAsk: (song: string) => Promise<AskedSong>;
}

export const JoinAskForSong: React.FC<JoinAskForSongProps> = ({ song, onAsk }) => {
  const [asked, setAsked] = useState<AskedSong | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const ask = async () => {
    if (sending) return;
    setSending(true);
    setProblem(null);
    try {
      setAsked(await onAsk(song));
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That did not go through. Try again.');
    } finally {
      setSending(false);
    }
  };

  if (asked) {
    return (
      <p role="status" data-testid="join-asked" className="pt-3 text-base text-theme-text">
        {asked.count > 1
          ? `The venue has been asked for “${asked.song}” ${asked.count} times now.`
          : `The venue has been asked for “${asked.song}”.`}{' '}
        <span className="text-theme-text-muted">
          It will not be here tonight: pick another song for now.
        </span>
      </p>
    );
  }
  return (
    <div className="space-y-2 pt-3" data-testid="join-ask">
      <p className="text-sm text-theme-text-muted">
        Not here? Ask for “{song}”, and the venue may have it another night.
      </p>
      <Button
        variant="secondary"
        className="min-h-[44px]"
        loading={sending}
        loadingLabel="Asking"
        onClick={() => void ask()}
      >
        Ask for it
      </Button>
      {problem && (
        <p role="alert" className="text-base text-theme-danger">
          {problem}
        </p>
      )}
    </div>
  );
};
