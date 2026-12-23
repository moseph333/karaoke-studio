/**
 * Song check-up rules: which rows a song gets from what the server stored about it, in
 * which order, and which tool each row points at.
 */

import { describe, expect, it } from 'vitest';
import type { LyricLine, ProjectState } from '../../types';
import { checkupFixCount, firstUncoveredVocalStart, songCheckup } from '../../utils/songCheckup';
import { lyricsFingerprint } from '../../utils/lyricsReview';
import { markLineReviewed } from '../../utils/timelineReview';

const line = (id: number, start: number, extra: Partial<LyricLine> = {}): LyricLine => ({
  id,
  text: 'la la la',
  start_time: start,
  end_time: start + 3,
  words: [
    { word: 'la', start_time: start, end_time: start + 1 },
    { word: 'la', start_time: start + 1, end_time: start + 2 },
    { word: 'la', start_time: start + 2, end_time: start + 3 },
  ],
  confidence: 0.9,
  align_method: 'ctc',
  ...extra,
});

const song = (extra: Partial<ProjectState> = {}): ProjectState => ({
  id: 'song',
  status: 'ready',
  progress: 100,
  title: 'Song',
  artist: 'Singer',
  lines: [line(1, 5), line(2, 10)],
  semitones: 0,
  guide_volume: 0,
  lyric_timing: 'aligned',
  separation: { preset: 'balanced', label: 'Balanced · Mel-Band RoFormer' },
  sync_report: { version: 1, engine: 'ctc', lines_total: 2, mean_confidence: 0.9 },
  ...extra,
});

const ids = (project: ProjectState, options = {}) =>
  songCheckup(project, options).map((row) => `${row.level}:${row.id}`);

describe('a song with nothing wrong', () => {
  it('gets one fine row for the lyrics and one for the stems', () => {
    const rows = songCheckup(song());
    expect(rows.map((row) => `${row.level}:${row.id}`)).toEqual(['ok:lyrics-ok', 'ok:stems-ok']);
    expect(rows[0].detail).toBe('Timed word by word, 90% average confidence');
    expect(rows[1].detail).toBe('Balanced · Mel-Band RoFormer');
    expect(rows.every((row) => !row.action)).toBe(true);
    expect(checkupFixCount(song())).toBe(0);
  });
});

describe('lyrics', () => {
  it('points a song without lyrics at the lyric search, and says when none was found', () => {
    const rows = songCheckup(song({ lines: [], lyric_source: 'none', lyric_timing: 'none' }));
    expect(rows[0]).toMatchObject({ id: 'no-lyrics', level: 'fix', action: 'find-lyrics' });
    expect(rows[0].detail).toMatch(/No lyrics listing matched/);
    // Nothing else is said about lyrics that are not there
    expect(rows.map((row) => row.id)).toEqual(['no-lyrics', 'stems-ok']);
  });

  it('says the lyric sites did not answer, not that the song has no lyrics', () => {
    const rows = songCheckup(
      song({ lines: [], lyric_source: 'none', lyric_timing: 'none', lyrics_unanswered: ['lrclib'] })
    );
    expect(rows.map((row) => row.id)).toEqual(['lyrics-sites-silent', 'stems-ok']);
    expect(rows[0]).toMatchObject({
      level: 'fix',
      action: 'find-lyrics',
      actionLabel: 'Search for the lyrics again',
      title: 'The lyric sites did not answer when this song was made',
    });
    // Nobody is sent to respell a song whose lyrics were never looked at
    expect(rows[0].detail).not.toMatch(/No lyrics listing|another spelling/);
    expect(checkupFixCount(song({ lines: [], lyrics_unanswered: ['lrclib'] }))).toBe(1);
  });

  it('keeps "no lyrics were found" for a song the sites answered about', () => {
    const answered = song({ lines: [], lyric_source: 'none', lyrics_unanswered: [] });
    expect(songCheckup(answered)[0].id).toBe('no-lyrics');
  });

  it('offers to time lyrics whose lines all sit at zero', () => {
    const untimed = [1, 2].map((id) => ({
      id,
      text: 'la',
      start_time: 0,
      end_time: 0,
      words: [],
    }));
    expect(songCheckup(song({ lines: untimed }))[0]).toMatchObject({
      id: 'untimed-lyrics',
      action: 'realign-all',
      actionLabel: 'Time the lyrics',
    });
  });

  it('counts the lines the timeline flags for review', () => {
    const project = song({
      lines: [line(1, 5, { confidence: 0.41 }), line(2, 10), line(3, 15, { confidence: 0.2 })],
    });
    const row = songCheckup(project).find((r) => r.id === 'review-lines');
    expect(row).toMatchObject({ level: 'fix', action: 'review-lines' });
    expect(row?.title).toBe('2 lines may be out of time');
    expect(checkupFixCount(project)).toBe(1);
  });

  it('suggests other lyrics first when the whole song aligned badly', () => {
    const project = song({
      lines: [line(1, 5, { confidence: 0.3 }), line(2, 10, { confidence: 0.4 })],
      sync_report: { version: 1, engine: 'ctc', lines_total: 2, mean_confidence: 0.35 },
    });
    expect(ids(project).slice(0, 2)).toEqual(['fix:shaky-timing', 'fix:review-lines']);
    const shaky = songCheckup(project)[0];
    expect(shaky.detail).toMatch(/35%/);
    expect(shaky).toMatchObject({ action: 'find-lyrics', actionLabel: 'Try other lyrics' });
  });

  it('lists singing that no line covers and where the first stretch starts', () => {
    const project = song({
      sync_report: {
        version: 1,
        engine: 'ctc',
        lines_total: 2,
        mean_confidence: 0.9,
        vocal_regions: [
          [4.8, 13.2],
          [44, 62.5],
          [80, 95],
        ],
      },
    });
    const row = songCheckup(project).find((r) => r.id === 'uncovered-vocals');
    expect(row?.title).toBe('2 sung parts have no lyrics');
    expect(row?.detail).toMatch(/0:44/);
    expect(row).toMatchObject({ action: 'uncovered-vocals', actionLabel: 'Go to the first one' });
    expect(firstUncoveredVocalStart(project)).toBe(44);
    expect(firstUncoveredVocalStart(song())).toBeNull();
  });

  it('names why the basic aligner timed the words, as a tip', () => {
    const project = song({
      sync_report: {
        version: 1,
        engine: 'dsp',
        lines_total: 2,
        mean_confidence: 0.8,
        fallback_reason: 'the alignment model is not downloaded',
      },
    });
    const rows = songCheckup(project);
    const tip = rows.find((r) => r.id === 'basic-aligner');
    expect(tip).toMatchObject({ level: 'tip' });
    expect(tip?.detail).toMatch(/the alignment model is not downloaded/);
    // A tip is not something to fix: the lyrics still count as fine
    expect(rows.map((r) => r.id)).toContain('lyrics-ok');
    expect(checkupFixCount(project)).toBe(0);
  });

  it('reports a re-timing that failed, and one that is running', () => {
    const failed = song({
      sync_job: {
        id: 'j1',
        status: 'error',
        mode: 'lines',
        progress: 40,
        detail: 'Could not re-align the lyrics; they keep their previous timing',
        error: 'worker exited',
      },
    });
    expect(songCheckup(failed)[0]).toMatchObject({
      id: 'sync-failed',
      level: 'fix',
      action: 'realign-all',
      detail: 'Could not re-align the lyrics; they keep their previous timing (worker exited)',
    });

    const running = song({
      sync_job: { id: 'j2', status: 'running', mode: 'lines', progress: 37.6 },
    });
    expect(songCheckup(running).find((r) => r.id === 'sync-running')?.title).toBe(
      'The lyrics are being re-timed (38%)'
    );
  });
});

describe('lyrics the cloud GPU compared with the singing', () => {
  const report = { version: 1, engine: 'ctc' as const, lines_total: 2, mean_confidence: 0.9 };
  const heard = { match: 0.86, lyrics_heard: 0.9, heard_in_lyrics: 0.82, heard_words: 240 };
  const checked = (check: object, extra: Partial<ProjectState> = {}) =>
    song({
      sync_report: { ...report, lyrics_check: { ...heard, doubt: false, ...check } },
      ...extra,
    });

  it('says so in the fine row when the words match what is sung', () => {
    const rows = songCheckup(checked({}));
    expect(rows[0]).toMatchObject({ id: 'lyrics-ok', level: 'ok' });
    expect(rows[0].detail).toBe(
      'Timed word by word, 90% average confidence, the words match what is sung'
    );
    // A song nobody listened to, and a hook written once, say nothing either way
    expect(songCheckup(song())[0].detail).not.toMatch(/sung/);
    expect(songCheckup(checked({ lyrics_heard: 0.4 }))[0].detail).not.toMatch(/sung/);
  });

  it('says when another listing was taken because it matched better', () => {
    const rows = songCheckup(
      checked({ tried: 3, switched_from: { source: 'lrclib', source_id: 7, match: 0.3 } })
    );
    expect(rows[0].detail).toMatch(/chosen among 3 listings by what is sung$/);
  });

  it('points lyrics that were hardly heard at the lyric search, once', () => {
    const doubtful = checked(
      { doubt: true, lyrics_heard: 0.04, match: 0.05 },
      {
        sync_report: {
          ...report,
          mean_confidence: 0.3,
          lyrics_check: { ...heard, doubt: true, lyrics_heard: 0.04 },
        },
      }
    );
    const rows = songCheckup(doubtful);
    expect(rows[0]).toMatchObject({
      id: 'lyrics-in-doubt',
      level: 'fix',
      action: 'find-lyrics',
      actionLabel: 'Try other lyrics',
    });
    expect(rows[0].title).toBe('These lyrics may belong to another song');
    expect(rows[0].detail).toMatch(/^Only 4% of their words were heard in the singing/);
    // The low confidence would say "try other lyrics" a second time
    expect(rows.map((row) => row.id)).not.toContain('shaky-timing');
    expect(rows.map((row) => row.id)).not.toContain('lyrics-ok');
    expect(checkupFixCount(doubtful)).toBe(1);
  });

  it('says which lines are not sung when the lyrics look like another version', () => {
    const lines = [1, 2, 3, 4, 5, 6].map((n) => line(n, n * 5));
    const check = {
      ...heard,
      doubt: false,
      other_version: true,
      unsung_lines: [3, 4, 5],
      unsung_words: 9,
      lyrics_heard: 0.6,
    };
    const rows = songCheckup(
      song({ lines, sync_report: { ...report, mean_confidence: 0.3, lyrics_check: check } })
    );
    expect(rows[0]).toMatchObject({
      id: 'lyrics-other-version',
      level: 'fix',
      action: 'find-lyrics',
      actionLabel: 'Try other lyrics',
      title: 'These lyrics may be from another version of the song',
    });
    expect(rows[0].detail).toMatch(/^3 lines from line 4 on are not sung in this recording\. /);
    // The low confidence would say "try other lyrics" a second time
    expect(rows.map((row) => row.id)).not.toContain('shaky-timing');
  });

  it('says where a passage the lyrics do not hold is sung', () => {
    const rows = songCheckup(
      checked({
        other_version: true,
        unsung_lines: [0],
        extra_heard: [{ start: 125, end: 140, words: 30 }],
        extra_words: 30,
      })
    );
    expect(rows[0].id).toBe('lyrics-other-version');
    expect(rows[0].detail).toMatch(
      /^Line 1 is not sung in this recording, and a passage sung at 2:05 is not in them\. /
    );
    // Lines edited since the check are not pointed at
    const edited = songCheckup(
      checked({ other_version: true, unsung_lines: [7, 8], extra_heard: [] })
    );
    expect(edited[0].detail).toMatch(/^A live take, a radio edit and a remix/);
  });

  it('does not call lyrics of another song another version too', () => {
    const both = songCheckup(checked({ doubt: true, other_version: true, lyrics_heard: 0.1 }));
    expect(both.map((row) => row.id)).toContain('lyrics-in-doubt');
    expect(both.map((row) => row.id)).not.toContain('lyrics-other-version');
    const byEar = songCheckup(checked({ other_version: true }, { lyric_source: 'heard' }));
    expect(byEar.map((row) => row.id)).not.toContain('lyrics-other-version');
  });

  it('says lyrics were written by ear because the sites did not answer, where that is why', () => {
    const rows = songCheckup(
      checked(
        { match: 1, lyrics_heard: 1 },
        { lyric_source: 'heard', lyrics_unanswered: ['lrclib', 'syncedlyrics'] }
      )
    );
    expect(rows[0]).toMatchObject({
      id: 'lyrics-by-ear',
      level: 'tip',
      action: 'find-lyrics',
      actionLabel: 'Search for the lyrics again',
    });
    expect(rows[0].detail).toMatch(/The lyric sites did not answer when this song was made/);
    expect(rows[0].detail).not.toMatch(/No lyrics listing was found/);
  });

  it('tips that lyrics written down from the singing want reading through', () => {
    const rows = songCheckup(checked({ match: 1, lyrics_heard: 1 }, { lyric_source: 'heard' }));
    expect(rows.map((row) => `${row.level}:${row.id}`)).toEqual([
      'tip:lyrics-by-ear',
      'ok:lyrics-ok',
      'ok:stems-ok',
    ]);
    expect(rows[0]).toMatchObject({ action: 'find-lyrics', actionLabel: 'Search for the lyrics' });
    expect(rows[0].title).toBe('The lyrics were written down from the singing');
    expect(rows[0].detail).toMatch(/No lyrics listing was found/);
    // They match what was heard because they are what was heard
    expect(rows[1].detail).not.toMatch(/sung/);
  });

  it('counts the lines written as heard until somebody has changed them', () => {
    const lines = [
      line(1, 5),
      line(2, 10, { added: 'heard' }),
      line(3, 15, { added: 'heard' }),
      line(4, 20, { added: 'heard', align_method: 'manual', confidence: undefined }),
      line(5, 25, { added: 'repeat' }),
    ];
    const rows = songCheckup(song({ lines }));
    const row = rows.find((r) => r.id === 'heard-lines');
    expect(row).toMatchObject({ level: 'tip', title: '2 lines were written as heard' });
    expect(row?.action).toBeUndefined();
    expect(row?.detail).toMatch(/Heard, check the words/);
    const one = songCheckup(song({ lines: lines.slice(0, 2) })).find((r) => r.id === 'heard-lines');
    expect(one?.title).toBe('1 line was written as heard');
    expect(songCheckup(song()).some((r) => r.id === 'heard-lines')).toBe(false);
  });

  it('leaves out lines somebody marked as looking right', () => {
    const unsure = line(1, 5, { confidence: 0.3 });
    const heardLine = line(2, 10, { added: 'heard' });
    const flagged = song({ lines: [unsure, heardLine] });
    expect(ids(flagged)).toContain('fix:review-lines');
    expect(ids(flagged)).toContain('tip:heard-lines');

    const marked = song({
      lines: [markLineReviewed(unsure, heardLine), markLineReviewed(heardLine)],
    });
    expect(ids(marked)).not.toContain('fix:review-lines');
    expect(ids(marked)).not.toContain('tip:heard-lines');
  });

  it('stops doubting lyrics somebody marked as right, until their words change', () => {
    const doubted = checked({ other_version: true, unsung_lines: [0] });
    expect(songCheckup(doubted)[0]).toMatchObject({
      id: 'lyrics-other-version',
      lyricsReview: 'mark',
    });

    const marked = { ...doubted, lyrics_reviewed: lyricsFingerprint(doubted.lines) };
    const rows = songCheckup(marked);
    expect(rows.map((row) => row.id)).not.toContain('lyrics-other-version');
    expect(rows.find((row) => row.id === 'lyrics-marked-right')).toMatchObject({
      level: 'ok',
      title: 'You marked these lyrics as right',
      lyricsReview: 'unmark',
    });
    expect(checkupFixCount(marked)).toBe(0);

    const inDoubt = checked({ doubt: true, lyrics_heard: 0.1 });
    const markedDoubt = { ...inDoubt, lyrics_reviewed: lyricsFingerprint(inDoubt.lines) };
    expect(songCheckup(inDoubt)[0]).toMatchObject({ id: 'lyrics-in-doubt', lyricsReview: 'mark' });
    expect(songCheckup(markedDoubt).map((row) => row.id)).not.toContain('lyrics-in-doubt');

    const retyped = {
      ...marked,
      lines: [{ ...marked.lines[0], text: 'other words' }, ...marked.lines.slice(1)],
    };
    expect(songCheckup(retyped)[0].id).toBe('lyrics-other-version');
    // Nothing is said of a mark on lyrics nobody doubts
    const fine = song({ lyrics_reviewed: lyricsFingerprint(song().lines) });
    expect(songCheckup(fine).map((row) => row.id)).not.toContain('lyrics-marked-right');
  });
});

describe('stems', () => {
  it('says which quality was asked for when the stems fell back, and why', () => {
    const project = song({
      separation: {
        preset: 'fast',
        label: 'Fast · Demucs',
        requested: 'best',
        fallback_reason: 'skipped, the cloud GPU is unavailable',
      },
    });
    const row = songCheckup(project)[0];
    expect(row).toMatchObject({
      id: 'stems-fell-back',
      level: 'fix',
      action: 'improve-stems',
      actionLabel: 'Make the stems again',
    });
    expect(row.title).toBe('The stems are Fast quality, not the Best you asked for');
    // In plain words, not the server's own message with its settings and error names
    expect(row.detail).toBe(
      'The cloud GPU did not take this song when it was made, so the server’s own model made the stems. That usually passes within minutes. Make the stems again to get Best.'
    );
    expect(row.detail).not.toMatch(/skipped|Why:/);
  });

  it.each([
    [
      'Best · RoFormer ensemble: no cloud GPU started the job within 5 minutes (SEPARATION_REMOTE_QUEUE_SEC); Balanced · Mel-Band RoFormer: skipped, the cloud GPU is unavailable',
      /^The cloud GPU did not take this song/,
    ],
    [
      'Best · RoFormer ensemble: the cloud GPU is unavailable (ConnectionError: connection reset)',
      /^The cloud GPU did not take this song/,
    ],
    [
      'Best · RoFormer ensemble: skipped, the cloud GPU did not answer a song just before',
      /^The cloud GPU did not take this song/,
    ],
    [
      'Best · RoFormer ensemble: skipped, the cloud has run its limit for a day: 62 of 60 minutes in the last 24 hours (CLOUD_DAILY_MINUTES); Balanced · Mel-Band RoFormer: skipped, the cloud GPU is unavailable',
      /^This server had used its cloud time for the day when this song was made.*Make the stems again tomorrow to get Balanced\.$/,
    ],
    [
      'Balanced · Mel-Band RoFormer: audio-separator is not installed (see requirements-ml.txt)',
      /^The better models are not set up on this server.*until the person who runs the server/,
    ],
    [
      'Balanced · Mel-Band RoFormer: Modal credentials are missing (MODAL_TOKEN_ID and MODAL_TOKEN_SECRET)',
      /^The better models are not set up on this server/,
    ],
    [
      'Balanced · Mel-Band RoFormer: CUDA error: device lost',
      /^The better model failed on this song.*Make the stems again to get Balanced\.$/,
    ],
  ])('says why the stems fell back without the server’s own words: %s', (reason, said) => {
    const row = songCheckup(
      song({ separation: { preset: 'fast', requested: 'balanced', fallback_reason: reason } })
    )[0];
    expect(row.detail).toMatch(said);
    expect(row.detail).not.toMatch(/SEPARATION_|MODAL_|CLOUD_|requirements|Error|CUDA/);
  });

  it('tips that Fast stems can be re-made, unless the server has nothing better', () => {
    const fast = song({ separation: { preset: 'fast' } });
    expect(ids(fast)).toEqual(['tip:stems-fast', 'ok:lyrics-ok']);
    expect(ids(fast, { betterStemsAvailable: true })).toContain('tip:stems-fast');
    expect(ids(fast, { betterStemsAvailable: false })).toEqual(['ok:lyrics-ok', 'ok:stems-ok']);
    // Songs from before stem presets were recorded were made with Fast
    expect(ids(song({ separation: null }))).toContain('tip:stems-fast');
    expect(checkupFixCount(fast)).toBe(0);
  });

  it('reports a re-separation that failed, and one that is running', () => {
    const failed = song({
      separation_job: {
        id: 's1',
        status: 'error',
        quality: 'best',
        progress: 12,
        detail: 'Could not re-make the stems; the song keeps its previous stems',
        error: 'out of memory',
      },
    });
    expect(songCheckup(failed)[0]).toMatchObject({
      id: 'stems-failed',
      level: 'fix',
      action: 'improve-stems',
      detail: 'Could not re-make the stems; the song keeps its previous stems (out of memory)',
    });

    const running = song({
      separation_job: { id: 's2', status: 'queued', quality: 'best', progress: 0 },
    });
    expect(ids(running)).toEqual(['tip:stems-running', 'ok:lyrics-ok']);
  });
});

describe('order', () => {
  it('puts what to fix first, then tips, then what is fine', () => {
    const project = song({
      lines: [line(1, 5, { confidence: 0.3 }), line(2, 10)],
      separation: { preset: 'fast' },
    });
    expect(ids(project)).toEqual(['fix:review-lines', 'tip:stems-fast']);
    const mixed = song({ separation: { preset: 'fast' } });
    expect(ids(mixed)).toEqual(['tip:stems-fast', 'ok:lyrics-ok']);
  });
});

describe('a song found on YouTube from Spotify, Apple Music, TIDAL or Deezer', () => {
  const match = {
    site: 'spotify',
    title: 'Never Gonna Give You Up',
    artist: 'Rick Astley',
    duration: 214,
    youtube_title: 'Rick Astley - Never Gonna Give You Up (Official Video)',
  };

  it('says which upload stood in for the song', () => {
    const rows = songCheckup(song({ song_match: match, duration: 213 }));
    expect(rows.map((row) => `${row.level}:${row.id}`)).toEqual([
      'ok:lyrics-ok',
      'ok:stems-ok',
      'ok:matched-ok',
    ]);
    expect(rows[2].title).toBe('Found on YouTube from Spotify');
    expect(rows[2].detail).toBe(
      '“Rick Astley - Never Gonna Give You Up (Official Video)” stood in for “Never Gonna Give You Up” by Rick Astley.'
    );
  });

  it('tips that an upload of another length may be another edit', () => {
    const rows = songCheckup(song({ song_match: { ...match, site: 'tidal' }, duration: 226 }));
    expect(rows[0]).toMatchObject({
      id: 'matched-length',
      level: 'tip',
      title: 'The YouTube upload is 12 s longer than the TIDAL song',
    });
    expect(checkupFixCount(song({ song_match: match, duration: 226 }))).toBe(0);
  });

  it('adds nothing for a song from any other link', () => {
    expect(ids(song())).toEqual(['ok:lyrics-ok', 'ok:stems-ok']);
  });
});

describe('two voices', () => {
  const heard = { detected: true, confidence: 0.7, lines_singer2: 1, reason: '', applied: false };

  it('offers parts by voice when two voices were heard and every line has one singer', () => {
    const rows = songCheckup(song({ voice_parts: heard }));
    const row = rows.find((r) => r.id === 'two-voices');
    expect(row).toMatchObject({ level: 'tip', action: 'parts-by-voice' });
    expect(row?.title).toBe('Two voices seem to take turns in this song');
    expect(row?.detail).toMatch(
      /^Some lines sounded like a second singer when the song was made\./
    );
    // No count: the lines may have been edited since, and By Voice counts them afresh
    expect(row?.detail).not.toMatch(/\d+ lines?\b/);
    expect(checkupFixCount(song({ voice_parts: heard }))).toBe(0);
  });

  it('says nothing once a line has been given to another singer', () => {
    const lines = [line(1, 5), line(2, 10, { singer: 'singer2' })];
    expect(ids(song({ voice_parts: heard, lines }))).not.toContain('tip:two-voices');
  });

  it('says nothing when one voice was heard', () => {
    const one = { ...heard, detected: false, lines_singer2: 0 };
    expect(ids(song({ voice_parts: one }))).not.toContain('tip:two-voices');
  });

  it('says nothing for a song made before parts were only offered', () => {
    // Its report has no `applied`: the studio assigned those parts itself, by a looser rule
    const { applied: _applied, ...older } = heard;
    expect(ids(song({ voice_parts: older }))).not.toContain('tip:two-voices');
  });
});
