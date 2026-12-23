# Browser tests

Karaoke Studio in real browsers, with [Playwright](https://playwright.dev). The unit suites
(`pytest`, Vitest in jsdom) cannot see layout, real audio, two windows talking to each
other, cookies on the requests a page makes by itself, the service worker, or another
browser engine. These tests can, and they run against the built frontend served by the real
backend over the demo library (`backend/tools/seed_demo.py`): no network, models or GPU.

## Running them

```bash
(cd frontend && npm ci && npm run build)     # the tests serve frontend/dist
cd browser-tests
npm ci
npx playwright install chromium firefox webkit   # once; add --with-deps on Ubuntu or Debian
npm test                                     # every browser
npm run test:chromium                        # desktop Chromium only, the quickest loop
npx playwright test tests/show.spec.ts --project=chromium --headed
npm run report                               # the last run's HTML report (CI keeps one too)
```

`npm test` starts three studios itself (`serve.sh`) and stops them afterwards: an open one on
port 8811 and one behind a studio, a show and an owner passphrase on port 8812, each over a
fresh demo library, and one with no songs at all on port 8813 (`EMPTY_LIBRARY=1`), as a
studio is on its first day; each has a temporary data folder. Tests that add to a library
(the demo song, a favourite) use the third, so the songs the other tests count stay as they
are. A show's night is kept on the server, one per room with one host screen, so a test that
opens a host screen opens it in a room of its own: `page.goto(showAt())`. Locally it uses studios already listening on those
ports, so start them once with `sh serve.sh 8811` to save the start-up on every run (after
rebuilding the frontend nothing needs restarting: the server reads `frontend/dist` per
request).

- **Which ports:** 8811 to 8813, or three from `BROWSER_TESTS_PORT` on
  (`BROWSER_TESTS_PORT=8911 npm run test:chromium` uses 8911 to 8913). A second checkout
  running at the same time (another worktree) needs ports of its own: a run uses studios
  already listening on its ports, so it would otherwise test the first checkout's build
  without saying so.
- **Which Python:** `$PYTHON`, else the repo's `venv/bin/python`, else `python3`.
- **Which Chromium:** Playwright's own build, or a browser already installed with
  `BROWSER_CHANNEL=chrome npm run test:chromium` (useful where Playwright's builds do not
  run; its WebKit runs only on Ubuntu, Debian, macOS and Windows).

### WebKit where Playwright's build does not run

On Fedora, Arch and other systems Playwright's WebKit has no build for, run it in
Playwright's own image against studios started on this computer. The image's version must
be the `@playwright/test` version in `package.json`:

```bash
sh serve.sh 8811 &                        # the open studio
APP_PASSWORD=browser-tests-studio SHOW_PASSWORD=browser-tests-show \
  ADMIN_PASSWORD=browser-tests-owner sh serve.sh 8812 &   # the locked one
EMPTY_LIBRARY=1 sh serve.sh 8813 &        # the one with no songs
podman run --rm --network host --security-opt label=disable -v "$PWD:/work" -w /work \
  mcr.microsoft.com/playwright:v1.65.1-noble \
  npx playwright test --project=webkit --project=webkit-phone
```

(`docker run` takes the same arguments without `--security-opt`.)

## What runs where

| Project                    | Runs                           | Why                                           |
| -------------------------- | ------------------------------ | --------------------------------------------- |
| `chromium`                 | everything not marked `@phone` | playback, two windows, offline, budgets, axe  |
| `chromium-phone` (Pixel 7) | `@phone`                       | layout on a touch screen                      |
| `firefox`, `webkit`        | `@everywhere`                  | the screens load, lay out, sign in and answer |
| `webkit-phone` (iPhone 14) | `@phone`                       | the engine of every browser on an iPhone      |

Mark a test `@everywhere` when it needs nothing Chromium-only (the autoplay switch, a
pop-up window, offline mode), and `@phone` when it is about a phone's layout.

## What every test checks without saying so

`tests/support/fixtures.ts` watches each window of a test. A test fails when a page throws,
logs an error, breaks the content security policy, or gets a 4xx/5xx or no answer from the
studio. A test that causes one on purpose says which:

```ts
test.use({ expectedProblems: /\b401\b|\b403\b/ });
```

That is one pattern, never a list: Playwright reads a two-item array given to `test.use` as
a value plus its options.

## Writing one

- Find controls the way a person does: `getByRole` with the accessible name. Names come from
  the DOM, not from the capitals the stylesheet draws.
- Wait with `expect(...)` and `expect.poll(...)`, never with a fixed pause, and never click
  something on the live stage while a song plays: the stage redraws every frame. Seek with a
  timeline line or the position slider.
- After a test moves the focus (a Tab press, `locator.focus()`), WebKit scrolls the newly
  focused control into view from a zero-delay timer, not during the call as Chromium does.
  Where the control is and how far the page has scrolled are therefore not settled when the
  call returns. Read them with a retrying `expect` (`expect.poll`; `toBeInViewport` says the
  page has scrolled, not that nothing is drawn over the control). A single read inside
  `page.evaluate` is sound only after `await new Promise((r) => setTimeout(r, 0))`, which
  runs after WebKit's timer, and only where the test's own call moved the focus and the page
  does not scroll smoothly (the Tab walk in `tests/phone.spec.ts`). A focus the app moves by
  itself may come a frame later, and the timeline's line list scrolls smoothly: both need
  the retrying form.
- The demo library is shared by every test of a run. Tests read it; one that changes a song
  should use a song no other test opens, and one that needs sign-in uses the locked studio
  (`LOCKED` in `tests/support/servers.ts`).
- YouTube is not reachable from a test, and refuses to embed on `127.0.0.1` anyway, so shows
  are tested with library songs.
- `toHaveJSProperty` and axe (`support/axe.ts`) look from the page's own world, every other
  assertion from Playwright's. In Playwright's Firefox (1.65, Firefox 159) a page crashes
  ("Page crashed") when the name an element takes from `aria-labelledby` is read from both:
  a region found with `getByRole('region', { name })` and then, itself or something inside
  it, checked with `toHaveJSProperty`, or the page checked with axe. A blank page with one
  labelled `<section>` shows it; the studio has no part in it. So in a test tagged
  `@everywhere`, read a property with `locator.evaluate(...)` inside `expect.poll`, and run
  axe in a test without the tag (Chromium alone), as `accessibility.spec.ts` does.
- The delivery budgets in `tests/delivery.spec.ts` are ceilings. Raise one only as a
  decision, in the commit that makes the visit heavier.

## In CI

`.github/workflows/browser.yml` runs all of it on every pull request and on `main`, with one
retry, and keeps the HTML report and the traces of failed tests as the `browser-test-report`
artifact (`npx playwright show-trace <trace.zip>` replays one). It is deliberately not part
of `ci.yml`: the host's updater deploys a commit once `ci.yml` has passed on it, so a red or
flaky browser run never holds a deploy back. Treat a red run as a bug report all the same.
