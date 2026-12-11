/**
 * A show's "Do not play": the artists and songs this venue does not take, kept by the host.
 *
 * The host says whether the words are an artist or a song, types them and blocks them. From
 * then on a guest's phone is not offered a karaoke video or a library song that matches,
 * and cannot sign up or ask for one; the host screen marks them "Do not play" and still
 * takes them, since a ticket on the bar is the host's to decide. The list is the room's and
 * stays from night to night. A long list shows its first entries and the rest on request.
 */

import React, { useId, useState } from 'react';
import { Ban } from 'lucide-react';
import {
  BLOCK_WORDS_MAX,
  blockKeyWords,
  cleanBlockWords,
  type BlockEntry,
  type BlockKind,
  type BlocklistResult,
} from '../../utils/showBlocklist';
import { Button, Field, Input, SegmentedControl } from '../ui';
import { FoldBody, FoldHeading } from './ShowFold';

export interface ShowDoNotPlayProps {
  blocked: BlockEntry[];
  onAdd: (kind: BlockKind, words: string) => Promise<BlocklistResult>;
  onRemove: (id: string) => Promise<BlocklistResult>;
}

const KINDS = [
  { value: 'song' as const, label: 'Song' },
  { value: 'artist' as const, label: 'Artist' },
];
/** A list longer than this shows this many entries until the rest is asked for. */
const SHOWN_AT_FIRST = 8;

export const ShowDoNotPlay: React.FC<ShowDoNotPlayProps> = ({ blocked, onAdd, onRemove }) => {
  const [kind, setKind] = useState<BlockKind>('song');
  const [words, setWords] = useState('');
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const wordsId = useId();

  const typed = cleanBlockWords(words);
  const add = async () => {
    if (!typed || adding) return;
    if (blockKeyWords(typed).length === 0) {
      setProblem('Type the name in letters or numbers.');
      return;
    }
    setAdding(true);
    setProblem(null);
    const result = await onAdd(kind, typed);
    setAdding(false);
    if (result.ok) setWords('');
    else setProblem(result.error);
  };
  const remove = async (entry: BlockEntry) => {
    if (removing) return;
    setRemoving(entry.id);
    setProblem(null);
    const result = await onRemove(entry.id);
    setRemoving(null);
    if (!result.ok) setProblem(result.error);
  };

  const shown = all ? blocked : blocked.slice(0, SHOWN_AT_FIRST);
  return (
    <section aria-labelledby="show-do-not-play-heading" data-testid="show-do-not-play">
      <FoldHeading
        id="show-do-not-play-heading"
        className="ks-display text-[28px] font-black text-theme-text"
        summary={blocked.length > 0 ? blocked.length : undefined}
      >
        Do not play
      </FoldHeading>
      <FoldBody>
        <p className="text-sm text-theme-text-muted">
          Artists and songs this venue does not take. Guests cannot sign up for them from their
          phones; here they are marked, and still yours to add.
        </p>
        <form
          className="mt-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <SegmentedControl
            value={kind}
            onChange={setKind}
            options={KINDS}
            semantics="radio"
            size="sm"
            ariaLabel="What not to play"
            // "Song" alone is narrower than a fingertip
            optionClassName="min-w-[44px]"
          />
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field
                label={kind === 'song' ? 'Song not to play' : 'Artist not to play'}
                htmlFor={wordsId}
              >
                <Input
                  id={wordsId}
                  value={words}
                  maxLength={BLOCK_WORDS_MAX}
                  autoComplete="off"
                  placeholder={kind === 'song' ? 'Title of the song' : 'Name of the artist'}
                  onChange={(e) => {
                    setWords(e.target.value);
                    setProblem(null);
                  }}
                />
              </Field>
            </div>
            <Button
              type="submit"
              variant="secondary"
              className="min-h-[44px]"
              leftIcon={<Ban className="h-4 w-4" aria-hidden="true" />}
              loading={adding}
              loadingLabel="Blocking"
              disabled={!typed}
            >
              Block
            </Button>
          </div>
        </form>
        {problem && (
          <p role="alert" className="mt-2 text-sm text-theme-danger">
            {problem}
          </p>
        )}
        {blocked.length > 0 && (
          <ul
            data-testid="show-do-not-play-list"
            className="mt-3 border-t border-theme-border-subtle"
          >
            {shown.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center gap-3 border-b border-theme-border-subtle py-1"
              >
                <p className="min-w-0 flex-1 break-words text-sm">
                  <span className="font-semibold text-theme-text">{entry.words}</span>{' '}
                  <span className="text-theme-text-muted">
                    {entry.kind === 'artist' ? 'Artist' : 'Song'}
                  </span>
                </p>
                <Button
                  variant="ghost"
                  className="min-h-[44px] shrink-0"
                  loading={removing === entry.id}
                  loadingLabel="Removing"
                  aria-label={`Remove the ${entry.kind} ${entry.words}`}
                  onClick={() => void remove(entry)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
        {blocked.length > SHOWN_AT_FIRST && (
          <Button
            variant="ghost"
            className="mt-2 min-h-[44px]"
            aria-expanded={all}
            onClick={() => setAll((showing) => !showing)}
          >
            {all ? 'Show fewer' : `Show all ${blocked.length}`}
          </Button>
        )}
      </FoldBody>
    </section>
  );
};
