/**
 * The shape of a cheer: a heart, a star, fire or a note, as a guest's phone shows it on a
 * button and as the stage window floats it up its edges. Flat and angular, in the colour of
 * the text around it, like everything else the show draws outside a song.
 */

import React from 'react';
import type { CheerKind } from '../../utils/showCheers';

/** Each shape in a 24 by 24 box. */
const SHAPES: Record<CheerKind, string> = {
  heart: 'M12 21 2 11V6l3-3h4l3 3 3-3h4l3 3v5Z',
  star: 'M12 2l2.9 6.6 7.1.7-5.4 4.7 1.6 7L12 17.3 5.8 21l1.6-7L2 9.3l7.1-.7Z',
  fire: 'M13 2l4 6-1 3 3-2 2 6-2 4-4 3h-5l-4-3-2-4 2-6 3 3 1-6Z',
  note: 'M10 3h10v5h-7v11l-3 3H6l-3-3v-3l3-3h4Z',
};

export const CheerShape: React.FC<{ kind: CheerKind; className?: string }> = ({
  kind,
  className,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    focusable="false"
    data-cheer={kind}
    className={className}
  >
    <path d={SHAPES[kind]} />
  </svg>
);
