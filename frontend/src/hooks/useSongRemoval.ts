/**
 * Taking a song off the house music or a singer's walk-up song, with a moment to take it
 * back.
 *
 * The server deletes its copy of a song no list uses, and a song added again is fetched
 * again (and loses the recording the host chose for it). So "Remove" only sets the song
 * aside on this screen (`useHouseMusic.setAside`: off the list and out of the player at
 * once) under a notice that offers Undo, and the server is told when the notice leaves. A
 * screen closed in between told nothing, and the song is still on the list.
 */

import { useCallback } from 'react';
import type { UseHouseMusic } from './useHouseMusic';
import { useToast } from './useToast';

export const SONG_REMOVAL_UNDO_MS = 10_000;

type Removal = () => Promise<{ ok: boolean; error?: string }>;

/** `onProblem`: the server would not remove it after all (the song is listed again). */
export function useSongRemoval(
  house: Pick<UseHouseMusic, 'setAside'>,
  onProblem: (message: string) => void
): (id: string, said: string, remove: Removal) => void {
  const { toast } = useToast();
  const { setAside } = house;
  return useCallback(
    (id, said, remove) => {
      const forGood = () => {
        void remove().then((result) => {
          if (!result.ok) onProblem(result.error ?? 'That song could not be removed.');
        });
      };
      setAside(id, true);
      const shown = toast.show(said, 'info', SONG_REMOVAL_UNDO_MS, {
        label: 'Undo',
        onClick: () => setAside(id, false),
        onExpire: forGood,
      });
      // Nowhere to offer an Undo (no notices on this page): removed as it was before
      if (!shown) forGood();
    },
    [toast, setAside, onProblem]
  );
}
