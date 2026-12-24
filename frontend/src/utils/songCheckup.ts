/**
 * Song check-up: what looks off about the open song and which tool fixes it, read from what
 * the server already stored (the lines' confidence, the sync report, the stems' record, the
 * background jobs). The studio's header, the first-song card and the check-up dialog show
 * the rows; each row's action is a `GuideAction`.
 */

import type { LyricsCheck, ProjectState, SeparationPreset } from '../types';
import type { GuideAction } from './guideActions';
import { formatTime } from './format';
import { siteName } from './mediaLinks';
import { PRESET_NAMES, stemsLabel } from './quality';
import { fallbackInWords } from './stemsFallback';
import { getLyricSyncFidelity } from './syncStatus';
import { LOW_CONFIDENCE_THRESHOLD, reviewLines } from './timelineReview';
import { lyricsMarkedRight } from './lyricsReview';
import { uncoveredVocals } from './uncoveredVocals';
import { isActiveJobStatus } from './jobs';

/** `fix`: something is likely wrong. `tip`: it works, and could be better. `ok`: fine. */
export type CheckupLevel = 'fix' | 'tip' | 'ok';

export interface CheckupRow {
  id: string;
  level: CheckupLevel;
  title: string;
  detail: string;
  action?: GuideAction;
  /** The action button's text, when the action's usual label would not say enough. */
  actionLabel?: string;
  /** A second button for doubted lyrics: `mark` says they are right (the warning stays off
   * until their words change), `unmark` takes that back. See utils/lyricsReview. */
  lyricsReview?: 'mark' | 'unmark';
}

export interface CheckupOptions {
  /** Whether this server can run a better stem preset than the song's. Unknown when left out
   * (the server has not said yet): a Fast song still gets the tip. */
  betterStemsAvailable?: boolean;
}

const LEVEL_ORDER: Record<CheckupLevel, number> = { fix: 0, tip: 1, ok: 2 };
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const jobFailure = (job: { detail?: string; error?: string | null }, fallback: string) =>
  [job.detail || fallback, job.error ? `(${job.error})` : ''].filter(Boolean).join(' ');

/** At least this share of the lyrics' words heard in the singing counts as a match. */
const HEARD_MATCH = 0.5;

/** What the fine row says of lyrics the cloud GPU compared with the singing. */
function heardNote(check: LyricsCheck | null | undefined, writtenByEar: boolean): string | null {
  if (!check || check.doubt || check.other_version || writtenByEar) return null;
  if (check.lyrics_heard < HEARD_MATCH) return null;
  return check.switched_from
    ? `chosen among ${check.tried ?? 2} listings by what is sung`
    : 'the words match what is sung';
}

/** What the row for lyrics of another version says it found. */
function otherVersionDetail(check: LyricsCheck, lineCount: number): string {
  const unsung = (check.unsung_lines ?? []).filter((i) => i >= 0 && i < lineCount);
  const extra = check.extra_heard ?? [];
  const found: string[] = [];
  if (unsung.length > 0) {
    const first = Math.min(...unsung) + 1;
    found.push(
      unsung.length === 1
        ? `line ${first} is not sung in this recording`
        : `${unsung.length} lines from line ${first} on are not sung in this recording`
    );
  }
  if (extra.length > 0) {
    found.push(
      extra.length === 1
        ? `a passage sung at ${formatTime(extra[0].start)} is not in them`
        : `${extra.length} sung passages are not in them, the first at ${formatTime(extra[0].start)}`
    );
  }
  const said = found.join(', and ');
  const lead = said ? `${said.charAt(0).toUpperCase()}${said.slice(1)}. ` : '';
  return `${lead}A live take, a radio edit and a remix often have other words: try another listing, or paste the lyrics of this version.`;
}

function lyricRows(project: ProjectState): CheckupRow[] {
  const lines = project.lines ?? [];
  const report = project.sync_report;
  const job = project.sync_job;
  const rows: CheckupRow[] = [];

  if (job && isActiveJobStatus(job.status)) {
    rows.push({
      id: 'sync-running',
      level: 'tip',
      title: `The lyrics are being re-timed (${Math.round(job.progress)}%)`,
      detail: 'The song stays playable. The new timing loads when it is ready.',
    });
  } else if (job?.status === 'error') {
    rows.push({
      id: 'sync-failed',
      level: 'fix',
      title: 'The last re-timing did not finish',
      detail: jobFailure(job, 'The lyrics keep their previous timing.'),
      action: 'realign-all',
      actionLabel: 'Re-time the lyrics again',
    });
  }

  // The sites that list lyrics did not answer when this song was made: not a song without any
  const sitesSilent = (project.lyrics_unanswered ?? []).length > 0;

  if (lines.length === 0 && sitesSilent) {
    rows.push({
      id: 'lyrics-sites-silent',
      level: 'fix',
      title: 'The lyric sites did not answer when this song was made',
      detail:
        'So the song may well have lyrics. Search for them again: it takes a few seconds once the sites are back. Or paste the lyrics, and the studio times them to the singing.',
      action: 'find-lyrics',
      actionLabel: 'Search for the lyrics again',
    });
    return rows;
  }

  if (lines.length === 0) {
    rows.push({
      id: 'no-lyrics',
      level: 'fix',
      title: 'No lyrics were found for this song',
      detail:
        project.lyric_source === 'none'
          ? 'No lyrics listing matched its title and artist. Search under another spelling, or paste the lyrics: the studio times them to the singing.'
          : 'Search for the lyrics or paste them: the studio times them to the singing.',
      action: 'find-lyrics',
    });
    return rows;
  }

  const timed = lines.some((l) => (l.start_time || 0) > 0 || (l.end_time || 0) > 0);
  if (!timed) {
    rows.push({
      id: 'untimed-lyrics',
      level: 'fix',
      title: 'The lyrics have no timing yet',
      detail: 'The words are there, but nothing says when each is sung.',
      action: 'realign-all',
      actionLabel: 'Time the lyrics',
    });
    return rows;
  }

  // What the cloud GPU heard sung, where it listened: the surest sign of wrong lyrics
  const check = report?.lyrics_check;
  const writtenByEar = project.lyric_source === 'heard';
  // Somebody listened and marked them as right: the warning stays off until the words change
  const markedRight = lyricsMarkedRight(project);
  const doubted = (Boolean(check?.doubt) || Boolean(check?.other_version)) && !writtenByEar;
  const inDoubt = Boolean(check?.doubt) && !writtenByEar && !markedRight;
  if (inDoubt && check) {
    rows.push({
      id: 'lyrics-in-doubt',
      level: 'fix',
      title: 'These lyrics may belong to another song',
      detail: `Only ${Math.round(check.lyrics_heard * 100)}% of their words were heard in the singing. Try another listing, or paste the right lyrics.`,
      action: project.heard_lyrics ? 'heard-lyrics' : 'find-lyrics',
      actionLabel: project.heard_lyrics ? 'Use the words as heard' : 'Try other lyrics',
      lyricsReview: 'mark',
    });
  }

  const otherVersion = Boolean(check?.other_version) && !inDoubt && !writtenByEar && !markedRight;
  if (otherVersion && check) {
    rows.push({
      id: 'lyrics-other-version',
      level: 'fix',
      title: 'These lyrics may be from another version of the song',
      detail: otherVersionDetail(check, lines.length),
      action: project.heard_lyrics ? 'heard-lyrics' : 'find-lyrics',
      actionLabel: project.heard_lyrics ? 'Use the words as heard' : 'Try other lyrics',
      lyricsReview: 'mark',
    });
  }

  if (doubted && markedRight) {
    rows.push({
      id: 'lyrics-marked-right',
      level: 'ok',
      title: 'You marked these lyrics as right',
      detail:
        'The lyric check doubted them. Its warning stays off until the words change, and comes back if they do.',
      lyricsReview: 'unmark',
    });
  }

  const mean = report?.mean_confidence;
  // Lyrics in doubt, or of another version, already say to try other lyrics, and lyrics
  // marked as right are not to be swapped
  if (
    !inDoubt &&
    !otherVersion &&
    !markedRight &&
    typeof mean === 'number' &&
    Number.isFinite(mean) &&
    mean < LOW_CONFIDENCE_THRESHOLD
  ) {
    rows.push({
      id: 'shaky-timing',
      level: 'fix',
      title: 'The timing looks unreliable across the song',
      detail: `Average confidence is ${Math.round(mean * 100)}%. The lyrics may belong to another version of the song (live, remix, radio edit). Try another listing before fixing lines one by one.`,
      action: 'find-lyrics',
      actionLabel: 'Try other lyrics',
    });
  }

  const lineReview = reviewLines(lines);
  const flagged = lineReview.issues.size;
  if (flagged > 0) {
    rows.push({
      id: 'review-lines',
      level: 'fix',
      title: `${plural(flagged, 'line', 'lines')} may be out of time`,
      detail:
        'They are marked in the timeline. Open a line’s menu and choose “Re-align this line”, or nudge it by hand. If a line is fine as it is, choose “Looks right” under it.',
      action: 'review-lines',
    });
  }

  const uncovered = uncoveredVocals(report?.vocal_regions, lines);
  if (uncovered.length > 0) {
    rows.push({
      id: 'uncovered-vocals',
      level: 'fix',
      title: `${plural(uncovered.length, 'sung part has', 'sung parts have')} no lyrics`,
      detail: `The first is at ${formatTime(uncovered[0].start)}. It is often a chorus the lyrics wrote down once. Listen, then add the missing lines in the timeline.`,
      action: 'uncovered-vocals',
      actionLabel: uncovered.length === 1 ? 'Go to it' : 'Go to the first one',
    });
  }

  // Heard when the song was made and left alone: one singer with a much higher chorus
  // sounds the same, so the split is offered, never applied by itself
  const voices = project.voice_parts;
  const oneSinger = lines.every((l) => (l.singer ?? 'singer1') === 'singer1');
  if (voices?.detected && voices.applied === false && oneSinger) {
    rows.push({
      id: 'two-voices',
      level: 'tip',
      title: 'Two voices seem to take turns in this song',
      detail:
        'Some lines sounded like a second singer when the song was made. If it is a duet, give those lines to Singer 2: each part gets its own colour and name on the stage and in the video. If one person sings it all, leave it as it is.',
      action: 'parts-by-voice',
    });
  }

  if (writtenByEar) {
    rows.push({
      id: 'lyrics-by-ear',
      level: 'tip',
      title: 'The lyrics were written down from the singing',
      detail: sitesSilent
        ? 'The lyric sites did not answer when this song was made, so the words are as they were heard. The song may well have lyrics: search for them again, or read these through and correct them in the timeline.'
        : 'No lyrics listing was found for this song, so the words are as they were heard. Read them through and correct them in the timeline, or search under another spelling.',
      action: 'find-lyrics',
      actionLabel: sitesSilent ? 'Search for the lyrics again' : 'Search for the lyrics',
    });
  } else {
    const heardLines = lineReview.heard.size;
    if (heardLines > 0) {
      rows.push({
        id: 'heard-lines',
        level: 'tip',
        title: `${plural(heardLines, 'line was', 'lines were')} written as heard`,
        detail:
          'They are sung but the lyrics left them out. The timeline marks them “Heard, check the words”: read them and correct what was misheard, or choose “Looks right” under a line that is fine.',
      });
    }
  }

  if (report?.engine === 'dsp' && report.fallback_reason) {
    rows.push({
      id: 'basic-aligner',
      level: 'tip',
      title: 'The words were timed by the basic aligner',
      detail: `The more accurate neural aligner was not available (${report.fallback_reason}), so more lines may need a touch-up.`,
    });
  }

  if (!rows.some((row) => row.level === 'fix')) {
    const sync = getLyricSyncFidelity(project);
    rows.push({
      id: 'lyrics-ok',
      level: 'ok',
      title: 'Lyrics and timing look good',
      detail: [
        sync.label === 'Line Synced' ? 'Timed line by line' : 'Timed word by word',
        sync.quality !== null ? `${sync.quality}% average confidence` : null,
        heardNote(check, writtenByEar),
      ]
        .filter(Boolean)
        .join(', '),
    });
  }
  return rows;
}

const presetName = (preset?: SeparationPreset | 'custom' | null) =>
  preset && preset !== 'custom' ? PRESET_NAMES[preset] : null;

function stemRows(project: ProjectState, options: CheckupOptions): CheckupRow[] {
  const separation = project.separation;
  const job = project.separation_job;
  const rows: CheckupRow[] = [];
  // Songs from before stem presets existed were all made with Fast
  const preset = separation?.preset ?? 'fast';

  if (job && isActiveJobStatus(job.status)) {
    rows.push({
      id: 'stems-running',
      level: 'tip',
      title: `The stems are being re-made (${Math.round(job.progress)}%)`,
      detail: 'The song plays on its current stems until the new ones are ready.',
    });
    return rows;
  }
  if (job?.status === 'error') {
    rows.push({
      id: 'stems-failed',
      level: 'fix',
      title: 'Re-making the stems did not finish',
      detail: jobFailure(job, 'The song keeps its previous stems.'),
      action: 'improve-stems',
      actionLabel: 'Try re-making the stems',
    });
  }

  const reason = separation?.fallback_reason;
  if (reason) {
    const made = presetName(preset) ?? stemsLabel(separation);
    const asked = presetName(separation?.requested);
    rows.push({
      id: 'stems-fell-back',
      level: 'fix',
      title:
        asked && asked !== made
          ? `The stems are ${made} quality, not the ${asked} you asked for`
          : `The stems fell back to ${made} quality`,
      detail: fallbackInWords(reason, asked && asked !== made ? asked : null),
      action: 'improve-stems',
      actionLabel: 'Make the stems again',
    });
  } else if (preset === 'fast' && options.betterStemsAvailable !== false) {
    rows.push({
      id: 'stems-fast',
      level: 'tip',
      title: 'The stems are Fast quality',
      detail:
        'Fast can leave a little of the singer in the backing track. Balanced and Best are cleaner and take longer.',
      action: 'improve-stems',
    });
  }

  if (rows.length === 0) {
    rows.push({
      id: 'stems-ok',
      level: 'ok',
      title: 'The stems look good',
      detail: stemsLabel(separation),
    });
  }
  return rows;
}

// A matched upload this many seconds longer or shorter may be another edit of the song
const MATCH_LENGTH_TIP_SEC = 4;

/** A Spotify, Apple Music, TIDAL or Deezer song: which YouTube upload stood in for it. */
function matchRows(project: ProjectState): CheckupRow[] {
  const match = project.song_match;
  if (!match) return [];
  const site = siteName(match.site);
  const upload = match.youtube_title ? `“${match.youtube_title}”` : 'An upload';
  const song = `“${match.title}” by ${match.artist}`;
  const off =
    match.duration && project.duration ? Math.round(project.duration - match.duration) : 0;
  if (Math.abs(off) > MATCH_LENGTH_TIP_SEC) {
    return [
      {
        id: 'matched-length',
        level: 'tip',
        title: `The YouTube upload is ${Math.abs(off)} s ${off > 0 ? 'longer' : 'shorter'} than the ${site} song`,
        detail: `${upload} stood in for ${song}. It may be another edit; if the words drift, search for the song and pick another upload.`,
      },
    ];
  }
  return [
    {
      id: 'matched-ok',
      level: 'ok',
      title: `Found on YouTube from ${site}`,
      detail: `${upload} stood in for ${song}.`,
    },
  ];
}

/** Every row for the song, the ones to fix first. */
export function songCheckup(project: ProjectState, options: CheckupOptions = {}): CheckupRow[] {
  return [...lyricRows(project), ...stemRows(project, options), ...matchRows(project)]
    .map((row, index) => ({ row, index }))
    .sort((a, b) => LEVEL_ORDER[a.row.level] - LEVEL_ORDER[b.row.level] || a.index - b.index)
    .map(({ row }) => row);
}

/** How many rows say something is likely wrong. Does not depend on `CheckupOptions`. */
export function checkupFixCount(project: ProjectState): number {
  return songCheckup(project).filter((row) => row.level === 'fix').length;
}

/** Where the first stretch of singing without lyrics starts, or null when there is none. */
export function firstUncoveredVocalStart(project: ProjectState): number | null {
  const spans = uncoveredVocals(project.sync_report?.vocal_regions, project.lines ?? []);
  return spans.length > 0 ? spans[0].start : null;
}
