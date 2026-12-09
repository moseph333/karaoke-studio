/**
 * What a theme puts on a stage card, behind the words: a row of bulbs along the top
 * and the bottom, and the theme's pieces crossing the card (snow and confetti fall, hearts
 * rise, bats fly across; a piece that faces one way, like a cat, is turned round when it
 * goes the other). All of it is flat squares, like the rest of the app, and none of it is
 * content: it is hidden from assistive technology and takes no clicks.
 *
 * It fills the nearest positioned ancestor and sits under that ancestor's other content, so
 * the card must be `relative isolate`. Sizes follow the card (`ks-card-dressing` makes it
 * the container the lengths are measured against), and where each piece is comes from the
 * theme alone (`themePieces`), so every screen draws the same card.
 */

import React, { useMemo } from 'react';
import { shapePath, themePieces, type ShowTheme } from '../../utils/showThemes';
import { ThemeBulbs } from './ThemeBulbs';

const bulbRow = 'absolute inset-x-[1.6cqmin]';

export const CardDressing: React.FC<{ theme: ShowTheme }> = ({ theme }) => {
  const pieces = useMemo(() => themePieces(theme), [theme]);
  const shape = useMemo(() => shapePath(theme.pieces.shape), [theme]);
  return (
    <div
      aria-hidden="true"
      data-testid="card-dressing"
      data-pieces={theme.pieces.shape}
      className="ks-card-dressing pointer-events-none absolute inset-0 -z-10 overflow-hidden"
    >
      {pieces.map((piece, index) => (
        <svg
          key={index}
          viewBox={`0 0 ${shape.width} ${shape.height}`}
          fill="currentColor"
          shapeRendering="crispEdges"
          className="ks-piece absolute left-0 top-0"
          style={
            {
              '--piece-size': `${piece.size}cqmin`,
              '--piece-color': piece.color,
              '--piece-x': `${piece.x}cqw`,
              '--piece-y': `${piece.y}cqh`,
              '--piece-from-x': `${piece.from.x}cqw`,
              '--piece-from-y': `${piece.from.y}cqh`,
              '--piece-to-x': `${piece.to.x}cqw`,
              '--piece-to-y': `${piece.to.y}cqh`,
              '--piece-seconds': `${piece.seconds}s`,
              '--piece-delay': `${-piece.startedAgo}s`,
              '--piece-spin': `${piece.spin}deg`,
            } as React.CSSProperties
          }
        >
          <path
            d={shape.path}
            transform={piece.mirrored ? `matrix(-1 0 0 1 ${shape.width} 0)` : undefined}
          />
        </svg>
      ))}
      <ThemeBulbs theme={theme} bulbClassName="ks-bulb" className={`${bulbRow} top-[1.6cqmin]`} />
      <ThemeBulbs
        theme={theme}
        bulbClassName="ks-bulb"
        className={`${bulbRow} bottom-[1.6cqmin]`}
      />
    </div>
  );
};
