/**
 * Cheers from the room on the stage window: the shapes guests tap on their phones while
 * somebody sings (`utils/showCheers`) rise along the two edges of the screen, over whatever
 * is on, and fade out near the top. They keep to the edges: a karaoke video has its words
 * in the middle, and the singer is reading them.
 *
 * The window is handed cheers as they arrive (`add`) and draws each batch as a few pieces,
 * never more than the edges hold. A piece is taken away when its rise is over, by the clock
 * rather than by the animation's end, so a window that draws no animation (somebody asked
 * their computer for less motion: the pieces are not shown at all) forgets its pieces too.
 */

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { CheerShape } from '../show-cheers/CheerShape';
import {
  CHEER_PIECES_MAX,
  CHEER_PIECES_PER_BATCH,
  cheerPiece,
  piecesOf,
  type CheerKind,
  type CheerPlace,
  type Cheers,
} from '../../utils/showCheers';
import { cn } from '../../utils/cn';

export interface StageCheersHandle {
  /** Floats a batch of cheers up the screen. */
  add: (cheers: Cheers) => void;
}

interface Piece {
  id: number;
  kind: CheerKind;
  place: CheerPlace;
}

/** A moment more than a piece's rise, in case the clock and the animation disagree. */
const AFTER_MS = 150;

export const StageCheers = forwardRef<StageCheersHandle>(function StageCheers(_props, ref) {
  const [pieces, setPieces] = useState<Piece[]>([]);
  const serial = useRef(0);
  const up = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach((timer) => clearTimeout(timer));
      pending.clear();
    };
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      add: (cheers) => {
        const room = Math.min(CHEER_PIECES_PER_BATCH, CHEER_PIECES_MAX - up.current);
        const batch = piecesOf(cheers, room).map((kind): Piece => {
          const id = serial.current;
          serial.current += 1;
          return { id, kind, place: cheerPiece(id) };
        });
        if (batch.length === 0) return;
        up.current += batch.length;
        setPieces((all) => [...all, ...batch]);
        for (const piece of batch) {
          const timer = setTimeout(
            () => {
              timers.current.delete(timer);
              up.current -= 1;
              setPieces((all) => all.filter((one) => one.id !== piece.id));
            },
            (piece.place.delay + piece.place.seconds) * 1000 + AFTER_MS
          );
          timers.current.add(timer);
        }
      },
    }),
    []
  );

  return (
    <div
      data-testid="stage-cheers"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-50 overflow-hidden motion-reduce:hidden"
    >
      {pieces.map(({ id, kind, place }) => (
        <span
          key={id}
          data-testid="stage-cheer"
          data-cheer-kind={kind}
          className={cn(
            'absolute bottom-0 animate-cheer-rise',
            id % 3 === 2 ? 'text-theme-text' : 'text-theme-accent'
          )}
          style={{
            [place.side]: `${place.inset}vw`,
            width: `${place.size}vh`,
            height: `${place.size}vh`,
            animationDuration: `${place.seconds}s`,
            animationDelay: `${place.delay}s`,
          }}
        >
          {/* An outline in the ground's colour keeps a shape readable over a bright video */}
          <CheerShape
            kind={kind}
            className="h-full w-full stroke-theme-bg [paint-order:stroke] [stroke-width:1.5]"
          />
        </span>
      ))}
    </div>
  );
});
