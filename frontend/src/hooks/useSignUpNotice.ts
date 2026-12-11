/**
 * Says when somebody signs up from their phone.
 *
 * A sign-up that waits for the host arrives in a list above the queue, and the host is
 * looking at the room, or has a screen reader that says nothing of a row that appears. So
 * each arrival is said in a notice: the singer's name for one, a count for several at once
 * (a screen that opens on a waiting list, a connection that came back). One notice at a
 * time: a newer one replaces the one before. A sign-up is announced once, however often
 * the list is read again.
 */

import { useEffect, useRef } from 'react';
import type { ShowSignup } from '../utils/showNight';
import { billedName } from '../utils/showQueue';
import { useToast } from './useToast';

const NOTICE_MS = 6000;

/** What the notice says of the sign-ups that just arrived. */
export function signUpNotice(arrived: readonly ShowSignup[]): string {
  return arrived.length === 1
    ? `${billedName(arrived[0])} signed up by phone`
    : `${arrived.length} singers signed up by phone`;
}

/** `on`: sign-ups wait for the host here (they are not added as they arrive). */
export function useSignUpNotice(signups: readonly ShowSignup[], on: boolean): void {
  const { toast } = useToast();
  const known = useRef(new Set<string>());
  const last = useRef('');
  useEffect(() => {
    const arrived = signups.filter((signup) => !known.current.has(signup.id));
    if (arrived.length === 0) return;
    arrived.forEach((signup) => known.current.add(signup.id));
    if (!on) return;
    toast.dismiss(last.current);
    last.current = toast.info(signUpNotice(arrived), NOTICE_MS);
  }, [signups, on, toast]);
}
