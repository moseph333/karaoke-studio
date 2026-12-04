/**
 * A row of bulbs in a holiday theme's colours, edge to edge: the marquee's lights. On a
 * stage card they take turns being lit (`ks-bulb`); on the host screen and a guest's page
 * they are a quiet strip that says which night it is, and do not move.
 */

import React from 'react';
import { themeBulbs, type ShowTheme } from '../../utils/showThemes';
import { cn } from '../../utils/cn';

export const ThemeBulbs: React.FC<{
  theme: ShowTheme;
  /** A bulb's size, and whether it blinks. */
  bulbClassName?: string;
  className?: string;
}> = ({ theme, bulbClassName = 'h-2 w-2', className }) => (
  <div
    aria-hidden="true"
    data-testid="theme-bulbs"
    className={cn('flex items-center justify-between', className)}
  >
    {themeBulbs(theme).map((color, index) => (
      <span
        key={index}
        className={cn('block shrink-0', bulbClassName)}
        style={{ backgroundColor: color }}
      />
    ))}
  </div>
);
