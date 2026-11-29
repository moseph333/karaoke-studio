/**
 * Says so while the server cannot be reached, and when it can again.
 *
 * Without this the page keeps its last screen and says nothing: a dropped Wi-Fi, a server
 * restarting for an update or a laptop woken from sleep look the same as a working studio
 * until something is pressed. While `utils/connection` reports the server unreachable a
 * warning toast stays up; it is taken down by itself when the server answers, with a short
 * word that it did. Mounted by the studio (`App`) and by a show's host screen, never by a
 * stage window: what a room sees on the TV is the song.
 */

import { useEffect, useSyncExternalStore } from 'react';
import { isServerReachable, subscribeToConnection } from '../utils/connection';
import { useToast } from './useToast';

export const CONNECTION_LOST_NOTICE =
  "Can't reach the server. Nothing can be saved or loaded until it is back. Still trying.";
export const CONNECTION_BACK_NOTICE = 'Connected again.';

export function useConnectionNotice(): void {
  const { showToast, dismissToast } = useToast();
  const reachable = useSyncExternalStore(subscribeToConnection, isServerReachable);

  useEffect(() => {
    if (reachable) return;
    const id = showToast(CONNECTION_LOST_NOTICE, 'warning', 0);
    return () => {
      dismissToast(id);
      // Taken down because the server answered, not because the screen closed
      if (isServerReachable()) showToast(CONNECTION_BACK_NOTICE, 'success', 3000);
    };
  }, [reachable, showToast, dismissToast]);
}
