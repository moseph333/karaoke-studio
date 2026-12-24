/**
 * A clock for the host screen that does not depend on the page's own timers.
 *
 * A covered or minimised window has its `setInterval` and `setTimeout` slowed to about
 * once a minute. The heartbeat, cheers, count-in, wheel and applause meter still have to
 * finish on time, so they ask this clock: a worker ticks every 250 ms, a late tick still
 * runs whatever is due, and coming back to the page runs it at once.
 */

type Tick = () => void;

const TICK_MS = 250;

const listeners = new Set<Tick>();
let timer: ReturnType<typeof setInterval> | null = null;
let worker: Worker | null = null;
let watching = false;

function fire(): void {
  for (const listener of [...listeners]) listener();
}

function startWorker(): void {
  if (worker || typeof Worker === 'undefined') return;
  try {
    // Same origin: the page's Content-Security-Policy allows `worker-src 'self'` only
    worker = new Worker('/show-clock.js');
    worker.onmessage = () => fire();
    worker.onerror = () => {
      worker?.terminate();
      worker = null;
    };
  } catch {
    worker = null;
  }
}

function watchPage(): void {
  if (watching || typeof document === 'undefined') return;
  watching = true;
  const wake = () => fire();
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('pageshow', wake);
  window.addEventListener('focus', wake);
}

function ensure(): void {
  watchPage();
  startWorker();
  if (timer === null) timer = setInterval(fire, TICK_MS);
}

function releaseIfIdle(): void {
  if (listeners.size > 0) return;
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  worker?.terminate();
  worker = null;
}

/** Calls `tick` about four times a second until the returned function is called. */
export function onShowTick(tick: Tick): () => void {
  listeners.add(tick);
  ensure();
  return () => {
    listeners.delete(tick);
    releaseIfIdle();
  };
}

/** Runs `fn` once `ms` have passed, even if the page's timers are slowed. */
export function afterShowMs(ms: number, fn: () => void): () => void {
  const until = Date.now() + Math.max(0, ms);
  let done = false;
  const run = () => {
    if (done || Date.now() < until) return;
    done = true;
    clearTimeout(pageTimer);
    stop();
    fn();
  };
  const pageTimer = setTimeout(run, Math.max(0, ms));
  const stop = onShowTick(run);
  return () => {
    done = true;
    clearTimeout(pageTimer);
    stop();
  };
}

/** Calls `fn` every `ms`, catching up when a tick arrives late. */
export function everyShowMs(ms: number, fn: () => void): () => void {
  let next = Date.now() + Math.max(0, ms);
  const tick = () => {
    const now = Date.now();
    if (now < next) return;
    next = now + Math.max(0, ms);
    fn();
  };
  const pageTimer = setInterval(tick, Math.max(0, ms));
  const stop = onShowTick(tick);
  return () => {
    clearInterval(pageTimer);
    stop();
  };
}
