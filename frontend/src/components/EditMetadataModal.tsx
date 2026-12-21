/**
 * Edit Project Metadata Modal Component
 *
 * Edits a song's title and artist, and in the studio the names of its singer parts, and
 * saves them with PATCH /api/project/:id. Focus starts on the title field.
 *
 * A song's title and artist are its maker's to change (and the server owner's): for anybody
 * else the two fields are read-only and say whose they are, and the part names, which are
 * anybody's, still save.
 */

import React, { useState, useEffect, useRef } from 'react';
import { AlertCircle, Check } from 'lucide-react';
import { apiFetch, readApiError } from '../api';
import { adminHeaders } from '../utils/adminSession';
import { DEFAULT_NICKNAME, canChangeSong, songMaker } from '../utils/songOwner';
import type { PartNames } from '../types';
import { Dialog, DialogFooter, DialogHeader } from './ui/Dialog';
import { Button } from './ui/Button';
import { TEXT_LIMITS } from '../utils/textLimits';
import type { RequestBody } from '../apiSchema';
import { fieldFocus } from './ui/variants';

export interface EditMetadataModalProps {
  isOpen: boolean;
  project: {
    id: string;
    title?: string;
    artist?: string;
    /** Given (even empty) in the studio, where the singer parts can be named. */
    part_names?: PartNames | null;
    /** The nickname the song was made under. */
    created_by?: string | null;
  } | null;
  /** The nickname of whoever is at this screen: the request says who asks. */
  user?: string;
  onClose: () => void;
  onSaved: (updatedProject: EditedMetadata) => void;
}

/** What a save changed on the song. */
export interface EditedMetadata {
  id: string;
  title: string;
  artist: string;
  part_names?: PartNames | null;
}

const PART_FIELDS = [
  {
    role: 'singer1',
    label: 'Singer 1 name',
    placeholder: 'e.g. Rapper (default: Singer 1 / Lead)',
  },
  {
    role: 'singer2',
    label: 'Singer 2 name',
    placeholder: 'e.g. Miho (default: Singer 2 / Partner)',
  },
] as const;

const inputCls = `w-full min-h-[44px] border border-theme-border bg-transparent px-3.5 py-2.5 text-base text-theme-text placeholder:text-theme-text-muted ${fieldFocus} mouse:text-sm`;
const labelCls = 'flex items-center gap-1.5 text-xs font-semibold text-theme-text';

export const EditMetadataModal: React.FC<EditMetadataModalProps> = ({
  isOpen,
  project,
  user = DEFAULT_NICKNAME,
  onClose,
  onSaved,
}) => {
  const [title, setTitle] = useState(project?.title || '');
  const [artist, setArtist] = useState(project?.artist || '');
  const [partNames, setPartNames] = useState<PartNames>(project?.part_names ?? {});
  const withParts = project?.part_names != null;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const artistInputRef = useRef<HTMLInputElement>(null);
  /** The field Save found empty; cleared as soon as it is typed in. */
  const [missing, setMissing] = useState<'title' | 'artist' | null>(null);

  // The fields start over when the dialog opens or is handed another song, not on every
  // render: both parents build `project` inline, so its identity changes with each poll
  const projectRef = useRef(project);
  projectRef.current = project;
  const projectId = project?.id;
  useEffect(() => {
    const current = projectRef.current;
    if (current) {
      setTitle(current.title || '');
      setArtist(current.artist || '');
      setPartNames(current.part_names ?? {});
      setError(null);
      setMissing(null);
    }
  }, [projectId, isOpen]);

  if (!project) return null;

  /** Somebody else's song: its title and artist are shown, not changed. */
  const locked = !canChangeSong(project, user);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanArtist = artist.trim();

    // Said under the field that is empty, with the keyboard put there. Save used to be
    // switched off instead, with nothing to say why
    if (!cleanTitle) {
      setMissing('title');
      titleInputRef.current?.focus();
      return;
    }
    if (!cleanArtist) {
      setMissing('artist');
      artistInputRef.current?.focus();
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await apiFetch(`/api/project/${project.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...adminHeaders() },
        body: JSON.stringify({
          title: cleanTitle,
          artist: cleanArtist,
          // Who asks: a new title or artist is taken from the song's maker or the owner
          user,
          // Every shown part is sent: an emptied name goes back to the default label
          ...(withParts && {
            part_names: Object.fromEntries(
              PART_FIELDS.map(({ role }) => [role, (partNames[role] ?? '').trim()])
            ),
          }),
        } satisfies RequestBody<'/api/project/{project_id}', 'patch'>),
      });

      if (!res.ok) {
        throw new Error(await readApiError(res, 'Failed to update track metadata'));
      }

      const data = await res.json();
      const updated: EditedMetadata = data.project || {
        id: data.id || project.id,
        title: data.title || cleanTitle,
        artist: data.artist || cleanArtist,
        ...(withParts && { part_names: data.part_names ?? null }),
      };

      onSaved(updated);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error updating metadata');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      titleId="edit-metadata-title"
      descriptionId="edit-metadata-desc"
      size="md"
      showDragHandle
      initialFocusRef={titleInputRef}
    >
      <DialogHeader
        title="Edit Track Details"
        titleId="edit-metadata-title"
        description="Update title, artist, and karaoke metadata"
        descriptionId="edit-metadata-desc"
        onClose={onClose}
        closeLabel="Close edit metadata dialog"
      />

      {error && (
        <div
          className="mb-4 flex items-center gap-2.5 border border-theme-danger p-3 text-xs text-theme-danger"
          role="alert"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* The dialog says what is missing itself, under the field */}
      <form onSubmit={handleSubmit} noValidate>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="edit-project-title" className={labelCls}>
              Track Title
            </label>
            <input
              ref={titleInputRef}
              id="edit-project-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (missing === 'title') setMissing(null);
              }}
              placeholder="e.g. Bohemian Rhapsody"
              maxLength={TEXT_LIMITS.title}
              required
              readOnly={locked}
              aria-invalid={missing === 'title' ? true : undefined}
              aria-describedby={
                missing === 'title'
                  ? 'edit-project-title-error'
                  : locked
                    ? 'edit-project-locked'
                    : undefined
              }
              className={inputCls}
            />
            {missing === 'title' && (
              <p id="edit-project-title-error" role="alert" className="text-sm text-theme-danger">
                Give the song a title.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="edit-project-artist" className={labelCls}>
              Artist Name
            </label>
            <input
              ref={artistInputRef}
              id="edit-project-artist"
              type="text"
              value={artist}
              onChange={(e) => {
                setArtist(e.target.value);
                if (missing === 'artist') setMissing(null);
              }}
              placeholder="e.g. Queen"
              maxLength={TEXT_LIMITS.artist}
              required
              readOnly={locked}
              aria-invalid={missing === 'artist' ? true : undefined}
              aria-describedby={
                missing === 'artist'
                  ? 'edit-project-artist-error'
                  : locked
                    ? 'edit-project-locked'
                    : undefined
              }
              className={inputCls}
            />
            {missing === 'artist' && (
              <p id="edit-project-artist-error" role="alert" className="text-sm text-theme-danger">
                Say who the artist is.
              </p>
            )}
          </div>

          {locked && (
            <p id="edit-project-locked" className="text-sm text-theme-text-muted">
              {songMaker(project)} made this song, so its title and artist are theirs to change.
            </p>
          )}

          {withParts &&
            PART_FIELDS.map(({ role, label, placeholder }) => (
              <div key={role} className="space-y-1.5">
                <label htmlFor={`edit-part-${role}`} className={labelCls}>
                  {label}
                </label>
                <input
                  id={`edit-part-${role}`}
                  type="text"
                  maxLength={40}
                  value={partNames[role] ?? ''}
                  onChange={(e) => setPartNames((prev) => ({ ...prev, [role]: e.target.value }))}
                  placeholder={placeholder}
                  className={inputCls}
                />
              </div>
            ))}
        </div>

        <DialogFooter>
          <Button variant="secondary" fullWidth="mobile" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            fullWidth="mobile"
            loading={loading}
            loadingLabel="Saving..."
            leftIcon={<Check className="h-4 w-4" aria-hidden="true" />}
          >
            Save Changes
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
};
