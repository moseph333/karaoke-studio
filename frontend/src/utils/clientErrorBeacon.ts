/**
 * Browser error reports sent to this server only: no cookies, no third-party script, and
 * no personal data. Kept apart from sending a note so the first screen does not load the
 * feedback dialog.
 */

import { browserSummary } from './browserSummary';
import { pageScreen, type PageScreen } from './pageScreen';

const MESSAGE_MAX = 2000;
const NOTE_MAX = 500;
const BEACON_MAX = 10;
const HEALTH = '/api/health';

export type ClientErrorKind = 'error' | 'rejection' | 'boundary' | 'video';

let cachedVersion = '';
let lastNote = '';
let beaconStarted = false;
let beaconsSent = 0;
const seenErrors = new Set<string>();

/** Remembers a failure the page just showed, so a later note can attach it. */
export function rememberReportNote(note: string): void {
  lastNote = cleanReportText(note, NOTE_MAX);
}

export function lastReportNote(): string {
  return lastNote;
}

export function cachedAppVersion(): string {
  return cachedVersion;
}

/** Forgets version, last note and beacon counts (tests). */
export function resetClientReports(): void {
  cachedVersion = '';
  lastNote = '';
  beaconStarted = false;
  beaconsSent = 0;
  seenErrors.clear();
}

export function cleanReportText(value: string, limit = MESSAGE_MAX): string {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.replace(/((?:https?:\/\/|\/)[^\s?#]*)(?:[?#][^\s]*)?/gi, '$1').slice(0, limit);
}

export async function appVersion(): Promise<string> {
  if (cachedVersion) return cachedVersion;
  try {
    const res = await fetch(HEALTH, { cache: 'no-store', credentials: 'omit' });
    if (!res.ok) return '';
    const data: unknown = await res.json();
    const found =
      data &&
      typeof data === 'object' &&
      typeof (data as { version?: unknown }).version === 'string'
        ? (data as { version: string }).version.trim()
        : '';
    if (found) cachedVersion = found;
    return found;
  } catch {
    return '';
  }
}

export interface ClientErrorReport {
  kind: ClientErrorKind;
  message: string;
  screen?: PageScreen;
}

/** Reports a browser-side failure. Never throws: a report must not make the page worse. */
export function reportClientError(report: ClientErrorReport): void {
  try {
    const message = cleanReportText(report.message);
    if (!message) return;
    const screen = report.screen ?? pageScreen();
    const key = `${report.kind}|${screen}|${message}`;
    if (seenErrors.has(key) || beaconsSent >= BEACON_MAX) return;
    seenErrors.add(key);
    beaconsSent += 1;
    rememberReportNote(message);
    const body = {
      kind: report.kind,
      message,
      screen,
      version: cachedVersion,
      browser: browserSummary(),
    };
    void fetch('/api/client-errors', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => {
      // The server is away; the page already has the failure
    });
    if (!cachedVersion) void appVersion();
  } catch {
    // A report never fails the work it is about
  }
}

function ignoreMessage(message: string): boolean {
  return (
    !message ||
    message === 'Script error.' ||
    /ResizeObserver loop/i.test(message) ||
    /AbortError/i.test(message)
  );
}

/** Listens for unhandled errors and rejections, once per page. */
export function startClientErrorBeacon(): void {
  if (beaconStarted || typeof window === 'undefined') return;
  beaconStarted = true;
  window.addEventListener('error', (event) => {
    const message = event.error instanceof Error ? event.error.message : event.message;
    if (ignoreMessage(message)) return;
    reportClientError({ kind: 'error', message });
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const message =
      reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : '';
    if (ignoreMessage(message)) return;
    reportClientError({ kind: 'rejection', message });
  });
}
