/**
 * The rule that says whether a title is something a venue does not take (its do-not-play
 * list). It is written twice, here for what the host screen marks and in
 * `backend/services/show_blocklist.py` for what guests are refused; both run the cases in
 * `backend/assets/shared/show_blocklist_cases.json`.
 */

import { describe, expect, it } from 'vitest';
import cases from '@shared/show_blocklist_cases.json';
import rule from '@shared/show_blocklist_rule.json';
import {
  BLOCK_ENTRIES_MAX,
  BLOCK_WORDS_MAX,
  blockKeyWords,
  blockMatches,
  blockedBy,
  cleanBlockWords,
  doNotPlayNote,
  notTakenNote,
  parseBlockedNotes,
  parseBlocklist,
  type BlockKind,
} from '../../utils/showBlocklist';

describe('whether a title is on the do-not-play list', () => {
  it.each(cases.map((one) => [one.why, one] as const))('%s', (_why, one) => {
    expect(blockMatches(one.kind as BlockKind, one.words, one.title, one.artist)).toBe(one.blocked);
  });

  it('has a case for an artist and a song, blocked and not', () => {
    for (const kind of ['artist', 'song']) {
      for (const blocked of [true, false]) {
        expect(cases.some((one) => one.kind === kind && one.blocked === blocked)).toBe(true);
      }
    }
  });

  it('takes its limits from the rule the server reads', () => {
    expect(BLOCK_WORDS_MAX).toBe(rule.limits.words);
    expect(BLOCK_ENTRIES_MAX).toBe(rule.limits.entries);
  });
});

describe('a list of entries', () => {
  const entries = [
    { id: 'a', kind: 'artist' as const, words: 'Kid Rock', added_at: 1 },
    { id: 'b', kind: 'song' as const, words: 'Wagon Wheel', added_at: 2 },
  ];

  it('names the first entry a title matches', () => {
    expect(blockedBy(entries, 'Darius Rucker - Wagon Wheel (Karaoke Version)')?.id).toBe('b');
    expect(blockedBy(entries, 'All Summer Long', 'Kid Rock')?.id).toBe('a');
    expect(blockedBy(entries, 'ABBA - Dancing Queen (Karaoke Version)', 'Sing King')).toBeNull();
    expect(blockedBy([], 'Darius Rucker - Wagon Wheel')).toBeNull();
  });

  it('says it in words for the host and for a guest', () => {
    expect(doNotPlayNote(entries[1])).toBe('Do not play: Wagon Wheel');
    expect(notTakenNote(entries[1])).toBe('This venue does not take “Wagon Wheel”.');
    expect(notTakenNote(entries[0])).toBe('This venue does not take songs by Kid Rock.');
  });

  it('compares words without capitals, accents or a leading The', () => {
    expect(blockKeyWords('The Beatles')).toEqual(['beatles']);
    expect(blockKeyWords('  BEYONCÉ ')).toEqual(['beyonce']);
    expect(blockKeyWords('The The')).toEqual(['the']);
    expect(blockKeyWords('?!')).toEqual([]);
  });

  it('keeps typed words on one line and within the limit', () => {
    expect(cleanBlockWords('  Wagon \n  Wheel ')).toBe('Wagon Wheel');
    expect(cleanBlockWords('x'.repeat(BLOCK_WORDS_MAX + 20))).toHaveLength(BLOCK_WORDS_MAX);
  });
});

describe('what the server answers', () => {
  it('is read as a list of entries, dropping what is not one', () => {
    const body = {
      blocked: [
        { id: 'a', kind: 'artist', words: 'Kid Rock', added_at: 5 },
        { id: 'b', kind: 'album', words: 'Thriller' },
        { id: '', kind: 'song', words: 'Halo' },
        { id: 'c', kind: 'song', words: 'Wagon Wheel' },
        null,
      ],
    };

    expect(parseBlocklist(body)).toEqual([
      { id: 'a', kind: 'artist', words: 'Kid Rock', added_at: 5 },
      { id: 'c', kind: 'song', words: 'Wagon Wheel', added_at: 0 },
    ]);
    expect(parseBlocklist({ detail: 'Not found' })).toBeNull();
    expect(parseBlocklist(null)).toBeNull();
  });

  it('is read as what a guest’s search ran into', () => {
    expect(
      parseBlockedNotes({
        results: [],
        blocked: [{ kind: 'song', words: 'Wagon Wheel' }, { kind: 'song' }, 'Halo'],
      })
    ).toEqual([{ kind: 'song', words: 'Wagon Wheel' }]);
    expect(parseBlockedNotes({ results: [] })).toEqual([]);
  });
});
