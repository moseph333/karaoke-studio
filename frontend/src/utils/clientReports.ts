/**
 * First-party feedback and browser error reports: sent to this server only, with no cookies
 * on the error beacon, no third-party script, and no personal data. Query strings are
 * stripped on the way out as well as on the server, so a join code is not sent.
 */

import { apiFetch, readApiError } from '../api';
import type { RequestBody } from '../apiSchema';
import { browserSummary } from './browserSummary';
import { pageScreen, type PageScreen } from './pageScreen';

const MESSAGE_MAX = 2000;
const NOTE_MAX = 500;
const BEACON_MAX = 10;
const HEALTH = '/api/health';

export type FeedbackKind = 'feedback' | 'problem';
export type ClientErrorKind = 'error' | 'rejection' | 'boundary' | 'video';

export interface ReportContext {
  screen: PageScreen;
  version: string;
  browser: string;
  note: string;
}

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

async function appVersion(): Promise<string> {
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

/** What a note will carry, for the person to read before sending. */
export async function reportContext(
  screen: PageScreen = pageScreen(),
  note = lastNote
): Promise<ReportContext> {
  return {
    screen,
    version: await appVersion(),
    browser: browserSummary(),
    note: cleanReportText(note, NOTE_MAX),
  };
}

export interface SendFeedbackOptions {
  kind: FeedbackKind;
  message: string;
  screen?: PageScreen;
  note?: string;
  /** A guest's join code: sent without cookies, as the rest of a guest's page is. */
  joinCode?: string;
}

/** Sends a note to the person who runs this server. Throws with a sentence on failure. */
export async function sendFeedback(options: SendFeedbackOptions): Promise<void> {
  const context = await reportContext(options.screen ?? pageScreen(), options.note ?? lastNote);
  const body = {
    kind: options.kind,
    message: cleanReportText(options.message),
    screen: context.screen,
    version: context.version,
    browser: context.browser,
    note: context.note,
  } satisfies RequestBody<'/api/feedback', 'post'>;
  if (!body.message) throw new Error('Write a short note before sending.');

  let res: Response;
  if (options.joinCode) {
    res = await fetch('/api/feedback', {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json', 'X-Join-Code': options.joinCode },
      body: JSON.stringify(body),
    });
  } else {
    res = await apiFetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }
  if (!res.ok) {
    throw new Error(await readApiError(res, 'The note could not be sent. Try again.'));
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
    } satisfies RequestBody<'/api/client-errors', 'post'>;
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
