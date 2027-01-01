/**
 * A small bar under the header when this browser last saw an older Karaoke Studio. It
 * names the version and a feature or two, links to What's new, and can be dismissed.
 */

import React from 'react';
import { X } from 'lucide-react';
import { IconButton } from './ui/IconButton';
import { focusRing } from './ui/variants';
import { cn } from '../utils/cn';

export interface WhatsNewBannerProps {
  message: string;
  href: string;
  onOpen: () => void;
  onDismiss: () => void;
}

export const WhatsNewBanner: React.FC<WhatsNewBannerProps> = ({
  message,
  href,
  onOpen,
  onDismiss,
}) => (
  <div role="status" aria-label="What's new" className="border-b-2 border-theme-border bg-theme-bg">
    <div className="mx-auto flex w-full max-w-screen-2xl min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 sm:px-8">
      <p className="min-w-0 flex-1 text-base text-theme-text">
        {message}{' '}
        <a
          href={href}
          onClick={(event) => {
            event.preventDefault();
            onOpen();
          }}
          className={cn(
            'inline-flex min-h-[44px] items-center font-semibold underline underline-offset-4 mouse:min-h-[32px]',
            focusRing
          )}
        >
          See what's new
        </a>
      </p>
      <IconButton icon={<X className="h-5 w-5" />} label="Dismiss what's new" onClick={onDismiss} />
    </div>
  </div>
);
