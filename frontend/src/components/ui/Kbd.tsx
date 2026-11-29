import React from 'react';
import { cn } from '../../utils/cn';
import { modKeyLabel } from '../../utils/platform';

export interface KbdProps {
  /** One key or a sequence of keys. "Mod" renders as ⌘ on Apple platforms and Ctrl elsewhere. */
  keys: string | string[];
  className?: string;
  size?: 'sm' | 'md';
}

export const Kbd: React.FC<KbdProps> = ({ keys, className, size = 'sm' }) => {
  const list = Array.isArray(keys) ? keys : [keys];
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      {list.map((k, i) => (
        <React.Fragment key={`${k}-${i}`}>
          {/* A real space between keys: the gap is only drawn, and text read from the markup
              (an accessible name, a label check) would run "Ctrl" and "K" together */}
          {i > 0 && ' '}
          <kbd
            className={cn(
              'inline-flex items-center justify-center border border-theme-text-muted/60 font-mono font-semibold normal-case tracking-normal text-theme-text-muted',
              size === 'sm'
                ? 'min-w-[18px] px-1 py-px text-xs'
                : 'min-w-[22px] px-1.5 py-0.5 text-xs'
            )}
          >
            {k === 'Mod' ? modKeyLabel() : k}
          </kbd>
        </React.Fragment>
      ))}
    </span>
  );
};
