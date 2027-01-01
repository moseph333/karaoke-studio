/**
 * What's new: every release the server's changelog holds, newest first. Features are the
 * list a singer came for; fixes sit under them in quieter type. The notes come from
 * GET /api/whats-new, which reads CHANGELOG.md.
 */

import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { apiFetch } from '../api';
import type { WhatsNewNotes, WhatsNewRelease } from '../types';
import { Button } from './ui/Button';
import { focusRing } from './ui/variants';
import { cn } from '../utils/cn';

export interface WhatsNewPageProps {
  onClose: () => void;
}

function formatDate(iso: string): string {
  const day = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(day.getTime())) return iso;
  return day.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function ReleaseNotes({ release }: { release: WhatsNewRelease }) {
  return (
    <article className="border-b border-theme-border-subtle py-6 last:border-b-0">
      <h2 className="ks-display text-[26px] text-theme-text sm:text-[30px]">{release.version}</h2>
      <p className="mt-1 text-sm text-theme-text-muted">{formatDate(release.date)}</p>
      {release.features.length > 0 && (
        <section className="mt-4">
          <h3 className="ks-display text-[20px] text-theme-text">Features</h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-base text-theme-text">
            {release.features.map((item) => (
              <li key={item.text}>{item.text}</li>
            ))}
          </ul>
        </section>
      )}
      {release.fixes.length > 0 && (
        <section className="mt-4">
          <h3 className="text-sm font-semibold text-theme-text-muted">Fixes</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-theme-text-muted">
            {release.fixes.map((item) => (
              <li key={item.text}>{item.text}</li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

export const WhatsNewPage: React.FC<WhatsNewPageProps> = ({ onClose }) => {
  const [notes, setNotes] = useState<WhatsNewNotes | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch('/api/whats-new', { cache: 'no-store' });
        if (!res.ok) {
          if (active) setFailed(true);
          return;
        }
        const body = (await res.json()) as WhatsNewNotes;
        if (active) setNotes(body);
      } catch {
        if (active) setFailed(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <button
        type="button"
        onClick={onClose}
        className={cn(
          'ks-display mb-4 inline-flex min-h-[44px] items-center gap-2 text-[20px] text-theme-text hover:text-theme-accent mouse:min-h-[32px]',
          focusRing
        )}
      >
        <ArrowLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
        Back
      </button>
      <h1 className="ks-display text-[32px] text-theme-text sm:text-[40px]">What's new</h1>
      <p className="mt-2 max-w-prose text-base text-theme-text-muted">
        What each release added and fixed.
      </p>
      {failed && (
        <p className="mt-6 text-base text-theme-text">
          The release notes could not be loaded. Try again in a moment.
        </p>
      )}
      {!failed && notes === null && (
        <p className="mt-6 text-base text-theme-text-muted">Loading the release notes…</p>
      )}
      {notes && notes.releases.length === 0 && (
        <p className="mt-6 text-base text-theme-text-muted">There are no release notes to show.</p>
      )}
      {notes && notes.releases.length > 0 && (
        <div className="mt-4">
          {notes.releases.map((release) => (
            <ReleaseNotes key={release.version} release={release} />
          ))}
        </div>
      )}
      <div className="mt-8">
        <Button variant="secondary" onClick={onClose}>
          Back to the studio
        </Button>
      </div>
    </div>
  );
};
