/**
 * Track intake: starts processing for a song link (YouTube, SoundCloud, Bandcamp, Vimeo,
 * Internet Archive; Spotify, Apple Music, TIDAL and Deezer songs are found on YouTube), a YouTube
 * search pick or an uploaded audio file
 * and hands the queued project to the app. Remembers the stem separation quality the user
 * picked (none means the server's default).
 */

import React, { useCallback, useEffect, useState } from 'react';
import { AlbumSongsStarted, ProjectState, SeparationPreset } from '../types';
import { apiFetch, readApiError } from '../api';
import { useToast } from './useToast';
import { SEPARATION_PRESET_ORDER, offeredPresets } from '../utils/quality';
import { loadCapabilities } from './useCapabilities';
import { watchSong } from '../utils/readyNotice';
import { noteSongStarted } from '../utils/achievementLog';
import type { RequestBody } from '../apiSchema';

export const SEPARATION_QUALITY_STORAGE_KEY = 'karaoke_separation_quality';

function readStoredQuality(): SeparationPreset | null {
  try {
    const stored = localStorage.getItem(SEPARATION_QUALITY_STORAGE_KEY);
    return SEPARATION_PRESET_ORDER.find((preset) => preset === stored) ?? null;
  } catch {
    return null;
  }
}

/** The quality to ask the server for: the pick, unless the server has stopped offering that
 * preset (it would refuse the song), in which case its default applies. */
async function offeredQuality(
  quality: SeparationPreset | null | undefined
): Promise<SeparationPreset | null> {
  if (!quality) return null;
  const capabilities = await loadCapabilities();
  return offeredPresets(capabilities?.separation).includes(quality) ? quality : null;
}

/** What a song is called where the asker knows it: a song picked from the search. */
export interface SongName {
  title?: string | null;
  artist?: string | null;
}

/** The failed or cancelled song being started again: it keeps its owner, quality and name. */
export type SongAgain = Pick<ProjectState, 'created_by' | 'separation_quality'> &
  Partial<Pick<ProjectState, 'id' | 'title' | 'artist'>>;

/** A retry the server refused, for the failed screen of that song to say. */
export interface RetryRefused {
  /** The song that was to start again; undefined when the caller named none. */
  id?: string;
  reason: string;
}

export interface UseTrackIntakeOptions {
  currentUser: string;
  setProject: React.Dispatch<React.SetStateAction<ProjectState | null>>;
}

export function useTrackIntake({ currentUser, setProject }: UseTrackIntakeOptions) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  // Why the last retry of a failed song was refused; said on that song's screen
  const [retryRefused, setRetryRefused] = useState<RetryRefused | null>(null);
  const [separationQuality, setSeparationQualityState] = useState<SeparationPreset | null>(
    readStoredQuality
  );

  // A remembered pick the server no longer offers is forgotten, so the intake shows and
  // sends the server's default instead
  useEffect(() => {
    if (!separationQuality) return;
    let active = true;
    void offeredQuality(separationQuality).then((offered) => {
      if (!active || offered) return;
      setSeparationQualityState(null);
      try {
        localStorage.removeItem(SEPARATION_QUALITY_STORAGE_KEY);
      } catch {
        // Nothing was remembered
      }
    });
    return () => {
      active = false;
    };
  }, [separationQuality]);

  const setSeparationQuality = useCallback((preset: SeparationPreset) => {
    setSeparationQualityState(preset);
    try {
      localStorage.setItem(SEPARATION_QUALITY_STORAGE_KEY, preset);
    } catch {
      // The choice still applies to this session
    }
  }, []);

  // Start processing a new track
  // `again`: the failed or cancelled song being started again, which keeps its owner and
  // its quality rather than taking this browser's, and the lyrics pasted for it the first
  // time (the server kept them; `retry` asks for them)
  // Answers why the song could not be started, or null when it was. A song started from the
  // home screen has its reason said there, under the box the link was typed in (the server
  // refuses an album, a playlist or a live stream with a few sentences on what to do, which
  // a notice showed for eight seconds in a corner). A song started again from its failed
  // screen has its reason kept as `retryRefused`, which that screen says under its buttons.
  // `picked`: the title and artist of a song picked from a list, sent with the start so
  // the song has its name before its download says one.
  const handleSelectTrack = async (
    urlOrId: string,
    customLyrics?: string,
    again?: SongAgain,
    picked?: SongName
  ): Promise<string | null> => {
    setLoading(true);
    setRetryRefused(null);
    try {
      const quality = await offeredQuality(again?.separation_quality || separationQuality);
      const title = picked?.title?.trim();
      const artist = picked?.artist?.trim();
      const res = await apiFetch('/api/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url_or_id: urlOrId,
          custom_lyrics: customLyrics,
          created_by: again?.created_by || currentUser || 'Friend',
          ...(quality ? { separation_quality: quality } : {}),
          ...(again ? { retry: true } : {}),
          ...(title ? { title } : {}),
          ...(artist ? { artist } : {}),
        } satisfies RequestBody<'/api/process', 'post'>),
      });
      if (!res.ok) {
        // The server's detail says why, such as a disk that is almost full (507)
        throw new Error(await readApiError(res, 'Failed to initiate processing'));
      }
      const data = await res.json();
      // This browser's own song (a retry is of a song somebody already started)
      if (!again) noteSongStarted(data.project_id);
      setProject({
        id: data.project_id,
        status: 'queued',
        progress: 5,
        lines: [],
        semitones: 0,
        guide_volume: 0,
        // The link names a song that has no title yet
        ...(/^https?:\/\//i.test(urlOrId) ? { url: urlOrId } : {}),
        // Named at once, before the first poll answers: by the pick, or as the song
        // started again was (the server keeps that name too)
        ...(title || again?.title ? { title: title || again?.title } : {}),
        ...(artist || again?.artist ? { artist: artist || again?.artist } : {}),
      });
      return null;
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : 'Error processing track';
      if (again) setRetryRefused({ id: again.id, reason });
      return reason;
    } finally {
      setLoading(false);
    }
  };

  // Start processing an uploaded local audio track
  const handleUploadTrack = async (params: {
    file: File;
    title?: string;
    artist?: string;
    customLyrics?: string;
    createdBy?: string;
  }) => {
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('file', params.file);
      if (params.title) formData.append('title', params.title);
      if (params.artist) formData.append('artist', params.artist);
      if (params.customLyrics) formData.append('custom_lyrics', params.customLyrics);
      formData.append('created_by', params.createdBy || currentUser || 'Friend');
      const quality = await offeredQuality(separationQuality);
      if (quality) formData.append('separation_quality', quality);

      const res = await apiFetch('/api/upload-track', {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        throw new Error(await readApiError(res, 'Failed to upload audio track'));
      }
      const data = await res.json();
      noteSongStarted(data.project_id);
      setProject({
        id: data.project_id,
        status: 'queued',
        progress: 5,
        lines: [],
        semitones: 0,
        guide_volume: 0,
      });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error uploading audio track');
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const queuedProject = (id: string): ProjectState => ({
    id,
    status: 'queued',
    progress: 5,
    lines: [],
    semitones: 0,
    guide_volume: 0,
  });

  // Start a failed or cancelled song from an uploaded file again, from the file the server
  // kept. `quality`: another stem preset for this try (Fast, after a failed separation).
  // A refusal (the file is gone, a full disk) is said on the song's screen
  const handleRetryUpload = async (
    song: Pick<ProjectState, 'id' | 'title' | 'artist'>,
    quality?: SeparationPreset
  ): Promise<boolean> => {
    setLoading(true);
    setRetryRefused(null);
    try {
      const offered = quality ? await offeredQuality(quality) : null;
      const res = await apiFetch(`/api/project/${encodeURIComponent(song.id)}/retry-upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          (offered ? { separation_quality: offered } : {}) satisfies RequestBody<
            '/api/project/{project_id}/retry-upload',
            'post'
          >
        ),
      });
      if (!res.ok) throw new Error(await readApiError(res, 'Could not start the song again'));
      setProject({
        ...queuedProject(song.id),
        ...(song.title ? { title: song.title } : {}),
        ...(song.artist ? { artist: song.artist } : {}),
      });
      return true;
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : 'Could not start the song again';
      setRetryRefused({ id: song.id, reason });
      return false;
    } finally {
      setLoading(false);
    }
  };

  // Make songs picked from a whole album; the first one opens, the others queue behind it
  // and show in the library. `again`: a failed album song started again keeps its quality
  const handleAlbumSongs = async (
    albumId: string,
    songs: Array<{ number: number; title?: string }>,
    artist?: string,
    again?: SongAgain
  ): Promise<AlbumSongsStarted | null> => {
    setLoading(true);
    setRetryRefused(null);
    try {
      const quality = await offeredQuality(again?.separation_quality || separationQuality);
      const res = await apiFetch(`/api/project/${encodeURIComponent(albumId)}/album/songs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          songs,
          ...(artist ? { artist } : {}),
          created_by: again?.created_by || currentUser || 'Friend',
          ...(quality ? { separation_quality: quality } : {}),
        } satisfies RequestBody<'/api/project/{project_id}/album/songs', 'post'>),
      });
      if (!res.ok) throw new Error(await readApiError(res, 'Could not start the songs'));
      const data: AlbumSongsStarted = await res.json();
      // Each is announced when it is ready, not only the one that opens
      data.projects.forEach((song) => {
        watchSong(song.project_id);
        if (!again) noteSongStarted(song.project_id);
      });
      const first = data.projects[0];
      if (first) {
        setProject({
          ...queuedProject(first.project_id),
          status: first.status as ProjectState['status'],
        });
        if (data.projects.length > 1) {
          toast.info(
            `${data.projects.length} songs are on their way. The others are in your library.`
          );
        }
      }
      return data;
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : 'Could not start the songs';
      // A failed album song started again is refused on its own screen; the picker, which
      // has no such place, keeps the notice
      if (again) setRetryRefused({ id: again.id, reason });
      else toast.error(reason);
      return null;
    } finally {
      setLoading(false);
    }
  };

  // Make a whole album recording one song after all
  const handleAlbumWhole = async (albumId: string): Promise<boolean> => {
    setLoading(true);
    try {
      const quality = await offeredQuality(separationQuality);
      const res = await apiFetch(`/api/project/${encodeURIComponent(albumId)}/album/whole`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          quality
            ? { separation_quality: quality }
            : ({} satisfies RequestBody<'/api/project/{project_id}/album/whole', 'post'>)
        ),
      });
      if (!res.ok) throw new Error(await readApiError(res, 'Could not start the song'));
      const data = await res.json();
      setProject(queuedProject(data.project_id));
      return true;
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not start the song');
      return false;
    } finally {
      setLoading(false);
    }
  };

  return {
    loading,
    retryRefused,
    handleSelectTrack,
    handleAlbumSongs,
    handleAlbumWhole,
    handleUploadTrack,
    handleRetryUpload,
    separationQuality,
    setSeparationQuality,
  };
}
