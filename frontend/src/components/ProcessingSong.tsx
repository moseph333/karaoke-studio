/**
 * Which song a processing screen is about: its cover, title and artist, or, for a song that
 * has no name yet (a pasted link whose download has not answered), the link it was started
 * from. On the waiting screen it is the screen's first line; the failed and cancelled
 * screens carry it smaller above their heading, so somebody who started three songs knows
 * which one this is.
 */

import React from 'react';
import { Music } from 'lucide-react';
import type { ProjectState } from '../types';
import { cn } from '../utils/cn';
import { coverArt } from '../utils/coverArt';
import { shownLink } from '../utils/shownLink';

export interface ProcessingSongProps {
  project: ProjectState;
  /** The smaller form, for the failed and cancelled screens. */
  compact?: boolean;
}

export const ProcessingSong: React.FC<ProcessingSongProps> = ({ project, compact = false }) => {
  const link = project.title ? null : shownLink(project.url);
  if (!project.title && !project.thumbnail_url && !link) return null;
  const cover = coverArt(project);
  const box = compact ? 'h-12 w-12' : 'h-12 w-12 sm:h-16 sm:w-16';
  return (
    <div className="flex min-w-0 items-center gap-3 sm:gap-4" data-testid="processing-song">
      {cover ? (
        <img {...cover} alt="" className={cn('shrink-0 object-cover', box)} />
      ) : (
        <span
          className={cn(
            'flex shrink-0 items-center justify-center bg-theme-surface-raised text-theme-text-muted',
            box
          )}
        >
          <Music className="h-5 w-5" aria-hidden="true" />
        </span>
      )}
      <div className="min-w-0">
        {link ? (
          <>
            <p className="text-sm text-theme-text-muted">The song from this link</p>
            {/* A link is written as it is: capitals would change what it points at */}
            <p className="break-all text-base text-theme-text" data-testid="processing-song-link">
              {link}
            </p>
          </>
        ) : (
          <>
            <p
              className={cn(
                'ks-display line-clamp-2 break-words font-black text-theme-text',
                compact
                  ? 'text-[24px] sm:text-[30px]'
                  : 'text-[34px] sm:line-clamp-none sm:truncate sm:text-[56px]'
              )}
            >
              {project.title || 'Untitled track'}
            </p>
            {project.artist && (
              <p className="truncate text-sm text-theme-text-muted">{project.artist}</p>
            )}
          </>
        )}
      </div>
    </div>
  );
};
