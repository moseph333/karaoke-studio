/**
 * First-party feedback: a note sent to this server only, with the version, screen and
 * browser the person can read before sending. Query strings are stripped so a join code
 * is not sent. Browser errors go through `clientErrorBeacon`.
 */

import { apiFetch, readApiError } from '../api';
import type { RequestBody } from '../apiSchema';
import { browserSummary } from './browserSummary';
import { appVersion, cleanReportText, lastReportNote } from './clientErrorBeacon';
import { pageScreen, type PageScreen } from './pageScreen';

const NOTE_MAX = 500;

export type FeedbackKind = 'feedback' | 'problem';

export interface ReportContext {
  screen: PageScreen;
  version: string;
  browser: string;
  note: string;
}

export {
  cleanReportText,
  lastReportNote,
  rememberReportNote,
  reportClientError,
  resetClientReports,
  startClientErrorBeacon,
} from './clientErrorBeacon';
export type { ClientErrorKind, ClientErrorReport } from './clientErrorBeacon';

/** What a note will carry, for the person to read before sending. */
export async function reportContext(
  screen: PageScreen = pageScreen(),
  note = lastReportNote()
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
  const context = await reportContext(
    options.screen ?? pageScreen(),
    options.note ?? lastReportNote()
  );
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
