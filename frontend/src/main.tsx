/**
 * Frontend Application Root Entry Point
 *
 * Mounts the React application tree with StrictMode, top-level ErrorBoundary,
 * and ToastProvider into the root DOM element. Starts listening for
 * the browser's install offer and registers the offline service worker (production builds).
 * The studio, dialogs and command palette are separate chunks, fetched once the first screen
 * is idle (deferredScreens.ts).
 *
 * `/?stage=1` is a stage window (the stage alone, for a second screen): it mounts
 * `StageWindow` in place of the app, which would otherwise sign in, poll, offer updates and
 * save stage settings from a window that only shows what the studio's window sends it.
 * `/?show=1` is a show's host screen (the queue of a karaoke night): it mounts `ShowApp`,
 * which signs in and has no library to edit. `/?remote=1` is that screen's remote, the
 * host's phone at the bar: it mounts `RemoteApp`. `/?join=CODE` is a guest's phone: while
 * its page loads it shows `JoinOpening`, and one that does not arrive says so in plain
 * words (`JoinDidNotOpen`) instead of the studio's error screen. `/?sheet=<song id>` is a
 * song's chord and lyric sheet, to read or print: it mounts `SheetPage`, which asks for the
 * studio's sign-in as the studio does.
 */

import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { getAuthToken, getShowToken } from './api';
import { ErrorBoundary } from './components/ErrorBoundary';
import { JoinDidNotOpen, JoinOpening } from './components/join/JoinOpening';
import { ToastProvider } from './hooks/useToast';
import { startClientErrorBeacon } from './utils/clientErrorBeacon';
import { startInstallPromptCapture } from './utils/installPrompt';
import { registerServiceWorker } from './utils/serviceWorker';
import { isShowUrl, isStageWindowUrl } from './utils/stageLink';
import { joinCode, slipsCode } from './utils/joinLink';
import { isRemoteUrl } from './utils/remoteLink';
import { sheetSongId } from './utils/sheetLink';
import {
  JoinApp,
  preloadDeferredScreens,
  RemoteApp,
  SheetPage,
  ShowApp,
  SlipsSheet,
  StageWindow,
} from './deferredScreens';
import './fonts.css';
import './index.css';

const isStageWindow = isStageWindowUrl(window.location.search);
// A guest's phone, opened from a venue's QR (`/?join=CODE`): the sign-up page and nothing
// else. And the sheet of slips that carries the code, to print (`/?slips=CODE`)
const guestCode = isStageWindow ? null : joinCode(window.location.search);
const sheetCode = isStageWindow || guestCode ? null : slipsCode(window.location.search);
const isGuestPage = Boolean(guestCode || sheetCode);
// A song's chord and lyric sheet, in place of the studio
const sheetSong = isStageWindow || isGuestPage ? null : sheetSongId(window.location.search);
// The remote of a show: the host's phone, which asks the host screen and plays nothing
const isRemote =
  !isStageWindow && !isGuestPage && !sheetSong && isRemoteUrl(window.location.search);
// A show's host screen: the queue of a karaoke night, in place of the library and studio.
// A browser signed in for the show only (a venue's) has nothing else to open, so the app's
// own address is the host screen there too
const isShow =
  !isStageWindow &&
  !isGuestPage &&
  !sheetSong &&
  !isRemote &&
  (isShowUrl(window.location.search) || (Boolean(getShowToken()) && !getAuthToken()));

// Browser errors go to this server only: no cookies, no third-party script
startClientErrorBeacon();
// Before React mounts: the browser can offer installation as soon as the page loads
if (!isStageWindow && !isGuestPage) startInstallPromptCapture();
// Not on a guest's phone: it came for one page, and is offered nothing to install or keep
if (!isGuestPage) registerServiceWorker();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {/* A guest's phone is told in plain words, not with the studio's error screen */}
    <ErrorBoundary
      fallback={
        isGuestPage ? ({ reloadPage }) => <JoinDidNotOpen onRetry={reloadPage} /> : undefined
      }
    >
      <ToastProvider>
        {isStageWindow ? (
          <Suspense fallback={null}>
            <StageWindow />
          </Suspense>
        ) : guestCode ? (
          <Suspense fallback={<JoinOpening />}>
            <JoinApp code={guestCode} />
          </Suspense>
        ) : sheetCode ? (
          <Suspense fallback={null}>
            <SlipsSheet code={sheetCode} />
          </Suspense>
        ) : sheetSong ? (
          <Suspense fallback={null}>
            <SheetPage songId={sheetSong} />
          </Suspense>
        ) : isRemote ? (
          <Suspense fallback={null}>
            <RemoteApp />
          </Suspense>
        ) : isShow ? (
          <Suspense fallback={null}>
            <ShowApp />
          </Suspense>
        ) : (
          <App />
        )}
      </ToastProvider>
    </ErrorBoundary>
  </React.StrictMode>
);

// After the first render is under way: nothing on the first screen waits for these
if (!isStageWindow && !isShow && !isRemote && !isGuestPage && !sheetSong) preloadDeferredScreens();
