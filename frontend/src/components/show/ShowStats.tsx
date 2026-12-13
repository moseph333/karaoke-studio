/**
 * A show's stats: what this room has sung, for the host and the venue.
 *
 * Opened from the host screen's header, over the night, which carries on behind it. It
 * shows a stretch of nights (tonight, the last 7 or 30, or everything counted): how many
 * songs were sung by how many singers, how many signed up from a phone, the songs sung most,
 * the singers who sang most, the songs guests loved most (how many people loved each, never
 * who), and each night by itself. A song counts once its singer has
 * finished it; the server keeps the count (`utils/showStats`), so it is the same on every
 * screen that runs this room's show.
 */

import React, { useState } from 'react';
import { useShowStats } from '../../hooks/useShowStats';
import { STAT_STRETCHES, type ShowStats as Stats, type StatStretch } from '../../utils/showStats';
import { countWords, dateWords, dayWords, plural } from '../../utils/statsFormat';
import { RankedBars } from '../stats/RankedBars';
import { StatFigures, type StatFigure } from '../stats/StatFigures';
import { Button, Dialog, DialogFooter, DialogHeader, SegmentedControl, Spinner } from '../ui';

export interface ShowStatsProps {
  isOpen: boolean;
  onClose: () => void;
  room: string;
  /** Changes when a song has just been sung: the numbers are read again. */
  reloadKey?: unknown;
}

const HEADING = 'ks-display border-b-2 border-theme-border pb-1 text-[24px] text-theme-text';

function figures(stats: Stats, stretch: StatStretch): StatFigure[] {
  const list: StatFigure[] = [
    { label: 'Songs sung', value: countWords(stats.songs) },
    { label: 'Singers', value: countWords(stats.singers) },
  ];
  if (stretch !== '1') {
    list.push({
      label: 'Nights',
      value: countWords(stats.nights),
      note:
        stats.nights > 1 ? `${countWords(stats.songs / stats.nights)} songs a night` : undefined,
    });
  }
  list.push({
    label: 'From phones',
    value: countWords(stats.from_phones),
    note: stats.library > 0 ? `${plural(stats.library, 'song')} from your library` : undefined,
  });
  return list;
}

const NOTHING: Record<StatStretch, string> = {
  '1': 'Nobody has sung tonight yet.',
  '7': 'Nobody has sung in the last 7 nights.',
  '30': 'Nobody has sung in the last 30 nights.',
  '0': 'Nobody has sung here yet.',
};

export const ShowStats: React.FC<ShowStatsProps> = ({ isOpen, onClose, room, reloadKey }) => {
  const [stretch, setStretch] = useState<StatStretch>('1');
  const { stats, error, reload } = useShowStats(isOpen, room, stretch, reloadKey);
  // The numbers on the page are the last ones read: while another stretch is on its way
  // they are still the stretch before's
  const shown = stats && String(stats.days) === stretch ? stats : null;

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      titleId="show-stats-title"
      descriptionId="show-stats-desc"
      size="3xl"
      dataModal="show-stats"
      showDragHandle
      testId="show-stats"
    >
      <DialogHeader
        title="Show stats"
        titleId="show-stats-title"
        description="What this room has sung. A song counts once its singer has finished it."
        descriptionId="show-stats-desc"
        onClose={onClose}
        closeLabel="Close show stats"
      />

      <SegmentedControl
        value={stretch}
        onChange={setStretch}
        options={STAT_STRETCHES}
        semantics="radio"
        ariaLabel="Which nights"
        optionClassName="min-w-[44px]"
      />

      <div className="mt-6 space-y-8">
        {error && (
          <div className="space-y-3">
            <p role="alert" className="text-sm text-theme-danger">
              {error}
            </p>
            <Button variant="secondary" className="min-h-[44px]" onClick={reload}>
              Try again
            </Button>
          </div>
        )}

        {!shown && !error && (
          <p role="status" className="flex items-center gap-2 text-sm text-theme-text-muted">
            <Spinner /> Counting…
          </p>
        )}

        {shown && shown.songs === 0 && (
          <p data-testid="show-stats-empty" className="text-base text-theme-text">
            {NOTHING[stretch]}{' '}
            <span className="text-theme-text-muted">
              {shown.since
                ? `Songs have been counted here since ${dateWords(shown.since)}.`
                : 'Songs are counted from the first one a singer finishes.'}
            </span>
          </p>
        )}

        {shown && shown.songs > 0 && (
          <>
            <StatFigures figures={figures(shown, stretch)} testId="show-stats-figures" />

            <section aria-labelledby="show-stats-songs">
              <h3 id="show-stats-songs" className={HEADING}>
                Sung most
              </h3>
              <RankedBars
                label="The songs sung most"
                testId="show-stats-top-songs"
                rows={shown.top_songs.map((song, at) => ({
                  key: `${at}:${song.title}`,
                  name: song.title,
                  // A video's "artist" is the channel that uploaded it, not who sings it
                  detail: song.source === 'youtube' ? undefined : song.artist || undefined,
                  amount: song.count,
                  figure: plural(song.count, 'time'),
                  note: song.singers > 1 ? `by ${plural(song.singers, 'singer')}` : undefined,
                }))}
              />
            </section>

            <section aria-labelledby="show-stats-singers">
              <h3 id="show-stats-singers" className={HEADING}>
                Sang most
              </h3>
              <RankedBars
                label="The singers who sang most"
                testId="show-stats-top-singers"
                rows={shown.top_singers.map((singer, at) => ({
                  key: `${at}:${singer.singer}`,
                  name: singer.singer,
                  amount: singer.songs,
                  figure: plural(singer.songs, 'song'),
                  note: singer.nights > 1 ? `on ${plural(singer.nights, 'night')}` : undefined,
                }))}
              />
            </section>

            {shown.top_loved.length > 0 && (
              <section aria-labelledby="show-stats-loved">
                <h3 id="show-stats-loved" className={HEADING}>
                  Most loved
                </h3>
                <RankedBars
                  label="The songs guests loved most"
                  testId="show-stats-top-loved"
                  rows={shown.top_loved.map((song, at) => ({
                    key: `${at}:${song.sung_at}`,
                    name: song.title,
                    detail: song.singer || undefined,
                    amount: song.loves,
                    figure: plural(song.loves, 'love'),
                  }))}
                />
              </section>
            )}

            {stretch !== '1' && (
              <section aria-labelledby="show-stats-nights">
                <h3 id="show-stats-nights" className={HEADING}>
                  Night by night
                </h3>
                <RankedBars
                  label="Each night, the latest first"
                  testId="show-stats-nights-list"
                  unordered
                  rows={shown.by_night.map((night) => ({
                    key: night.day,
                    name: dayWords(night.day),
                    detail: night.name || undefined,
                    amount: night.songs,
                    figure: plural(night.songs, 'song'),
                    note: `by ${plural(night.singers, 'singer')}`,
                  }))}
                />
              </section>
            )}

            {shown.since && (
              <p className="text-sm text-theme-text-muted">
                Songs have been counted here since {dateWords(shown.since)}. A night runs until six
                in the morning.
              </p>
            )}
          </>
        )}
      </div>

      <DialogFooter>
        <Button variant="secondary" fullWidth="mobile" className="min-h-[44px]" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </Dialog>
  );
};
