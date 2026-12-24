/** Offers the words written down from the singing, for a listing that is the wrong song. */

import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api';
import { Button } from '../ui/Button';

export const HeardLyricsButton: React.FC<{
  projectId: string;
  disabled?: boolean;
  asksFirst: (run: () => void) => boolean;
  onUse: (lrc: string) => void;
}> = ({ projectId, disabled, asksFirst, onUse }) => {
  const [lrc, setLrc] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) return;
    let stale = false;
    apiFetch(`/api/project/${projectId}/lyrics/heard`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!stale && data?.available && typeof data.lrc === 'string' && data.lrc.trim()) {
          setLrc(data.lrc);
        }
      })
      .catch(() => {
        // No transcript: the button stays away
      });
    return () => {
      stale = true;
    };
  }, [projectId]);

  if (!lrc) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span className="text-xs text-theme-text-muted">
        Use the words written down from the singing, for a listing that is the wrong song or
        version.
      </span>
      <Button
        variant="secondary"
        size="sm"
        data-testid="use-heard-lyrics"
        disabled={disabled}
        onClick={() => {
          const run = () => onUse(lrc);
          if (!asksFirst(run)) run();
        }}
      >
        Use the words as heard
      </Button>
    </div>
  );
};
