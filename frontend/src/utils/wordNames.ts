/**
 * How a line's words are named by the controls of the word editor.
 *
 * A word that is in the line once is named as written. One sung more than once ("la la la")
 * says which it is, "la (2 of 3)": its nudges, times and snaps otherwise had the same name
 * three times over, and a screen reader or a voice command could not tell them apart.
 */

import type { WordTiming } from '../types';

const same = (word: string) => word.trim().toLowerCase();

export function wordNames(words: Pick<WordTiming, 'word'>[]): string[] {
  const totals = new Map<string, number>();
  for (const { word } of words) totals.set(same(word), (totals.get(same(word)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return words.map(({ word }) => {
    const total = totals.get(same(word)) ?? 1;
    if (total === 1) return word;
    const nth = (seen.get(same(word)) ?? 0) + 1;
    seen.set(same(word), nth);
    return `${word} (${nth} of ${total})`;
  });
}
