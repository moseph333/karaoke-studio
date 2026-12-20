/**
 * Song Deletion Confirmation Modal Component
 *
 * Confirms before removing a song with its stems and renders, and says whose song it is: a
 * song is deleted by the nickname that made it or by the server's owner, and the request
 * says who asks. It also says what a delete means on this server: a finished song is kept in
 * the owner's bin for some days (`bin_days` of the capabilities), and anything else, or any
 * song on a server without a bin, is gone at once. Focus starts on Cancel; errors from the
 * server are shown inline.
 */

import React, { useEffect, useState, useRef } from 'react';
import { Trash2, AlertTriangle } from 'lucide-react';
import { apiFetch, readApiError } from '../api';
import { adminHeaders } from '../utils/adminSession';
import { loadCapabilities } from '../hooks/useCapabilities';
import { DEMO_SONG_ID } from '../utils/demoSong';
import { keepDaysWords } from '../utils/songBin';
import { DEFAULT_NICKNAME, isSongMaker, songMaker } from '../utils/songOwner';
import { Dialog, DialogFooter, DialogHeader } from './ui/Dialog';
import { Button } from './ui/Button';

export interface DeleteConfirmModalProps {
  isOpen: boolean;
  projectId: string;
  projectTitle: string;
  projectArtist?: string;
  /** The nickname the song was made under. */
  madeBy?: string | null;
  /** Where the song stands: only a finished one is kept in the bin. */
  status?: string | null;
  /** The nickname of whoever is at this screen: the request says who asks. */
  user?: string;
  onClose: () => void;
  onDeleted: (deletedProjectId: string) => void;
}

export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  isOpen,
  projectId,
  projectTitle,
  projectArtist,
  madeBy,
  status,
  user = DEFAULT_NICKNAME,
  onClose,
  onDeleted,
}) => {
  const song = { created_by: madeBy };
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  // How long this server keeps a deleted song; unknown (an older server, no answer) is 0,
  // so the dialog never promises a way back that is not there
  const [binDays, setBinDays] = useState(0);
  useEffect(() => {
    if (!isOpen) return;
    let open = true;
    Promise.resolve()
      .then(() => loadCapabilities())
      .then((capabilities) => {
        const days = capabilities?.bin_days;
        if (open) setBinDays(typeof days === 'number' && days > 0 ? Math.round(days) : 0);
      })
      .catch(() => undefined);
    return () => {
      open = false;
    };
  }, [isOpen]);
  const kept = binDays > 0 && status === 'ready' && projectId !== DEMO_SONG_ID;

  const handleConfirmDelete = async () => {
    setLoading(true);
    setError(null);
    try {
      // Who asks: the server deletes a song for its maker or for the owner
      const res = await apiFetch(`/api/project/${projectId}?user=${encodeURIComponent(user)}`, {
        method: 'DELETE',
        headers: adminHeaders(),
      });
      if (!res.ok) {
        throw new Error(await readApiError(res, 'Could not delete the song'));
      }
      onDeleted(projectId);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Network error during deletion');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      titleId="delete-confirm-title"
      descriptionId="delete-confirm-desc"
      size="md"
      showDragHandle
      initialFocusRef={cancelBtnRef}
    >
      <DialogHeader
        title="Delete this song?"
        titleId="delete-confirm-title"
        description={kept ? 'Removal from the library' : 'Permanent removal from studio'}
        onClose={onClose}
        closeLabel="Close delete confirmation dialog"
      />

      <div className="space-y-4">
        <div className="space-y-0.5 border-l-2 border-theme-danger pl-3">
          {/* Whole, on as many lines as it takes: this is what is about to be deleted */}
          <p className="break-words font-theme-heading text-sm font-semibold text-theme-text">
            {projectTitle}
          </p>
          {projectArtist && (
            <p className="break-words text-xs text-theme-text-muted">{projectArtist}</p>
          )}
          <p className="break-words text-xs text-theme-text-muted" data-testid="delete-made-by">
            {isSongMaker(song, user) ? 'You made this song.' : `${songMaker(song)} made this song.`}
          </p>
        </div>

        <p id="delete-confirm-desc" className="text-sm leading-relaxed text-theme-text-muted">
          {kept
            ? `It leaves the library for everybody who uses this studio, with its stems, mixes and videos. The person who runs this server can put it back for ${keepDaysWords(binDays)}; after that it is gone for good.`
            : 'It is deleted for everybody who uses this studio, with its stems, mixes and videos. This cannot be undone.'}
        </p>

        {error && (
          <div
            className="flex items-center gap-2.5 border border-theme-danger p-3 text-xs text-theme-danger"
            role="alert"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </div>

      <DialogFooter>
        <Button
          ref={cancelBtnRef}
          variant="secondary"
          fullWidth="mobile"
          onClick={onClose}
          disabled={loading}
        >
          Cancel
        </Button>
        <Button
          variant="destructive"
          fullWidth="mobile"
          onClick={handleConfirmDelete}
          loading={loading}
          loadingLabel="Deleting..."
          leftIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
        >
          Delete song
        </Button>
      </DialogFooter>
    </Dialog>
  );
};
