/**
 * A ranked list with a bar a row: a name, how much, and a bar that says how that compares
 * with the largest row. The songs sung most, the singers who sang most, what fills the disk.
 *
 * Every bar starts at the same edge and is one colour, so lengths compare exactly and the
 * figure beside each says the rest; the bars are drawn for the eye only.
 */

import React from 'react';
import { share } from '../../utils/statsFormat';

export interface RankedRow {
  key: string;
  name: string;
  /** A few muted words after the name: the artist, a kind. */
  detail?: string;
  /** What the bar measures. */
  amount: number;
  /** The amount as it is shown: "3 times", "1.4 GB". */
  figure: string;
  /** Muted words after the figure: "on 2 nights". */
  note?: string;
}

export interface RankedBarsProps {
  rows: RankedRow[];
  /** What the list is, for a screen reader. */
  label: string;
  /** The amount a full bar stands for; the largest row's when left out. */
  full?: number;
  /** Rows have no order to number (parts of a whole in a fixed order). */
  unordered?: boolean;
  testId?: string;
}

export const RankedBars: React.FC<RankedBarsProps> = ({
  rows,
  label,
  full,
  unordered = false,
  testId,
}) => {
  const whole = full ?? Math.max(0, ...rows.map((row) => row.amount));
  const List = unordered ? 'ul' : 'ol';
  return (
    <List aria-label={label} data-testid={testId} className="border-t border-theme-border-subtle">
      {rows.map((row) => (
        <li key={row.key} className="border-b border-theme-border-subtle py-2">
          <div className="flex items-baseline gap-3">
            <p className="min-w-0 flex-1 break-words text-sm">
              <span className="font-semibold text-theme-text">{row.name}</span>
              {row.detail && (
                <>
                  {' '}
                  <span className="text-theme-text-muted">{row.detail}</span>
                </>
              )}
            </p>
            <p className="shrink-0 text-sm tabular-nums text-theme-text">
              {row.figure}
              {row.note && (
                <>
                  {' '}
                  <span className="text-theme-text-muted">{row.note}</span>
                </>
              )}
            </p>
          </div>
          <div aria-hidden="true" className="mt-1 h-1 bg-theme-border-subtle">
            <div
              className="h-full bg-theme-text"
              style={{ width: `${share(row.amount, whole)}%` }}
            />
          </div>
        </li>
      ))}
    </List>
  );
};
