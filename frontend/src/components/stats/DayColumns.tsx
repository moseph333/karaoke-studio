/**
 * A column a day: how much happened on each day of a stretch, the oldest on the left.
 *
 * One measure in one colour, on one scale that starts at nothing. A day's exceptions (songs
 * that failed) stand on top of its column in the danger colour, named in the key above.
 * Each column says its day and its numbers to a pointer that rests on it and to a screen
 * reader, which reads the chart as the list of days it is.
 */

import React from 'react';
import { dayWords, share } from '../../utils/statsFormat';

export interface DayColumn {
  /** The day, as the server names it: "2025-12-05". */
  day: string;
  /** What the column measures. */
  amount: number;
  /** The day's exceptions, drawn on top. */
  trouble?: number;
  /** What the day adds up to, in words: "4 songs made, 1 failed". */
  words: string;
}

export interface DayColumnsProps {
  days: DayColumn[];
  /** What the chart is, for a screen reader. */
  label: string;
  /** What a column's own colour counts, and what the danger colour on top of it counts. */
  measure: string;
  troubleMeasure?: string;
  testId?: string;
}

export const DayColumns: React.FC<DayColumnsProps> = ({
  days,
  label,
  measure,
  troubleMeasure,
  testId,
}) => {
  const top = Math.max(1, ...days.map((day) => day.amount + (day.trouble ?? 0)));
  const troubled = Boolean(troubleMeasure) && days.some((day) => (day.trouble ?? 0) > 0);
  const first = days[0];
  const last = days[days.length - 1];
  return (
    <figure data-testid={testId}>
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-theme-text-muted">
        <span className="tabular-nums">Tallest day: {top.toLocaleString()}</span>
        {troubled && (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2 w-2 bg-theme-text" />
              {measure}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2 w-2 bg-theme-danger" />
              {troubleMeasure}
            </span>
          </>
        )}
      </figcaption>
      <ol
        aria-label={label}
        className="mt-2 grid h-24 gap-px border-b border-theme-border"
        style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
      >
        {days.map((day) => (
          <li
            key={day.day}
            title={`${dayWords(day.day)}: ${day.words}`}
            className="flex h-full min-w-0 flex-col justify-end"
          >
            <span className="sr-only">
              {dayWords(day.day)}: {day.words}
            </span>
            {(day.trouble ?? 0) > 0 && (
              <span
                aria-hidden="true"
                className="block bg-theme-danger"
                style={{ height: `${share(day.trouble ?? 0, top)}%` }}
              />
            )}
            {day.amount > 0 && (
              <span
                aria-hidden="true"
                className="block bg-theme-text"
                style={{ height: `${share(day.amount, top)}%` }}
              />
            )}
          </li>
        ))}
      </ol>
      {first && last && (
        <p
          aria-hidden="true"
          className="mt-1 flex justify-between text-sm tabular-nums text-theme-text-muted"
        >
          <span>{dayWords(first.day)}</span>
          <span>{dayWords(last.day)}</span>
        </p>
      )}
    </figure>
  );
};
