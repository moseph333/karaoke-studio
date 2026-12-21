/**
 * Whether this page can reach its server.
 *
 * A browser says nothing useful when a request gets no answer: the page keeps its last
 * screen and the request fails with "Failed to fetch" (or "Load failed", by browser). Here
 * `apiFetch` reports each request that got no answer and each that got one. A request without
 * an answer is checked once against `GET /api/health` before the server is called
 * unreachable, since one dropped request is not a lost connection; from then on the check
 * repeats, further apart each time, until the server answers. `useConnectionNotice` shows
 * the state, and a failed request carries `CONNECTION_LOST_MESSAGE` in place of the
 * browser's own words.
 *
 * A proxy answering for a server that is down (502, 504, as during an update's restart)
 * counts as no answer; the check decides, so a slow request that timed out at the proxy
 * while the server is up shows nothing.
 */

export const CONNECTION_LOST_MESSAGE =
  "Can't reach the server. Check the connection and try again.";

/** Thrown by `apiFetch` for a request the network did not carry. */
export class ConnectionError extends TypeError {
  readonly cause: unknown;

  constructor(cause: unknown) {
    super(CONNECTION_LOST_MESSAGE);
    this.name = 'ConnectionError';
    this.cause = cause;
  }
}

const CHECK_URL = '/api/health';
const CHECK_TIMEOUT_MS = 5000;
/** The waits between checks while the server is unreachable; the last one repeats. */
export const CHECK_DELAYS_MS = [2000, 4000, 8000, 15000];

let reachable = true;
// From the first request without an answer until the server answers again
let watching = false;
// When that request went unanswered (`performance.now()`): an answer only counts for a
// request sent after it
let watchingSince = 0;
let checking = false;
let failedChecks = 0;
let timer: number | undefined;
let listening = false;
const listeners = new Set<() => void>();

function setReachable(next: boolean): void {
  if (reachable === next) return;
  reachable = next;
  listeners.forEach((listener) => listener());
}

function stopTimer(): void {
  if (timer !== undefined) window.clearTimeout(timer);
  timer = undefined;
}

/**
 * The studio's own 503: it answers, but could not read its song library. A proxy's 502 or
 * 503 for a server that is down carries no such body, and still counts as no answer.
 */
async function saysItsLibraryIsUnread(res: Response): Promise<boolean> {
  if (res.status !== 503) return false;
  try {
    const body: unknown = await res.json();
    return (
      typeof body === 'object' &&
      body !== null &&
      (body as { library?: unknown }).library === 'unread'
    );
  } catch {
    return false;
  }
}

// Asked of the server itself, never of `navigator.onLine`: a studio run on this computer
// answers with no network at all
async function serverAnswers(): Promise<boolean> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  try {
    const res = await fetch(CHECK_URL, { cache: 'no-store', signal: controller.signal });
    return res.ok || (await saysItsLibraryIsUnread(res));
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function check(): Promise<void> {
  stopTimer();
  // A hidden tab waits: it checks as soon as it is looked at again
  if (!watching || checking || document.visibilityState === 'hidden') return;
  checking = true;
  const answered = await serverAnswers();
  checking = false;
  if (!watching) return; // a request was answered meanwhile
  if (answered) {
    watching = false;
    setReachable(true);
    return;
  }
  setReachable(false);
  const wait = CHECK_DELAYS_MS[Math.min(failedChecks, CHECK_DELAYS_MS.length - 1)];
  failedChecks += 1;
  timer = window.setTimeout(() => void check(), wait);
}

/** Checks now instead of at the next wait: the network came back, or the tab did. */
function checkNow(): void {
  if (!watching) return;
  failedChecks = 0;
  void check();
}

function listen(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  window.addEventListener('offline', noteNoAnswer);
  window.addEventListener('online', checkNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkNow();
  });
}

/** A request got no answer from the server. */
export function noteNoAnswer(): void {
  if (watching) return;
  watching = true;
  watchingSince = performance.now();
  failedChecks = 0;
  void check();
}

/**
 * A request sent at `sentAt` (`performance.now()`) got an answer from the server, whatever
 * it said. An answer to a request sent before the trouble began says nothing about now: it
 * was already on its way when the connection went.
 */
export function noteAnswer(sentAt: number): void {
  if (!watching || sentAt < watchingSince) return;
  watching = false;
  stopTimer();
  setReachable(true);
}

export function isServerReachable(): boolean {
  return reachable;
}

/** Calls listener whenever `isServerReachable()` changes; returns the way to stop. */
export function subscribeToConnection(listener: () => void): () => void {
  listen();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Back to a reachable server with no check under way; for tests. */
export function resetConnection(): void {
  stopTimer();
  watching = false;
  watchingSince = 0;
  checking = false;
  failedChecks = 0;
  reachable = true;
}
