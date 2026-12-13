/**
 * The home screen's heads-up while song downloads from YouTube are failing on this server
 * (useYouTubeStatus): said before anybody pastes a link that would fail, with the two ways
 * that still work, an audio file of the song and the demo song.
 */

import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '../ui/Button';

export interface YouTubeTroubleNoticeProps {
  onUpload: () => void;
  onTryDemo?: () => void;
  isOpeningDemo?: boolean;
}

export const YouTubeTroubleNotice: React.FC<YouTubeTroubleNoticeProps> = ({
  onUpload,
  onTryDemo,
  isOpeningDemo = false,
}) => (
  <div
    role="status"
    data-testid="youtube-trouble-notice"
    className="flex flex-col gap-3 border-2 border-theme-warning bg-theme-surface p-3 sm:flex-row sm:items-center"
  >
    <p className="flex flex-1 items-start gap-2 text-sm text-theme-text">
      <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-theme-warning" />
      <span>
        YouTube isn&apos;t letting this server download songs right now, so a YouTube link may not
        work. An audio file of the song works, and so does the demo song.
      </span>
    </p>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="primary" data-testid="youtube-trouble-upload" onClick={onUpload}>
        Upload a song file
      </Button>
      {onTryDemo && (
        <Button
          size="sm"
          variant="secondary"
          data-testid="youtube-trouble-demo"
          onClick={onTryDemo}
          loading={isOpeningDemo}
        >
          Try the demo song
        </Button>
      )}
    </div>
  </div>
);
