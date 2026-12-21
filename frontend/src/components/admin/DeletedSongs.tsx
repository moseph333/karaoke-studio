/**
 * Deleted Songs
 *
 * The bin, on the Server stats page. A finished song that somebody deletes leaves the
 * library at once and is kept on the server for a week; here the owner sees what is kept,
 * puts a song back as it was (its stems, timing and videos with it) or removes it for good.
 * The server empties the bin by itself after the keep time, and when the disk has no room
 * left for a new song.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, readApiError } from '../../api';
import { adminHeaders } from '../../utils/adminSession';
import {
  asSongBin,
  binSongName,
  binTimeLeft,
  keepDaysWords,
  LIBRARY_CHANGED_EVENT,
  type BinnedSong,
  type SongBin,
} from '../../utils/songBin';
import { momentWords, plural, sizeWords } from '../../utils/statsFormat';
import { Button } from '../ui/Button';
import { InlineConfirm } from '../ui/InlineConfirm';
import { NOTE, Section } from './statsSection';

type Said = { ok: boolean; words: string } | null;

const NOT_DONE = 'That could not be done. Try again.';

export const DeletedSongs: React.FC = () => {
  const [bin, setBin] = useState<SongBin | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<Said>(null);

  /** Asks the server, and takes the bin it answers with. Returns what it could not do. */
  const ask = useCallback(async (path: string, method: string): Promise<string | null> => {
    try {
      const res = await apiFetch(path, { method, headers: adminHeaders() });
      if (!res.ok) return await readApiError(res, NOT_DONE);
      const answered = asSongBin(await res.json());
      if (answered) setBin(answered);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : NOT_DONE;
    }
  }, []);

  useEffect(() => {
    // A server from before the bin answers 404: the section is then left out
    void ask('/api/admin/bin', 'GET');
  }, [ask]);

  if (!bin) return null;

  const act = async (key: string, path: string, method: string, done: string) => {
    setBusy(key);
    setSaid(null);
    const failed = await ask(path, method);
    setBusy(null);
    setSaid(failed ? { ok: false, words: failed } : { ok: true, words: done });
    return !failed;
  };

  const restore = async (song: BinnedSong) => {
    const back = await act(
      song.entry,
      `/api/admin/bin/${encodeURIComponent(song.entry)}/restore`,
      'POST',
      `${binSongName(song)} is back in the library.`
    );
    // The library behind this page shows it without a reload
    if (back) window.dispatchEvent(new Event(LIBRARY_CHANGED_EVENT));
  };

  const removeForGood = (song: BinnedSong) =>
    void act(
      song.entry,
      `/api/admin/bin/${encodeURIComponent(song.entry)}`,
      'DELETE',
      `${binSongName(song)} is gone for good.`
    );

  const emptyBin = () => void act('all', '/api/admin/bin', 'DELETE', 'The bin is empty.');

  const kept = keepDaysWords(bin.keepDays);
  return (
    <Section id="bin" title="Deleted songs">
      {bin.songs.length === 0 ? (
        <p className={NOTE} data-testid="server-stats-bin-empty">
          {bin.keepDays > 0
            ? `Nothing here. A finished song that somebody deletes is kept for ${kept}, and can be put back from this page.`
            : 'The bin is switched off (BIN_KEEP_DAYS is 0), so a deleted song is gone at once.'}
        </p>
      ) : (
        <>
          <p className={NOTE}>
            {plural(bin.songs.length, 'deleted song')}, {sizeWords(bin.bytes)}.{' '}
            {bin.keepDays > 0
              ? `Each is kept for ${kept} and then removed for good.`
              : 'The bin is switched off now, so these are removed within minutes.'}{' '}
            If the disk runs out of room for a new song, the bin is emptied first.
          </p>
          <ul className="mt-2 divide-y divide-theme-border" data-testid="server-stats-bin-songs">
            {bin.songs.map((song) => (
              <li
                key={song.entry}
                data-bin-entry={song.entry}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
              >
                <div className="min-w-0 flex-1 basis-60">
                  <p className="break-words text-sm font-semibold text-theme-text">
                    {song.title || 'Untitled song'}
                    {song.artist ? (
                      <span className="font-normal text-theme-text-muted"> by {song.artist}</span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 break-words text-sm text-theme-text-muted">
                    {song.madeBy ? `Made by ${song.madeBy}. ` : ''}
                    Deleted{song.deletedBy ? ` by ${song.deletedBy}` : ''}{' '}
                    {momentWords(song.deletedAt)}. <span>{binTimeLeft(song.secondsLeft)} left</span>
                    , <span className="tabular-nums">{sizeWords(song.bytes)}</span>.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    loading={busy === song.entry}
                    loadingLabel="Working"
                    disabled={busy !== null}
                    aria-label={`Restore: ${song.title || 'untitled song'}`}
                    onClick={() => void restore(song)}
                  >
                    Restore
                  </Button>
                  <InlineConfirm
                    renderTrigger={({ ref, onClick }) => (
                      <Button
                        ref={ref}
                        variant="ghost"
                        disabled={busy !== null}
                        aria-label={`Delete for good: ${song.title || 'untitled song'}`}
                        onClick={onClick}
                      >
                        Delete for good
                      </Button>
                    )}
                    message={`Delete ${binSongName(song)} for good? It cannot be put back after this.`}
                    confirmLabel="Delete for good"
                    keepLabel="Keep it"
                    onConfirm={() => removeForGood(song)}
                  />
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-3">
            <InlineConfirm
              renderTrigger={({ ref, onClick }) => (
                <Button ref={ref} variant="ghost" disabled={busy !== null} onClick={onClick}>
                  Empty the bin
                </Button>
              )}
              message={`Delete ${plural(bin.songs.length, 'song')} for good? None can be put back after this.`}
              confirmLabel="Empty the bin"
              keepLabel="Keep them"
              onConfirm={emptyBin}
            />
          </div>
        </>
      )}
      {said && (
        <p
          role={said.ok ? 'status' : 'alert'}
          className={`mt-2 text-sm ${said.ok ? 'text-theme-text' : 'text-theme-danger'}`}
        >
          {said.words}
        </p>
      )}
    </Section>
  );
};

export default DeletedSongs;
