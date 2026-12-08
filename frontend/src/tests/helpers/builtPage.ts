/**
 * A built page, for tests of what the app does when the server serves a newer build
 * (`utils/build`): the page a test runs in loads a hashed entry script, as a production
 * page does, and `GET /` answers the index.html of whichever build the test says is served.
 */

export const OLD_BUILD = '/assets/index-old111.js';
export const NEW_BUILD = '/assets/index-new222.js';
export const NEWER_BUILD = '/assets/index-new333.js';

/** The index.html of a build. */
export const pageOf = (entry: string) =>
  '<!doctype html><html><head>' +
  `<script type="module" crossorigin src="${entry}"></script></head>` +
  '<body><div id="root"></div></body></html>';

/** Makes this test's page one that loaded `entry`. Undo with `leaveBuiltPage`. */
export function runBuild(entry: string): void {
  leaveBuiltPage();
  const script = document.createElement('script');
  script.type = 'module';
  script.setAttribute('src', entry);
  document.head.appendChild(script);
}

export function leaveBuiltPage(): void {
  document.head.querySelectorAll('script[type="module"]').forEach((script) => script.remove());
}

/** The answer to `GET /` while the server serves `entry`. */
export function servedPage(entry: string): Response {
  return new Response(pageOf(entry), { headers: { 'Content-Type': 'text/html' } });
}

/** Whether a request is the one that reads the served build. */
export const asksForPage = (input: RequestInfo | URL): boolean => String(input) === '/';

let visibility: DocumentVisibilityState = 'visible';

/** Lets a test say whether the page is looked at. Undo with `releaseVisibility`. */
export function holdVisibility(): void {
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
}

export function releaseVisibility(): void {
  delete (document as { visibilityState?: unknown }).visibilityState;
}

/** The page goes out of sight (the phone is locked) or comes back, as the browser says it. */
export function setVisible(visible: boolean): void {
  visibility = visible ? 'visible' : 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
}
