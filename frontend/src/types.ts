/**
 * Common TypeScript Domain Interfaces & Types
 *
 * Defines core data models for lyrics, word timings, project states,
 * visual themes, and toast notifications across the studio.
 *
 * A shape the backend defines as a model in backend/schemas.py is taken from the generated
 * API types (see apiSchema.ts) rather than written out here, so the two cannot drift apart.
 */

import type { ApiSchema, Sent } from './apiSchema';

export type WordTiming = ApiSchema<'WordTimingSchema'>;

type ApiLyricLine = ApiSchema<'LyricLineSchema'>;

export type SingerRole = NonNullable<ApiLyricLine['singer']>;

export type SyncDisplayMode = 'word' | 'line';

export interface BulkAssignOptions {
  mode: 'range' | 'alternating' | 'auto' | 'voice';
  startLineIndex?: number;
  endLineIndex?: number;
  singer?: SingerRole;
  pattern?: '1x1' | '2x2';
  startSinger?: SingerRole;
  pauseThreshold?: number;
  /** For `voice`: each line's part by line id, as the server told the voices apart. */
  parts?: Record<number, SingerRole>;
}

/** Names for the singer parts (`{ singer2: 'Miho' }`); a missing name keeps the default. */
export type PartNames = Partial<Record<SingerRole, string>>;

/** Whether the server told two voices apart on the vocal stem (GET …/voice-parts). */
export interface VoicePartsReport {
  detected: boolean;
  confidence: number;
  lines_singer2: number;
  reason: string;
  /** On a song's own report: false when its lines were left as they were, for the check-up
   * to offer the split. Missing on a song made when the studio assigned the parts itself. */
  applied?: boolean;
}

/** How a line's word timings were produced. */
export type AlignMethod = NonNullable<ApiLyricLine['align_method']>;

/** A lyric line as the server sends it: an id, text and words always, and no confidence,
 *  timing method, `added` mark or romanization unless one was set (LyricLineSchema leaves an
 *  unset one out rather than sending null). `added`: 'repeat' is one of the song's own lines,
 *  sung again where the lyric file left it out; 'heard' is words the lyrics never held,
 *  written as they were heard, so they may be misheard. */
export type LyricLine = Sent<ApiLyricLine, 'id' | 'text' | 'words'>;

export type LyricTiming = 'source_word' | 'source_line' | 'aligned' | 'none';

/** How a song's lines compare with what the cloud GPU heard sung. Only songs it listened to
 *  have one, and only where the two could be compared. */
export interface LyricsCheck {
  /** 0 to 1: the two shares below combined. */
  match: number;
  /** The share of the lyrics' words that was heard. */
  lyrics_heard: number;
  /** The share of the heard words the lyrics hold. */
  heard_in_lyrics: number;
  heard_words: number;
  language?: string | null;
  /** The lyrics look like another song's: almost none of their words was heard. */
  doubt: boolean;
  /** The lyrics look like another version's (live, radio edit, remix): they hold a long
   *  passage this recording does not sing, or it sings one they do not hold. Absent where the
   *  server could not tell (it did not know where the vocals are loud). */
  other_version?: boolean;
  /** The lines (indices into the song's lines when it was checked) nobody sings here. */
  unsung_lines?: number[];
  unsung_words?: number;
  /** Long passages sung here that the lyrics do not hold, in seconds. */
  extra_heard?: { start: number; end: number; words: number }[];
  extra_words?: number;
  /** How many listings the intake compared (1: only the one it had). */
  tried?: number;
  /** The listing the lookup chose, when the intake took another that matched better. */
  switched_from?: { source?: string | null; source_id?: number | string | null; match?: number };
}

/** How the server timed the lyrics (written by every alignment). */
export interface SyncReport {
  version: number;
  engine: 'ctc' | 'dsp';
  requested_engine?: 'auto' | 'ctc' | 'dsp';
  fallback_reason?: string | null;
  lyric_source?: string | null;
  source_timing?: 'word' | 'line' | 'none';
  global_offset?: { applied: number } | null;
  lines_total: number;
  lines_ctc?: number;
  lines_dsp?: number;
  lines_lrc?: number;
  lines_fallback?: number;
  /** Lines timed by hand that a re-alignment with `keep_manual` left as they were. */
  lines_manual?: number;
  /** The neural song pass that places every line in the whole song (null without it). */
  song_pass?: 'ok' | 'rejected' | 'skipped' | 'failed' | 'off' | null;
  song_pass_reason?: string | null;
  lines_anchored?: number;
  lines_relocated?: number;
  /** Runs of lines whose timing from the lyrics file moved by the same amount. */
  offset_segments?: { first_line: number; last_line: number; offset: number; anchors: number }[];
  low_confidence_lines?: number;
  mean_confidence?: number | null;
  /** Stretches of strong vocals on the stem, [start, end] in seconds. */
  vocal_regions?: [number, number][];
  /** Vocal stretches no line covered when the lyrics were aligned. */
  uncovered_vocals?: { start: number; end: number }[];
  /** Lines the server timed again after its first pass. */
  lines_retimed?: number;
  /** Lines the server added: the song's own lines where they are sung again, and words
   *  the lyrics never held, written as heard. */
  lines_added_repeats?: number;
  lines_added_heard?: number;
  lyrics_check?: LyricsCheck | null;
  elapsed_seconds?: number;
  aligned_at?: number;
}

export type SeparationPreset = 'fast' | 'balanced' | 'best';

/** How the song's stems were made (recorded by the server when separation runs). */
export interface SeparationInfo {
  preset: SeparationPreset | 'custom';
  engine?: 'demucs' | 'roformer' | 'stem_fission';
  models?: string[];
  label?: string;
  requested?: SeparationPreset | 'custom';
  fallback_reason?: string | null;
  elapsed_seconds?: number;
  separated_at?: number;
}

/** One separation preset as this server reports it (GET /api/capabilities). */
export interface SeparationPresetInfo {
  id: SeparationPreset;
  label: string;
  engine: 'demucs' | 'roformer' | 'stem_fission';
  models: string[];
  available: boolean;
  reason?: string | null;
  weights_cached?: boolean | null;
  /** Seconds of processing per second of audio, roughly: on CPU, or on the cloud GPU when
   * runs_on says so. */
  cpu_realtime_factor: number;
  gpu_recommended: boolean;
  /** "cloud-gpu" when the server hands this preset to a cloud GPU (SEPARATION_REMOTE). */
  runs_on?: 'cloud-gpu' | null;
}

export interface AlignmentCapabilities {
  requested: 'auto' | 'ctc' | 'dsp';
  effective: 'ctc' | 'dsp';
  ctc_available: boolean;
  reason?: string | null;
  weights_cached?: boolean;
  downloads_allowed?: boolean;
  license_note?: string;
}

/** Which of a song's vocals stay in the mix; a level that is not set follows the guide
 * vocal (the song keeps only the levels that are set). See utils/vocalLevels. */
export type VocalLevels = Sent<ApiSchema<'VocalLevels'>>;

/** A split of the vocal stem into parts: lead and backing vocals, or the male and the female
 * voice of the lead. */
export type VocalSplitKind = 'lead_backing' | 'male_female';

/** One vocal split as this server reports it (GET /api/capabilities). */
export interface VocalSplitCapability {
  id: VocalSplitKind;
  label: string;
  model: string;
  model_label?: string;
  available: boolean;
  reason?: string | null;
  weights_cached?: boolean | null;
  runs_on?: 'cloud-gpu' | null;
}

/** A video model song loops can be made with, as the server offers it. */
export interface SongLoopModel {
  id: string;
  /** What the studio calls it: "Best", "Fast". */
  name: string;
  /** The model's own name. */
  label: string;
  /** About how long a loop takes. */
  minutes: number;
  /** What to expect that the other choices do not have. */
  note?: string | null;
}

/** Whether this server can make song loops (GET /api/capabilities). */
export interface SongLoopCapability {
  available: boolean;
  reason?: string | null;
  /** Set when the server has a cloud GPU configured for loops, whether or not it is usable. */
  runs_on?: 'cloud-gpu' | null;
  /** The model a loop is made with when none is chosen. */
  model?: string;
  model_label?: string;
  /** The models to choose between; missing on servers from before the choice. */
  models?: SongLoopModel[];
  max_prompt_chars?: number;
}

/** What this server can run: separation presets, vocal splits, the lyric aligner and song
 *  loops. */
export interface StudioCapabilities {
  separation: {
    default: SeparationPreset;
    effective_default: SeparationPreset;
    downloads_allowed: boolean;
    presets: SeparationPresetInfo[];
    /** Missing on servers from before vocal splits. */
    vocal_parts?: VocalSplitCapability[];
  };
  alignment: AlignmentCapabilities;
  /** Missing on servers from before song loops. */
  song_loop?: SongLoopCapability;
  /** How many days a deleted song stays in the owner's bin; 0 when a delete is final.
   *  Missing on servers from before the bin. */
  bin_days?: number;
}

/** A server setting's value: a switch, whole minutes, one option, or some of the options. */
export type ServerSettingValue = boolean | number | string | string[];

export interface ServerSettingOption {
  id: string;
  label: string;
  note?: string;
}

/** One setting on the Server settings page (GET /api/admin/settings). */
export interface ServerSettingEntry {
  /** What the server does now. */
  value: ServerSettingValue;
  /** What its environment alone would make it: what Reset goes back to. */
  default: ServerSettingValue;
  /** Whether a value saved from the page is in force. */
  overridden: boolean;
  /** What a choice or a set may hold. */
  options?: ServerSettingOption[];
}

/** Every server setting by id, and whether the cloud can be asked at all. */
export interface ServerSettingsState {
  settings: Record<string, ServerSettingEntry>;
  cloud: { ready: boolean; reason?: string | null };
}

export type BackgroundJobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';

/** A re-separation running in the background while the song stays usable. */
export interface SeparationJob {
  id: string;
  status: BackgroundJobStatus;
  quality: SeparationPreset;
  label?: string;
  realign_lyrics?: boolean;
  redetect_chords?: boolean;
  /** Re-timing keeps the timing of lines timed by hand. */
  keep_manual?: boolean;
  progress: number;
  detail?: string;
  eta_seconds?: number | null;
  error?: string | null;
  warnings?: string[];
  created_at?: number;
  finished_at?: number | null;
  elapsed_seconds?: number;
}

/** How a song's vocal parts were made (recorded by the server when the split ran). */
export interface VocalSplitInfo {
  kind?: VocalSplitKind;
  label?: string;
  model?: string;
  model_label?: string;
  elapsed_seconds?: number;
  split_at?: number;
  /** The stem the male and female voices were split from. */
  source?: 'vocals' | 'lead';
}

/** The splits a song's vocals have: the parts of each can be mixed and downloaded. */
export type VocalSplits = Partial<Record<VocalSplitKind, VocalSplitInfo>>;

/** A vocal split running in the background while the song stays usable. */
export interface VocalSplitJob {
  id: string;
  status: BackgroundJobStatus;
  kind: VocalSplitKind;
  label?: string;
  progress: number;
  detail?: string;
  eta_seconds?: number | null;
  error?: string | null;
  created_at?: number;
  finished_at?: number | null;
  elapsed_seconds?: number;
}

/** A song's loop: the looping background video made from its lyrics. */
export interface SongLoop {
  /** The video, under /static/output. */
  url: string;
  /** The scene it shows, in words. */
  prompt: string;
  /** Whether the scene was written from the lyrics (or the title) or typed. */
  written_from?: 'lyrics' | 'title' | 'typed';
  model?: string;
  model_label?: string;
  seed?: number | null;
  width?: number;
  height?: number;
  duration?: number;
  created_at?: number;
}

/** A song loop being made in the background while the song stays usable. */
export interface SongLoopJob {
  id: string;
  status: BackgroundJobStatus;
  /** The scene as typed; null when it is written from the lyrics. */
  prompt?: string | null;
  model?: string;
  progress: number;
  detail?: string;
  eta_seconds?: number | null;
  error?: string | null;
  created_at?: number;
  finished_at?: number | null;
  elapsed_seconds?: number;
}

export type SyncJobMode = 'lrclib' | 'custom' | 'lines';

/** A lyric re-alignment running in the background (it may use the neural aligner). */
export interface SyncJob {
  id: string;
  status: BackgroundJobStatus;
  mode: SyncJobMode;
  progress: number;
  detail?: string;
  error?: string | null;
  engine?: 'ctc' | 'dsp';
  fallback_reason?: string | null;
  created_at?: number;
  finished_at?: number | null;
  elapsed_seconds?: number;
}

/** Result of re-timing one line (POST /api/project/:id/realign-line); nothing is saved. */
export interface RealignLineResult {
  status: 'ok' | 'not_found';
  line: LyricLine;
  engine: 'ctc' | 'dsp';
  elapsed: number;
  fallback_reason?: string | null;
  detail?: string | null;
  window: [number, number];
}

export interface ProjectState {
  id: string;
  /** The song's audio: a YouTube video id, or `<site>-<id>` for a SoundCloud, Bandcamp,
   * Vimeo or Internet Archive link; uploads have none. */
  track_id?: string;
  /** The link the song was made from, kept from the start; uploads have none. */
  url?: string;
  /** A Spotify, Apple Music, TIDAL or Deezer song: what the service said and the YouTube upload it
   * was matched to. */
  song_match?: {
    site: string;
    title: string;
    artist: string;
    duration?: number | null;
    youtube_id?: string;
    youtube_title?: string;
    youtube_url?: string;
  };
  /** A whole album that was pasted or uploaded (status `album`): its songs are picked from it,
   * each becoming a song of its own. The full list is GET /api/project/{id}/album. */
  album?: {
    kind: 'link' | 'upload';
    title: string;
    artist: string;
    duration: number;
    source: AlbumSource;
    tracks: AlbumTrack[];
  };
  /** A song picked from an album: which album and which of its songs. */
  album_track?: {
    album_id: string;
    album_title?: string | null;
    number: number;
    start: number;
    end: number;
  };
  /** A card-sized entry from GET /api/projects?summary=1: no lines, chords or media URLs.
   * The song is fetched in full (GET /api/project/{id}) before it is opened. */
  summary?: boolean;
  /** In a library summary only: what the lyric check found wrong with the song's lyrics
   * (lyrics of another song, or of another version of it). Absent when nothing was. */
  lyrics_flag?: 'other_song' | 'other_version';
  /** Set when a karaoke request (a bot or a hotkey) started the song. */
  created_via?: string;
  status:
    | 'queued'
    | 'processing'
    | 'downloading'
    | 'separating'
    | 'fetching_lyrics'
    | 'aligning'
    | 'mixing'
    | 'ready'
    | 'album'
    | 'error'
    | 'cancelled';
  progress: number;
  status_detail?: string;
  eta_seconds?: number;
  elapsed_seconds?: number;
  heartbeat?: number;
  title?: string;
  artist?: string;
  duration?: number;
  audio_url?: string;
  vocals_url?: string;
  instrumental_url?: string;
  master_audio_url?: string;
  thumbnail_url?: string;
  lines: LyricLine[];
  lyric_source?: string;
  /** The LRCLIB listing the lyrics came from, when known. */
  lyric_source_id?: number | string | null;
  /** The lyric sites that did not answer when the song's lyrics were looked for: the
   * song may well have lyrics. Absent once a lookup was answered. */
  lyrics_unanswered?: string[];
  /** Set when somebody marked the lyrics as right: a fingerprint of their words
   * (`utils/lyricsReview`). The lyric check's warning stays off while it matches. */
  lyrics_reviewed?: string | null;
  /** The revision of the saved lyrics. A save carries the revision it was made from. */
  lyrics_rev?: number;
  /** The revision of the saved chords. A save carries the revision it was made from. */
  chords_rev?: number;
  /** Whether the singing was written down, so the words as heard can replace a wrong listing. */
  heard_lyrics?: boolean;
  /** Whether two voices were told apart when the song was processed. */
  voice_parts?: VoicePartsReport | null;
  /** Names given to the singer parts, shown on the stage instead of "Singer 1" and so on. */
  part_names?: PartNames | null;
  is_synced?: boolean;
  semitones: number;
  guide_volume: number;
  /** Which vocal parts and singers stay in the mix, beyond the guide level. */
  vocal_levels?: VocalLevels | null;
  /** The lines moved under a mix that follows them: the mix must be asked for again. */
  master_stale?: boolean;
  vocal_range?: VocalRangeData;
  chords?: ChordSegment[];
  /** The key somebody set by hand, which wins over the one the chords are in. */
  chosen_key?: string | null;
  created_by?: string;
  created_at?: number;
  /** The nicknames of the people who keep this song among their favourites. */
  favorited_by?: string[];
  error?: string;
  render_status?: 'idle' | 'queued' | 'rendering' | 'completed' | 'error';
  render_progress?: number;
  render_detail?: string;
  render_eta_seconds?: number;
  render_elapsed_seconds?: number;
  render_heartbeat?: number;
  render_error?: string;
  /** The latest rendered video, in whichever format it was rendered. */
  video_url?: string;
  /** The latest video of each format; a render replaces only its own format's file. */
  videos_by_aspect?: Partial<Record<'16:9' | '9:16', string>>;
  separation_quality?: SeparationPreset;
  separation?: SeparationInfo | null;
  sync_report?: SyncReport | null;
  lyric_timing?: LyricTiming;
  separation_job?: SeparationJob | null;
  sync_job?: SyncJob | null;
  vocal_split_job?: VocalSplitJob | null;
  /** The parts the song's vocals have been split into, if any. */
  vocal_splits?: VocalSplits | null;
  song_loop_job?: SongLoopJob | null;
  /** The song's loop, if one was made. */
  song_loop?: SongLoop | null;
  youtube_package?: {
    title: string;
    description: string;
    tags: string[];
    key_note: string;
    lyrics: string;
    privacy_status: string;
  };
}

/** Where an album's song list came from: the recording's chapters, a music catalog's track
 * list (each start checked against the audio), the pauses between songs, or nowhere. */
export type AlbumSource = 'chapters' | 'catalog' | 'pauses' | 'none';

/** One song of an album, in seconds from the start of the album's recording. */
export interface AlbumTrack {
  number: number;
  title: string;
  start: number;
  end: number;
  /** The song's own artist on a compilation; empty when it is the album's. */
  artist?: string;
  /** False for a stand-in name ("Track 3") that has to be replaced to find the lyrics. */
  named: boolean;
  /** The song made from this track, when there is one. */
  project_id?: string | null;
  project_status?: string | null;
}

/** GET /api/project/{id}/album: an album's songs and the songs made from them. */
export interface AlbumListing {
  id: string;
  kind: 'link' | 'upload';
  url?: string | null;
  title: string;
  artist: string;
  duration: number;
  source: AlbumSource;
  catalog?: { site: string; title: string; artist: string; link: string } | null;
  thumbnail_url?: string | null;
  separation_quality?: SeparationPreset | null;
  /** Whether the whole recording may be made into one song (its length is within the server's
   * limit for one song). */
  whole_allowed: boolean;
  tracks: AlbumTrack[];
}

/** POST /api/project/{id}/album/songs: each picked song's project. */
export interface AlbumSongsStarted {
  projects: Array<{ project_id: string; number: number; status: string }>;
}

export interface LyricCandidate {
  id?: number | string;
  track_name: string;
  artist_name: string;
  album_name?: string;
  duration?: number;
  instrumental?: boolean;
  plain_lyrics?: string;
  synced_lyrics?: string;
  /** Signs of a sloppy transcription, from the server's lyric_quality. */
  quality_flags?: LyricQualityFlag[];
  /** The listing the song's lyrics came from. */
  in_use?: boolean;
}

export type LyricQualityFlag =
  'all_caps' | 'long_lines' | 'repeat_markers' | 'annotations' | 'crammed_tail';

/** A YouTube upload from POST /api/search. */
export interface SearchResult {
  id: string;
  title: string;
  artist: string;
  duration?: number | null;
  /** What POST /api/process starts the song with. */
  url: string;
  thumbnail?: string | null;
  /** Set when the song is already in the library (ready or being made). */
  project_id?: string | null;
  project_status?: string | null;
}

/** A song from POST /api/search/songs: one recording, from the music catalogs. */
export interface SongSearchResult extends SearchResult {
  album?: string;
  year?: number | null;
  /** A 30-second audio clip to check it is the right recording. */
  preview?: string | null;
  explicit?: boolean;
  /** What kind of recording the title says it is: "live", "remix", "remaster"… */
  versions?: string[];
}

export interface SongSearchResponse {
  results: SongSearchResult[];
  /** The respelled query that was searched as well, when the typed one looked misspelled. */
  corrected?: string | null;
  /** The catalogs that answered; empty when none is configured or reachable. */
  sources?: string[];
}

/** A song offered to start with (GET /api/search/picks). With an empty `url` and no
 * `project_id` it is known by title and artist alone: it is searched for, not started. */
export interface SongPick extends SongSearchResult {
  /** A song for two voices. */
  duet?: boolean;
}

/** A library song among the picks: made here by somebody else, so it opens at once. */
export interface ReadySongPick {
  id: string;
  title: string;
  artist?: string | null;
  duration?: number | null;
  thumbnail_url?: string | null;
  created_by?: string | null;
  project_id: string;
  project_status: string;
}

export interface SongPicksResponse {
  ready?: ReadySongPick[];
  /** A page of the studio's list of songs everybody knows, in the day's order. */
  standards?: SongPick[];
  page?: number;
  pages?: number;
  /** Deezer's chart; empty when Deezer is not asked or did not answer. */
  popular?: SongPick[];
}

export type ToastType = 'success' | 'error' | 'warning' | 'info';

/** A button on a toast: clicking it runs `onClick`, then dismisses the toast. */
export interface ToastAction {
  label: string;
  onClick: () => void;
  /** Runs when the toast leaves with its button not pressed: its time ran out, it was
   *  closed, or the code took it down. What an Undo holds back is done here, so the Undo
   *  is good for exactly as long as it is offered. */
  onExpire?: () => void;
}

export interface Toast {
  id: string;
  message: string;
  type: ToastType;
  duration?: number; // Duration in ms (4000 when not given); 0 keeps the toast until dismissed
  createdAt: number;
  action?: ToastAction;
}

// ==========================================
// Vocal Range & Smart Key Recommender Types
// ==========================================

/** `GET /api/project/{id}/melody`: the pitch the song's singer holds over time. */
export type MelodyData = ApiSchema<'MelodyResponse'>;

/** `POST /api/project/{id}/practice-vocal`: where the song's vocals alone are served. */
export type PracticeVocalResponse = ApiSchema<'PracticeVocalResponse'>;

/** GET /api/youtube/status: whether YouTube downloads and searches fail here now. */
export type YouTubeStatus = ApiSchema<'YouTubeStatus'>;

/** GET /api/whats-new: release notes from CHANGELOG.md, newest first. */
export type WhatsNewNotes = ApiSchema<'WhatsNewNotes'>;
export type WhatsNewRelease = ApiSchema<'WhatsNewRelease'>;

export type VoicePreset = 'Bass' | 'Baritone' | 'Tenor' | 'Alto' | 'Mezzo-Soprano' | 'Soprano';

export type VocalRangeData = ApiSchema<'VocalRangeData'>;

/** The studio's own key suggestion for a voice (utils/vocalRange), worked out in the browser. */
export interface KeyRecommendation {
  recommended_semitones: number; // Integer in [-12, +12]
  projected_key: string; // e.g., "B Minor"
  projected_low_note: string; // e.g., "B2"
  projected_high_note: string; // e.g., "D4"
  cost: number; // Objective function score
  is_in_range?: boolean; // True if all song notes fit within target bounds
}

// ==========================================
// Harmonic Chords & Live Chord Bar Types
// ==========================================

export type ChordSegment = ApiSchema<'ChordSegmentSchema'>;

// ==========================================
// Studio Workspace Navigation Types
// ==========================================

export type StudioWorkspaceTab = 'stage' | 'timeline' | 'mix';
