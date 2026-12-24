/**
 * Before the doors open: one button that checks what a night needs.
 *
 * The stage window and its sound, a YouTube search and one video copy, disk room, how
 * long the sign-in lasts, the guests' address and the microphone. Each line says what
 * it found, in words.
 */

import React, { useState } from 'react';
import { apiFetch } from '../../api';
import { searchShowVideos } from '../../utils/showVideos';
import { Button } from '../ui';

export interface ShowDoorsCheckProps {
  stageOpen: boolean;
  onOpenStage: () => void;
}

interface CheckLine {
  name: string;
  ok: boolean;
  said: string;
}

const COPY_WAIT_MS = 45_000;
const COPY_POLL_MS = 1000;

async function checkMic(): Promise<CheckLine> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return {
      name: 'Microphone',
      ok: false,
      said: 'This browser does not give a page a microphone.',
    };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    return { name: 'Microphone', ok: true, said: 'The microphone opens.' };
  } catch {
    return {
      name: 'Microphone',
      ok: false,
      said: 'The microphone did not open. Allow it for this site, then try again.',
    };
  }
}

async function checkHostSound(): Promise<boolean> {
  try {
    const audio = new Audio();
    audio.src =
      'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
    await audio.play();
    audio.pause();
    return true;
  } catch {
    return false;
  }
}

async function waitForCopy(videoId: string): Promise<CheckLine> {
  const started = Date.now();
  while (Date.now() - started < COPY_WAIT_MS) {
    const answer = await apiFetch(`/api/show/videos/${encodeURIComponent(videoId)}`);
    const body = answer.ok ? ((await answer.json()) as Record<string, unknown>) : {};
    if (body.status === 'ready') {
      return { name: 'Video copy', ok: true, said: 'The server has a copy of that video.' };
    }
    if (body.status === 'failed' || body.downloads === false) {
      return {
        name: 'Video copy',
        ok: false,
        said:
          body.downloads === false
            ? 'This server keeps no copies of videos.'
            : 'The server could not copy that video.',
      };
    }
    await new Promise((resolve) => setTimeout(resolve, COPY_POLL_MS));
  }
  return {
    name: 'Video copy',
    ok: false,
    said: 'The copy of that video did not finish in time.',
  };
}

export const ShowDoorsCheck: React.FC<ShowDoorsCheckProps> = ({ stageOpen, onOpenStage }) => {
  const [lines, setLines] = useState<CheckLine[] | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    const found: CheckLine[] = [];
    if (!stageOpen) onOpenStage();
    const hostSound = await checkHostSound();
    found.push({
      name: 'Stage window',
      ok: stageOpen && hostSound,
      said: !stageOpen
        ? 'No stage window yet. Open it, move it to the TV, and click in it once.'
        : hostSound
          ? 'The stage window is open. Click in it once so it can play sound.'
          : 'This browser held the sound back. Click once on this screen and in the stage window.',
    });

    try {
      const search = await searchShowVideos('dancing queen');
      const first = search[0];
      found.push({
        name: 'YouTube search',
        ok: Boolean(first),
        said: first
          ? `YouTube answered with “${first.title}”.`
          : 'YouTube answered with no videos.',
      });
      if (first) {
        const copy = await apiFetch(`/api/show/videos/${encodeURIComponent(first.id)}/fetch`, {
          method: 'POST',
        });
        if (copy.status === 409) {
          found.push({
            name: 'Video copy',
            ok: false,
            said: 'This server keeps no copies of videos.',
          });
        } else if (!copy.ok) {
          found.push({
            name: 'Video copy',
            ok: false,
            said: 'The server could not start a copy of that video.',
          });
        } else {
          found.push(await waitForCopy(first.id));
        }
      }
    } catch {
      found.push({
        name: 'YouTube search',
        ok: false,
        said: 'YouTube could not be searched from here.',
      });
    }

    try {
      const ready = await apiFetch('/api/show/ready');
      const body = ready.ok ? ((await ready.json()) as Record<string, unknown>) : {};
      const free = typeof body.disk_free_mb === 'number' ? body.disk_free_mb : null;
      found.push({
        name: 'Disk room',
        ok: body.disk_ok !== false,
        said:
          free === null
            ? 'The server did not say how much disk is free.'
            : `${free} MB free on the server.`,
      });
    } catch {
      found.push({ name: 'Disk room', ok: false, said: 'The server did not answer.' });
    }

    found.push({
      name: 'Guests’ address',
      ok: Boolean(window.location.origin),
      said: `Guests open ${window.location.origin}.`,
    });

    try {
      const status = await apiFetch('/api/auth/status');
      const body = status.ok ? ((await status.json()) as Record<string, unknown>) : {};
      const left =
        typeof body.show_expires_in === 'number'
          ? body.show_expires_in
          : typeof body.expires_in === 'number'
            ? body.expires_in
            : null;
      found.push({
        name: 'Sign-in',
        ok: left === null || left > 12 * 3600,
        said:
          left === null
            ? 'This server needs no sign-in, or the sign-in does not say how long it lasts.'
            : left > 12 * 3600
              ? `The sign-in lasts another ${Math.round(left / 3600)} hours.`
              : 'The sign-in ends within twelve hours. Sign in again before the night.',
      });
    } catch {
      found.push({
        name: 'Sign-in',
        ok: false,
        said: 'The server did not say how long sign-in lasts.',
      });
    }

    found.push(await checkMic());
    setLines(found);
    setBusy(false);
  };

  return (
    <section aria-labelledby="show-doors-heading" className="space-y-3">
      <h2 id="show-doors-heading" className="ks-display text-[24px] font-black text-theme-text">
        Before the doors open
      </h2>
      <Button
        variant="secondary"
        className="min-h-[44px]"
        onClick={() => void run()}
        disabled={busy}
      >
        {busy ? 'Checking…' : 'Check the night'}
      </Button>
      {lines && (
        <ul className="divide-y divide-theme-border-subtle">
          {lines.map((line) => (
            <li key={line.name} className="py-2">
              <p className="text-base font-semibold text-theme-text">{line.name}</p>
              <p className={`text-sm ${line.ok ? 'text-theme-text-muted' : 'text-theme-warning'}`}>
                {line.said}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
