/**
 * A section of the Server stats page: a condensed heading over a 2 px rule, and what is
 * under it. Shared by the page and the parts of it kept in files of their own.
 */

import React from 'react';

export const HEADING = 'ks-display border-b-2 border-theme-border pb-1 text-[24px] text-theme-text';
export const SUBHEADING = 'mt-5 text-sm font-semibold text-theme-text';
export const NOTE = 'text-sm text-theme-text-muted';

export const Section: React.FC<{ id: string; title: string; children: React.ReactNode }> = ({
  id,
  title,
  children,
}) => (
  <section aria-labelledby={`server-stats-${id}`} data-testid={`server-stats-${id}`}>
    <h3 id={`server-stats-${id}`} className={HEADING}>
      {title}
    </h3>
    <div className="mt-3">{children}</div>
  </section>
);
