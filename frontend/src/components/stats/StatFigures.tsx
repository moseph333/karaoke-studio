/**
 * A stats page's headline numbers: a row of figures, each under what it counts.
 *
 * A figure is not a chart: the number is the whole message, so it is set large and nothing
 * is drawn beside it. A note under a figure says the one thing the number leaves out.
 */

import React from 'react';

export interface StatFigure {
  /** What is counted, in a word or two. */
  label: string;
  /** The number, as it is shown. */
  value: string;
  /** What the number leaves out, when that matters. */
  note?: string;
}

export interface StatFiguresProps {
  figures: StatFigure[];
  testId?: string;
}

export const StatFigures: React.FC<StatFiguresProps> = ({ figures, testId }) => (
  <dl data-testid={testId} className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
    {figures.map((figure) => (
      <div key={figure.label} className="min-w-0">
        <dt className="text-sm text-theme-text-muted">{figure.label}</dt>
        <dd className="ks-display text-[32px] leading-none tabular-nums text-theme-text">
          {figure.value}
        </dd>
        {figure.note && <dd className="mt-1 text-sm text-theme-text-muted">{figure.note}</dd>}
      </div>
    ))}
  </dl>
);
