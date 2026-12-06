/**
 * Cheering the singer who is on, from a guest's phone: a bar pinned to the foot of the page
 * with four shapes to tap (a heart, a star, fire, a note). Each tap floats up the edge of
 * the stage window a moment later, for the whole room and the singer to see. Nobody's name
 * goes with it.
 *
 * The page shows the bar only while somebody sings and the host screen shows cheers
 * (`ShowLine.cheers`). It is pinned so that it never moves what the guest is doing above it:
 * a song starting or ending must not push the search they are typing in down the page.
 *
 * Taps are counted here and sent about once a second (`utils/showCheers`), the first of a
 * run at once. A send that fails is dropped: a cheer that arrives late is for the wrong
 * moment. So is a tap beyond what two sends carry.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheerShape } from '../show-cheers/CheerShape';
import {
  CHEERS_PER_SEND,
  CHEER_KINDS,
  CHEER_NAMES,
  addCheers,
  cheerCount,
  takeCheers,
  type CheerKind,
  type Cheers,
} from '../../utils/showCheers';
import { cn } from '../../utils/cn';

/** How often the taps waiting are sent. */
export const CHEER_SEND_MS = 1000;
/** How long a tapped shape stays lit. */
const LIT_MS = 180;

export interface JoinCheerProps {
  /** Who is singing. */
  singer: string;
  /** Sends a batch of cheers; answers how many the venue took. */
  onSend: (cheers: Cheers) => Promise<number>;
}

export const JoinCheer: React.FC<JoinCheerProps> = ({ singer, onSend }) => {
  const waiting = useRef<Cheers>({});
  const sending = useRef(false);
  const lastSend = useRef(0);
  const onSendRef = useRef(onSend);
  onSendRef.current = onSend;
  const [sent, setSent] = useState(0);
  const [lit, setLit] = useState<CheerKind | null>(null);
  const litTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(async () => {
    if (sending.current || cheerCount(waiting.current) === 0) return;
    const { send, left } = takeCheers(waiting.current);
    waiting.current = left;
    sending.current = true;
    lastSend.current = Date.now();
    try {
      const taken = await onSendRef.current(send);
      if (taken > 0) setSent((count) => count + taken);
    } catch {
      // Not sent again: the moment it was for has passed
    } finally {
      sending.current = false;
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => void flush(), CHEER_SEND_MS);
    return () => {
      clearInterval(timer);
      if (litTimer.current) clearTimeout(litTimer.current);
    };
  }, [flush]);

  const tap = (kind: CheerKind) => {
    setLit(kind);
    if (litTimer.current) clearTimeout(litTimer.current);
    litTimer.current = setTimeout(() => setLit(null), LIT_MS);
    if (cheerCount(waiting.current) >= CHEERS_PER_SEND * 2) return;
    waiting.current = addCheers(waiting.current, { [kind]: 1 });
    // The first tap of a run goes at once; the ones after it go with the next send
    if (Date.now() - lastSend.current >= CHEER_SEND_MS) void flush();
  };

  return (
    <section
      aria-label="Cheer the singer on"
      data-testid="join-cheer"
      className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-theme-border bg-theme-bg"
    >
      <div className="mx-auto flex w-full max-w-xl items-center gap-3 px-4 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] pt-2">
        <p className="min-w-0 flex-1 text-sm leading-tight text-theme-text">
          <span className="block truncate font-semibold">Cheer {singer} on</span>
          <span className="block text-theme-text-muted" data-testid="join-cheer-sent">
            {sent > 0 ? `${sent} on the big screen` : 'Tap one: it shows on the big screen'}
          </span>
        </p>
        <div className="flex shrink-0 gap-1">
          {CHEER_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-label={`Send: ${CHEER_NAMES[kind]}`}
              data-cheer-button={kind}
              onClick={() => tap(kind)}
              className={cn(
                'inline-flex h-12 w-12 touch-manipulation items-center justify-center border focus:outline-none focus-visible:ring-2 focus-visible:ring-theme-focus',
                lit === kind
                  ? 'border-theme-accent bg-theme-accent text-theme-accent-text'
                  : 'border-theme-border text-theme-text'
              )}
            >
              <CheerShape kind={kind} className="h-7 w-7" />
            </button>
          ))}
        </div>
      </div>
    </section>
  );
};
