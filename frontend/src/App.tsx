/**
 * Karaoke Studio Main Application Shell
 *
 * Root orchestrator coordinating intake (search/upload), background processing
 * state transitions, active studio dashboard, global keyboard shortcuts, and dialog modals.
 */

import React, { Suspense, useState, useEffect, useCallback, useRef } from 'react';
import { TrackSearch, type UploadsToFind } from './components/TrackSearch';
import { StudioHeader } from './components/StudioHeader';
import { ProcessingView } from './components/ProcessingView';
import { AlbumTrackPicker } from './components/album/AlbumTrackPicker';
import { WhatsNewBanner } from './components/WhatsNewBanner';
import { WhatsNewPage } from './components/WhatsNewPage';
import { RenderProgressAnnouncer } from './components/RenderProgressAnnouncer';
import { StudioModals } from './components/StudioModals';
import { InstallAppDialog } from './components/InstallAppDialog';
import { StudioSkeleton, WhenShown } from './components/studio/StudioSkeleton';
import { showStageOnPhone } from './components/studio/workspacePanels';
import {
  AchievementsDialog,
  GuideTour,
  ServerSettingsDialog,
  ServerStatsDialog,
  StudioWorkspace,
  TransportDock,
} from './deferredScreens';
import { adminPageAt, urlWithoutAdminParam, type AdminPage } from './utils/adminLink';
import { opensWhatsNew, urlWithWhatsNew, urlWithoutWhatsNew } from './utils/whatsNewLink';
import { LyricLine, ProjectState, SyncDisplayMode, StudioWorkspaceTab } from './types';
import type { EditedMetadata } from './components/EditMetadataModal';
import { useProjectChords } from './hooks/useProjectChords';
import { useVocalRangeBackfill } from './hooks/useVocalRangeBackfill';
import { useTrackIntake } from './hooks/useTrackIntake';
import { useQualityJobs } from './hooks/useQualityJobs';
import { apiFetch, readApiError } from './api';
import { useProjectPolling } from './hooks/useProjectPolling';
import { useRenderOutcomeToast } from './hooks/useRenderOutcomeToast';
import { useFirstSongGuide } from './hooks/useFirstSongGuide';
import { useGuideActions } from './hooks/useGuideActions';
import { isUploadedSong, retryInput, uploadSearchWords } from './utils/processingErrors';
import type { HelpTab } from './utils/guideActions';
import { helpOpeningTab } from './utils/guideActions';
import type { GuideRequest } from './utils/guideStops';
import { useToast } from './hooks/useToast';
import { useUpdatePrompt } from './hooks/useUpdatePrompt';
import { useServerUpdatePrompt } from './hooks/useServerUpdatePrompt';
import { useWhatsNewBanner } from './hooks/useWhatsNewBanner';
import { useUpdateDrainNotice } from './hooks/useUpdateDrainNotice';
import { useConnectionNotice } from './hooks/useConnectionNotice';
import { useInstallPrompt } from './hooks/useInstallPrompt';
import { PROJECT_PARAM, useProjectHistory } from './hooks/useProjectHistory';
import { isInputElement, isModalActive, useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useStudioAudio } from './hooks/useStudioAudio';
import { useStableHandlers } from './hooks/useStableHandlers';
import { PlaybackClockContext } from './hooks/usePlaybackClock';
import { useStudioAuth } from './hooks/useStudioAuth';
import { useVisualTheme } from './hooks/useVisualTheme';
import { useMixController } from './hooks/useMixController';
import { useStudioCommands } from './hooks/useStudioCommands';
import { usePractice } from './hooks/usePractice';
import { useGuideCommands } from './hooks/useGuideCommands';
import { useWaveformPeaksState } from './hooks/useWaveformPeaks';
import { renderStyleConfig } from './utils/renderRequest';
import { CommandPaletteProvider } from './components/commandPalette/CommandPaletteProvider';
import { ErrorBoundary } from './components/ErrorBoundary';
import { cn } from './utils/cn';
import { hasVocalLevels } from './utils/vocalLevels';
import { isFavorite, saveFavorite } from './utils/favorites';
import { canChangeSong } from './utils/songOwner';
import { requestDemoSong } from './utils/demoSong';
import { stillBeingMade, watchSong } from './utils/readyNotice';
import { useReadyNotice } from './hooks/useReadyNotice';
import { useAchievementNotices } from './hooks/useAchievements';
import { noteFavorite, noteMark, noteSongOpened } from './utils/achievementLog';
import { focusQuietly } from './utils/focusIntent';
import { pageTitle } from './utils/pageTitle';
import { rememberReportNote } from './utils/clientErrorBeacon';
import { SHARE_PARAMS, sharedIntakeQuery, urlWithoutShareParams } from './utils/sharedLink';
import {
  SHORTCUT_PARAM,
  forgetLastProject,
  launchShortcut,
  readLastProject,
  rememberLastProject,
  urlWithoutShortcut,
} from './utils/appShortcut';
import type { AudioPlaybackError } from './utils/audioErrors';
import type { RequestBody } from './apiSchema';
import { appScreen } from './utils/appScreen';

export const AppContent: React.FC = () => {
  const { toast } = useToast();
  useUpdatePrompt();
  useServerUpdatePrompt();
  useUpdateDrainNotice();
  useConnectionNotice();
  const { project, setProject, isReconnecting, retryPolling } = useProjectPolling(null);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isLyricsDirty, setIsLyricsDirty] = useState(false);
  const saveLyricsRef = useRef<(() => Promise<void>) | null>(null);
  // Read by handlers defined before the chord history: whether edits are waiting to be saved
  const unsavedEditsRef = useRef(false);
  const [showStudioDeleteModal, setShowStudioDeleteModal] = useState(false);
  const [showStudioEditModal, setShowStudioEditModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  // Help opens on its shortcut list (on what the studio can do, where there is no keyboard),
  // except from guidance that points at "Fix a problem"
  const [helpTab, setHelpTab] = useState<HelpTab>(helpOpeningTab);
  const toggleHelp = useCallback(() => {
    setHelpTab(helpOpeningTab());
    setShowHelpModal((prev) => !prev);
  }, []);
  const [showCheckup, setShowCheckup] = useState(false);
  // What the guide is pointing at: a tour of this screen or one control. Only ever asked for
  const [guide, setGuide] = useState<GuideRequest | null>(null);
  const endGuide = useCallback(() => setGuide(null), []);
  const [showInstallSteps, setShowInstallSteps] = useState(false);
  // The owner's pages, Server settings and Server stats, one open at a time. `/?admin=1`
  // opens the settings and `/?admin=stats` the stats (links the owner can keep); the
  // parameter then leaves the address. Their code is fetched the first time one opens.
  const [serverPage, setServerPage] = useState<AdminPage | null>(() =>
    adminPageAt(window.location.search)
  );
  // The What's new page: `/?whats-new=1`, Help, the palette and the banner open it
  const [whatsNewOpen, setWhatsNewOpen] = useState(() => opensWhatsNew(window.location.search));
  const openWhatsNew = useCallback(() => {
    setShowHelpModal(false);
    setWhatsNewOpen(true);
    const next = urlWithWhatsNew(window.location);
    const here = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (here !== next) window.history.pushState(window.history.state, '', next);
  }, []);
  const closeWhatsNew = useCallback(() => {
    setWhatsNewOpen(false);
    window.history.replaceState(window.history.state, '', urlWithoutWhatsNew(window.location));
  }, []);
  useEffect(() => {
    const onPop = () => setWhatsNewOpen(opensWhatsNew(window.location.search));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const [serverPagesOpened, setServerPagesOpened] = useState(serverPage !== null);
  if (serverPage && !serverPagesOpened) setServerPagesOpened(true);
  const closeServerPage = useCallback(() => setServerPage(null), []);
  useEffect(() => {
    if (!adminPageAt(window.location.search)) return;
    window.history.replaceState(window.history.state, '', urlWithoutAdminParam(window.location));
  }, []);
  // The list of achievements. Its code is fetched the first time it opens.
  const [showAchievements, setShowAchievements] = useState(false);
  const [achievementsOpened, setAchievementsOpened] = useState(false);
  if (showAchievements && !achievementsOpened) setAchievementsOpened(true);
  const openAchievements = useCallback(() => setShowAchievements(true), []);
  const openInstallSteps = useCallback(() => setShowInstallSteps(true), []);
  const installApp = useInstallPrompt(openInstallSteps);

  // Mobile Studio Workspace Navigation State (Stage / Timeline / Mix)
  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState<StudioWorkspaceTab>('stage');
  const [trackedProjectId, setTrackedProjectId] = useState<string | undefined>(project?.id);

  // Reset to 'stage' and close the song's dialogs synchronously when switching active
  // projects or resetting
  if (trackedProjectId !== project?.id) {
    setTrackedProjectId(project?.id);
    setActiveWorkspaceTab('stage');
    setShowCheckup(false);
    setGuide(null);
    // A dialog left open over one song (Back was pressed, the song was switched from the
    // palette) must not reopen over the library or the next song
    setIsExportOpen(false);
    setShowStudioEditModal(false);
    setShowStudioDeleteModal(false);
  }

  // Stage look & preview toggles, remembered across reloads
  const theme = useVisualTheme(undefined, { persist: true });
  const { showVisualizer, showChordBar } = theme;

  // Authentication & Friend Profile Hook
  const {
    showAuthModal,
    setShowAuthModal,
    currentUser,
    authToken,
    handleAuthSuccess,
    authRequired,
    adminEnabled,
    isAuthLocked,
    signOut,
  } = useStudioAuth();

  const whatsNewBanner = useWhatsNewBanner(!showAuthModal, whatsNewOpen);

  // Achievements are the nickname's own: what it earns is said once, in a toast
  useAchievementNotices({ user: currentUser, enabled: !showAuthModal, onSee: openAchievements });

  // Audio Playback Hook
  const audio = useStudioAudio(project);
  const { audioRef, duration, isPlaying, isMuted, setIsPlaying } = audio;
  const { queueSeek } = audio;

  // Fetches a song in full, then opens it; a failure says so and stays put. The song asked
  // for last wins, whichever reply arrives first.
  const [openingProjectId, setOpeningProjectId] = useState<string | null>(null);
  const openingRef = useRef<string | null>(null);
  const fetchAndOpenProject = useCallback(
    (
      projectId: string,
      {
        seekTime,
        onFailed,
        onMissing,
      }: { seekTime?: number; onFailed?: () => void; onMissing?: () => void } = {}
    ) => {
      setActiveWorkspaceTab('stage');
      openingRef.current = projectId;
      setOpeningProjectId(projectId);
      apiFetch(`/api/project/${projectId}`)
        .then(async (res) => {
          // Signed out: the sign-in dialog is the message, and the address keeps the song
          // for the retry after signing in
          if (res.status === 401) return null;
          if (res.status === 404) onMissing?.();
          if (!res.ok) throw new Error(await readApiError(res, 'Could not open this song'));
          const data: ProjectState | null = await res.json();
          if (!data?.id) throw new Error('Could not open this song');
          return data;
        })
        .then((data) => {
          if (!data || openingRef.current !== projectId) return;
          setProject(data);
          if (seekTime !== undefined && !isNaN(seekTime)) queueSeek(seekTime);
        })
        .catch((err) => {
          if (openingRef.current !== projectId) return;
          console.error('Failed to open project', err);
          toast.error(err instanceof Error ? err.message : 'Could not open this song');
          onFailed?.();
        })
        .finally(() => {
          if (openingRef.current !== projectId) return;
          openingRef.current = null;
          setOpeningProjectId(null);
        });
    },
    [setProject, queueSeek, toast]
  );

  // Opens a song by id: from a ?project= link (with an optional ?t= seek) or a history
  // entry. A song that cannot be opened is taken out of the address again: left there, the
  // next song opened would replace that entry and Back would leave the app.
  const openProjectById = useCallback(
    (projectId: string, seekTime?: number, onMissing?: () => void) =>
      fetchAndOpenProject(projectId, {
        seekTime,
        onMissing,
        onFailed: () => {
          const params = new URLSearchParams(window.location.search);
          if (params.get(PROJECT_PARAM) !== projectId) return;
          params.delete(PROJECT_PARAM);
          params.delete('t');
          const query = params.toString();
          window.history.replaceState(
            window.history.state,
            '',
            `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
          );
        },
      }),
    [fetchAndOpenProject]
  );

  // A library card: the list holds card-sized entries (marked `summary`), so the song is
  // fetched in full first. Other callers (uploads, tests' fixtures) pass whole songs.
  const openLibraryProject = useCallback(
    (p: ProjectState) => {
      if (p.summary) {
        fetchAndOpenProject(p.id);
        return;
      }
      setActiveWorkspaceTab('stage');
      setProject(p);
    },
    [setProject, fetchAndOpenProject]
  );

  // The demo song: the server makes it if it is not in the library (about a second), then
  // it opens like any song
  const [openingDemo, setOpeningDemo] = useState(false);
  const openingDemoRef = useRef(false);
  const openDemoSong = useCallback(async () => {
    if (openingDemoRef.current) return;
    openingDemoRef.current = true;
    setOpeningDemo(true);
    try {
      const songId = await requestDemoSong();
      if (songId) {
        fetchAndOpenProject(songId);
        noteMark('demo');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open the demo song');
    } finally {
      openingDemoRef.current = false;
      setOpeningDemo(false);
    }
  }, [fetchAndOpenProject, toast]);

  // The song named in the address: on load, and again after signing in when the first
  // attempt was turned away
  const openProjectRef = useRef(project);
  openProjectRef.current = project;
  useEffect(() => {
    if (openProjectRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const projectId = params.get(PROJECT_PARAM);
    const tParam = params.get('t');
    if (!projectId) return;
    openProjectById(projectId, tParam ? parseFloat(tParam) : undefined);
  }, [openProjectById, authToken]);

  // Something shared into the installed app (Android share sheet): pre-fill the song search
  // with it, then tidy the address bar
  const [sharedQuery, setSharedQuery] = useState(() =>
    sharedIntakeQuery(new URLSearchParams(window.location.search))
  );
  if (sharedQuery && project) setSharedQuery(null); // used once; the library opens empty later
  useEffect(() => {
    if (!SHARE_PARAMS.some((key) => new URLSearchParams(window.location.search).has(key))) return;
    window.history.replaceState(window.history.state, '', urlWithoutShareParams(window.location));
  }, []);

  // "Find another upload" on a failed song: the home screen opens on that song's words
  // with its YouTube uploads listed
  const [uploadsToFind, setUploadsToFind] = useState<UploadsToFind | null>(null);
  if (uploadsToFind && project) setUploadsToFind(null); // used once, like a share

  // Launched from the installed app's icon menu (`shortcuts` in the manifest): "New song"
  // and "Upload audio" set up the intake card, "Continue last song" reopens the song this
  // device had open last. The parameter then leaves the address.
  const [shortcut, setShortcut] = useState(() =>
    launchShortcut(new URLSearchParams(window.location.search))
  );
  if (shortcut && project) setShortcut(null); // used once, like a share
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has(SHORTCUT_PARAM)) return;
    const launched = launchShortcut(params);
    window.history.replaceState(window.history.state, '', urlWithoutShortcut(window.location));
    const lastProjectId = launched === 'resume' ? readLastProject() : null;
    if (lastProjectId) openProjectById(lastProjectId, undefined, forgetLastProject);
  }, [openProjectById]);
  useEffect(() => {
    if (project?.id) rememberLastProject(project.id);
  }, [project?.id]);

  const handleCancelProcess = async () => {
    if (!project?.id) return;
    try {
      const res = await apiFetch(`/api/project/${project.id}/cancel`, { method: 'POST' });
      if (!res.ok) {
        toast.error(await readApiError(res, 'Could not cancel processing'));
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (data?.cancelled === false) {
        toast.error('The song could not be cancelled. It may already have finished.');
        return;
      }
    } catch (e) {
      console.error('Cancel failed', e);
      toast.error('Could not reach the server to cancel processing');
      return;
    }
    setProject(null);
  };

  const handleCancelRender = async () => {
    if (!project?.id) return;
    try {
      const res = await apiFetch(`/api/project/${project.id}/cancel-render`, {
        method: 'POST',
      });
      if (!res.ok) {
        toast.error(await readApiError(res, 'Could not cancel the render'));
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (data?.cancelled === false) {
        toast.error('The render could not be cancelled. It may already have finished.');
        return;
      }
    } catch (e) {
      console.error('Cancel render failed', e);
      toast.error('Could not reach the server to cancel the render');
      return;
    }
    setProject((prev) => (prev ? { ...prev, render_status: 'idle', render_progress: 0 } : null));
    setIsExportOpen(false);
  };

  const isStudioReady = Boolean(project && project.status === 'ready');
  const openExport = useCallback(() => setIsExportOpen(true), []);
  useRenderOutcomeToast(project, openExport);
  // First finished song in this browser: the studio shows its getting-started steps
  const firstSong = useFirstSongGuide();
  // A finished song this nickname made is open: the first one is an achievement here and
  // now, without waiting for the library to count them
  const openSongId = project?.id;
  const openSongStatus = project?.status;
  const openSongMaker = project?.created_by;
  useEffect(() => {
    if (!openSongStatus) return;
    noteSongOpened(
      { id: openSongId, status: openSongStatus, created_by: openSongMaker },
      currentUser
    );
  }, [openSongId, openSongStatus, openSongMaker, currentUser]);

  // A song that is being made is waited for from here on: wherever the studio is when it
  // ends, in the library, in another song or behind another tab, it says so
  const beingMadeId = project && stillBeingMade(project.status) ? project.id : undefined;
  useEffect(() => {
    if (beingMadeId) watchSong(beingMadeId);
  }, [beingMadeId]);
  const openAwaitedSong = useCallback(
    (songId: string) => {
      if (
        unsavedEditsRef.current &&
        !window.confirm('You have unsaved lyric timing edits. Discard them and open the song?')
      ) {
        return;
      }
      fetchAndOpenProject(songId);
    },
    [fetchAndOpenProject]
  );
  const readyNotice = useReadyNotice({
    openSongId: project?.id,
    enabled: !showAuthModal,
    onOpenSong: openAwaitedSong,
    onOpenSongFinished: retryPolling,
  });

  // The tab title names the open song (and its progress while it is processed), or the
  // song that ended while the tab was in the background, until it is looked at
  const title = whatsNewOpen
    ? "What's new — Karaoke Studio"
    : readyNotice.tabNote
      ? `${readyNotice.tabNote} · Karaoke Studio`
      : pageTitle(project);
  useEffect(() => {
    document.title = title;
  }, [title]);

  // When the screen changes (library, processing, studio) the control that had focus is
  // gone; move focus to the new screen's heading so keyboard and screen reader users land
  // at its top instead of on the page body
  const view = !project ? 'library' : isStudioReady ? 'studio' : 'processing';
  // A song being made shows one of four screens (progress, album, failed, cancelled):
  // each is a change of screen for the focus
  const shownScreen = appScreen(project);
  const previousViewRef = useRef(shownScreen);
  const headingFocusPending = useRef(false);
  const focusViewHeading = useCallback(() => {
    const heading = document.querySelector<HTMLElement>('main [data-view-heading]');
    // The studio's code may still be loading: its heading takes focus once it is shown
    headingFocusPending.current = !heading;
    if (!heading || isModalActive() || isInputElement(document.activeElement)) return;
    focusQuietly(heading);
  }, []);
  useEffect(() => {
    if (previousViewRef.current === shownScreen) return;
    previousViewRef.current = shownScreen;
    focusViewHeading();
  }, [shownScreen, focusViewHeading]);
  const handleStudioShown = useCallback(() => {
    if (headingFocusPending.current) focusViewHeading();
  }, [focusViewHeading]);

  const {
    chordHistory,
    handleEditChord,
    handleDetectChords,
    detectingChords,
    handleChooseKey,
    handleSaveChords,
  } = useProjectChords({
    project,
    setProject,
    isStudioReady,
  });
  useVocalRangeBackfill({ project, setProject });
  const waveform = useWaveformPeaksState(project?.id, isStudioReady, project?.master_audio_url);
  const intake = useTrackIntake({ currentUser, setProject });
  // A loop made from this tab goes on stage when it is ready
  const { setBackgroundStyle } = theme;
  const showSongLoop = useCallback(() => setBackgroundStyle('loop'), [setBackgroundStyle]);
  const quality = useQualityJobs({ project, setProject, onSongLoopReady: showSongLoop });

  const handleToggleChordBar = theme.toggleChordBar;
  const handleToggleVisualizer = theme.toggleVisualizer;

  // Key + guide vocal mix: requested values render immediately, the server re-mix is
  // debounced and the new master swaps in without losing the playback position.
  const mix = useMixController({
    projectId: isStudioReady ? project?.id : undefined,
    initialSemitones: project?.semitones ?? 0,
    initialGuideVolume: project?.guide_volume ?? 0,
    initialVocalLevels: project?.vocal_levels,
    onApplied: ({ semitones, guideVolume, vocalLevels, masterAudioUrl }) => {
      // A mix asked for again in the key the song already had is not a change of key
      if (semitones !== 0 && semitones !== (project?.semitones ?? 0)) noteMark('key');
      setProject((prev) =>
        prev
          ? {
              ...prev,
              master_audio_url: masterAudioUrl ?? prev.master_audio_url,
              semitones,
              guide_volume: guideVolume,
              vocal_levels: hasVocalLevels(vocalLevels) ? vocalLevels : null,
              // The mix just made is the one the lines and levels ask for
              master_stale: false,
            }
          : prev
      );
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Failed to apply audio mix'),
  });

  // Lines saved or re-timed under a mix that follows them (a singer kept by their lines), or
  // vocal parts that came back: the server marks the master stale and the mix is asked for
  // again, once per mark, so a mix that fails is not retried in a loop.
  const masterStale = Boolean(isStudioReady && project?.master_stale);
  const remixNow = mix.applyNow;
  useEffect(() => {
    if (masterStale) void remixNow();
  }, [masterStale, project?.id, remixNow]);

  // Practice: the open song with what a singer rehearses with in place of the timeline.
  // Opening the timeline (its phone tab, a guide stop, a fix from the check-up) leaves it.
  const practice = usePractice({
    project: isStudioReady ? project : null,
    audio,
    semitones: mix.appliedSemitones,
    onEnter: () => {
      setActiveWorkspaceTab('stage');
      showStageOnPhone();
    },
    keysEnabled: !showAuthModal,
  });
  const leavePractice = practice.leave;
  const selectWorkspaceTab = useCallback(
    (tab: StudioWorkspaceTab) => {
      setActiveWorkspaceTab(tab);
      if (tab === 'timeline') leavePractice();
    },
    [leavePractice]
  );

  const handleOpenMixSettings = useCallback(() => {
    setActiveWorkspaceTab('mix');
    window.requestAnimationFrame(() => {
      const panel = document.getElementById('workspace-panel-mix-audio');
      if (!panel) return;
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
      panel.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
      panel.focus({ preventScroll: true });
    });
  }, []);

  // Guidance buttons (the song check-up's fixes) take the user to the tool they name
  const runGuideAction = useGuideActions({
    project,
    isPlaying,
    onTogglePlay: audio.handleTogglePlay,
    onSeek: audio.handleSeek,
    onSelectTab: selectWorkspaceTab,
    onOpenMix: handleOpenMixSettings,
    onOpenExport: openExport,
    onOpenCheckup: () => setShowCheckup(true),
    onOpenHelpFix: () => {
      setHelpTab('fix');
      setShowHelpModal(true);
    },
    onStartTour: () => {
      leavePractice();
      setGuide({ tour: 'studio' });
      noteMark('tour');
    },
    onCloseGuidance: () => {
      setShowCheckup(false);
      setShowHelpModal(false);
    },
  });

  useKeyboardShortcuts({
    onTogglePlay: isStudioReady ? audio.handleTogglePlay : undefined,
    onSeek: isStudioReady ? audio.handleSeek : undefined,
    onToggleMute: isStudioReady ? audio.handleToggleMute : undefined,
    onToggleVisualizer: isStudioReady ? handleToggleVisualizer : undefined,
    onToggleChordBar: isStudioReady ? handleToggleChordBar : undefined,
    onToggleHelp: toggleHelp,
    lines: isStudioReady ? project?.lines : undefined,
    precisionSeeking: isStudioReady,
    fineSeekStep: 1,
    coarseSeekStep: 15,
    audioRef,
    getCurrentTime: audio.getCurrentTime,
    duration,
    enabled: !showAuthModal,
    seekStep: 5,
  });

  // Save edited lyric timings to backend
  const handleSaveLines = async (updatedLines: LyricLine[]) => {
    if (!project?.id) return;
    try {
      const res = await apiFetch(`/api/project/${project.id}/lyrics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lines: updatedLines,
          rev: project.lyrics_rev ?? 0,
        }),
      });
      if (res.ok) {
        // A mix whose vocals follow the lines was made for the lines as they were
        const saved = await res.json().catch(() => ({}));
        const masterStale = saved?.master_stale === true;
        const lyricsRev =
          typeof saved?.lyrics_rev === 'number' ? saved.lyrics_rev : (project.lyrics_rev ?? 0) + 1;
        setProject((prev) =>
          prev
            ? { ...prev, lines: updatedLines, master_stale: masterStale, lyrics_rev: lyricsRev }
            : null
        );
        noteMark('edits');
      } else if (res.status === 409) {
        throw new Error(await readApiError(res, 'These lyrics were saved somewhere else.'));
      } else {
        throw new Error(await readApiError(res, 'Server returned non-200 while saving lyrics'));
      }
    } catch (err) {
      console.error('Failed to update lyrics:', err);
      throw err;
    }
  };

  // Trigger Video Render with custom theme, colors & font size scale
  const handleStartRender = async (options?: {
    includeVisualizer?: boolean;
    includeCountdown?: boolean;
    includeChords?: boolean;
    syncMode?: SyncDisplayMode;
  }) => {
    if (!project?.id) return;
    setIsExportOpen(true);
    const effectiveSyncMode = options?.syncMode ?? theme.syncMode;
    const style = theme.backgroundStyle;

    try {
      const res = await apiFetch(`/api/project/${project.id}/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          semitones: mix.semitones,
          guide_volume: mix.guideVolume,
          ...(hasVocalLevels(mix.vocalLevels) ? { vocal_levels: mix.vocalLevels } : {}),
          aspect_ratio: theme.aspectRatio,
          // The upload only when it is the chosen background (it outranks every style)
          custom_bg_id: style === 'custom' ? theme.customBgId || undefined : undefined,
          sync_mode: effectiveSyncMode,
          include_visualizer: options?.includeVisualizer ?? showVisualizer,
          include_countdown: options?.includeCountdown ?? true,
          include_chords: options?.includeChords ?? false,
          // The look, and only what was chosen on top of it: its own colours, ground and
          // tone are the server's to fill in
          style_config: renderStyleConfig(
            {
              lookId: theme.selectedTheme.id,
              sung: theme.customSungColor,
              unsung: theme.customUnsungColor,
              singer2: theme.customSinger2Color,
              both: theme.customBothColor,
              fontSizeScale: theme.fontSizeScale,
              syncMode: effectiveSyncMode,
            },
            { style, palette: theme.backgroundPalette }
          ),
        } satisfies RequestBody<'/api/project/{project_id}/render', 'post'>),
      });
      if (!res.ok) {
        // e.g. 409 while this song already renders, 400 before its stems are ready
        toast.error(await readApiError(res, 'Could not start the video render'));
        return;
      }
      setProject((prev) =>
        prev ? { ...prev, render_status: 'queued', render_progress: 10 } : null
      );
    } catch (err) {
      console.error('Render request failed:', err);
      toast.error('Could not reach the server to start the render');
    }
  };

  const handleStudioProjectDeleted = () => {
    setIsLyricsDirty(false);

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    setIsPlaying(false);

    setProject(null);
    setActiveWorkspaceTab('stage');
    setShowStudioDeleteModal(false);
    toast.success('Project deleted successfully');
  };

  const resetToLibrary = () => {
    setProject(null);
    setActiveWorkspaceTab('stage');
  };

  // The open song's heart: one of this nickname's favourites or not
  const favorite = isFavorite(project, currentUser);
  // Its bin: a song is deleted by the nickname that made it, or by the server's owner
  const songIsMine = project ? canChangeSong(project, currentUser) : false;
  const toggleFavorite = () => {
    if (!project) return;
    const songId = project.id;
    const keeping = !favorite;
    saveFavorite(project, currentUser, keeping, (names) =>
      setProject((prev) => (prev && prev.id === songId ? { ...prev, favorited_by: names } : prev))
    )
      .then(() => {
        if (keeping) noteFavorite(currentUser);
      })
      .catch((err) =>
        toast.error(err instanceof Error ? err.message : 'Could not save your favorites')
      );
  };

  // Signing out leaves nothing of this person's on the screen behind the gate: the open song
  // closes first (after asking about edits that were not saved)
  const hasUnsavedEdits = isLyricsDirty || chordHistory.isDirty;
  unsavedEditsRef.current = hasUnsavedEdits;
  const handleSignOut = async () => {
    if (
      hasUnsavedEdits &&
      !window.confirm('You have unsaved lyric timing edits. Sign out and discard them?')
    ) {
      return;
    }
    audioRef.current?.pause();
    setIsPlaying(false);
    setIsLyricsDirty(false);
    resetToLibrary();
    await signOut();
  };
  const canSignOut = authRequired && !isAuthLocked;

  // ?project=… in the address bar (a reload reopens the song) and a history entry per song,
  // so Back, including the Android back gesture in the installed app, returns to the library
  useProjectHistory({
    projectId: project?.id,
    hasUnsavedEdits: isLyricsDirty || chordHistory.isDirty,
    onBackToLibrary: resetToLibrary,
    onRestoreProject: openProjectById,
  });

  // Fixed identities for the handlers given to the memoized header, workspace and dock
  const handlers = useStableHandlers({
    toggleHelp,
    openAuth: () => setShowAuthModal(true),
    // The profile dialog steps aside for the list it opens
    openAchievementsFromProfile: () => {
      setShowAuthModal(false);
      setShowAchievements(true);
    },
    signOut: handleSignOut,
    toggleFavorite,
    newSong: resetToLibrary,
    saveLines: handleSaveLines,
    openEditModal: () => setShowStudioEditModal(true),
    openDeleteModal: () => setShowStudioDeleteModal(true),
    openCheckup: () => setShowCheckup(true),
    // Help steps aside for the page it opens
    openWhatsNew,
    openServerSettings: () => {
      setShowHelpModal(false);
      setServerPage('settings');
    },
    openServerStats: () => {
      setShowHelpModal(false);
      setServerPage('stats');
    },
    // Help steps aside for the guide it starts
    startTour: () => {
      setShowHelpModal(false);
      // The tour walks the studio as it opens, timeline included
      leavePractice();
      setGuide({ tour: view === 'library' ? 'home' : 'studio' });
      noteMark('tour');
    },
    showFeature: (feature: string) => {
      setShowHelpModal(false);
      if (!feature.startsWith('practice')) leavePractice();
      setGuide({ feature });
    },
    customInstrumentalUploaded: (url: string) =>
      setProject((prev) => (prev ? { ...prev, instrumental_url: url } : prev)),
    playbackEnded: () => setIsPlaying(false),
    playbackError: (err: AudioPlaybackError) => {
      console.error('Audio playback error:', err);
      rememberReportNote(err.message);
      setIsPlaying(false);
    },
  });

  useStudioCommands({
    project,
    isStudioReady,
    hasUnsavedEdits: isLyricsDirty || chordHistory.isDirty,
    audio,
    mix,
    theme,
    onOpenExport: () => setIsExportOpen(true),
    onOpenEdit: () => setShowStudioEditModal(true),
    onOpenDelete: songIsMine ? () => setShowStudioDeleteModal(true) : undefined,
    onOpenHelp: () => {
      setHelpTab('shortcuts');
      setShowHelpModal(true);
    },
    onOpenWhatsNew: handlers.openWhatsNew,
    onOpenCheckup: handlers.openCheckup,
    isFavorite: favorite,
    onToggleFavorite: handlers.toggleFavorite,
    onShowFirstSongSteps: firstSong.visible ? undefined : firstSong.show,
    onNewSong: resetToLibrary,
    // The palette's song list is a snapshot that can be half a minute old: open the song
    // as the server has it now
    onOpenProject: (p) => fetchAndOpenProject(p.id),
    onSelectTab: selectWorkspaceTab,
    quality,
    onInstallApp: installApp.canInstall ? installApp.install : undefined,
    onOpenServerSettings: adminEnabled ? handlers.openServerSettings : undefined,
    onOpenServerStats: adminEnabled ? handlers.openServerStats : undefined,
    onSignOut: canSignOut ? handlers.signOut : undefined,
    onOpenDemoSong: openDemoSong,
    onOpenAchievements: openAchievements,
    onDetectChords: () => void handleDetectChords(),
  });

  const guideScreen = view === 'studio' ? 'studio' : view === 'library' ? 'home' : null;
  useGuideCommands({
    screen: guideScreen,
    onStartTour: guideScreen ? handlers.startTour : undefined,
    onShowFeature: handlers.showFeature,
    onOpenFeatures: () => {
      setHelpTab('features');
      setShowHelpModal(true);
    },
  });

  const handleStudioMetadataSaved = (updated: EditedMetadata) => {
    setProject((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
    setShowStudioEditModal(false);
    toast.success('Project details updated');
  };

  return (
    // The playback position is a store, not App state: only the components reading it
    // re-render on each media timeupdate
    <PlaybackClockContext.Provider value={audio.clock}>
      <div
        className={cn(
          'min-h-screen bg-theme-bg text-theme-text flex flex-col font-theme-body',
          // Landscape phones: keep content out of the notch and corners
          'pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]',
          isStudioReady && 'studio:h-[100dvh] studio:overflow-hidden'
        )}
      >
        <div
          className={cn(
            'flex-1 flex flex-col',
            isStudioReady && 'studio:min-h-0',
            showAuthModal && 'pointer-events-none select-none'
          )}
          {...(showAuthModal
            ? ({ inert: '', 'aria-hidden': 'true' } as Record<string, string>)
            : {})}
        >
          <StudioHeader
            currentUser={currentUser}
            project={project}
            isLyricsDirty={isLyricsDirty || chordHistory.isDirty}
            onOpenHelp={handlers.toggleHelp}
            onOpenAuth={handlers.openAuth}
            onNewSong={handlers.newSong}
            isExportModalOpen={isExportOpen}
            onOpenExportModal={openExport}
            onInstallApp={installApp.showHeaderButton ? installApp.install : undefined}
          />
          {whatsNewBanner.visible && !whatsNewOpen && (
            <WhatsNewBanner
              message={whatsNewBanner.message}
              href={urlWithWhatsNew(window.location)}
              onOpen={handlers.openWhatsNew}
              onDismiss={whatsNewBanner.dismiss}
            />
          )}

          <main
            className={cn(
              'flex-1 w-full mx-auto',
              isStudioReady
                ? 'max-w-screen-2xl pb-[calc(var(--dock-height,8.5rem)+1rem)] md:pb-0 studio:min-h-0'
                : cn(
                    'max-w-screen-2xl px-4 sm:px-8 pt-5 sm:pt-8',
                    // Where the page draws under the gesture bar or home indicator, the last
                    // card stays clear of it
                    'pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:pb-[calc(2rem+env(safe-area-inset-bottom,0px))]'
                  )
            )}
          >
            {whatsNewOpen ? (
              <WhatsNewPage onClose={closeWhatsNew} />
            ) : !project ? (
              <TrackSearch
                onSelectTrack={(urlOrId, customLyrics, picked) =>
                  intake.handleSelectTrack(urlOrId, customLyrics, undefined, picked)
                }
                onUploadTrack={intake.handleUploadTrack}
                separationQuality={intake.separationQuality}
                onSeparationQualityChange={intake.setSeparationQuality}
                onOpenProject={openLibraryProject}
                openingProjectId={openingProjectId}
                isLoading={intake.loading}
                currentUser={currentUser}
                authToken={authToken}
                initialQuery={sharedQuery ?? undefined}
                findUploads={uploadsToFind}
                initialMode={shortcut === 'upload' ? 'local' : undefined}
                focusSearch={shortcut === 'new'}
                onShowAround={handlers.startTour}
                onTryDemo={openDemoSong}
                isOpeningDemo={openingDemo}
              />
            ) : project.status === 'album' ? (
              <AlbumTrackPicker
                key={project.id}
                project={project}
                onMakeSongs={intake.handleAlbumSongs}
                onMakeWhole={intake.handleAlbumWhole}
                onOpenSong={(projectId) => fetchAndOpenProject(projectId)}
                onBack={handlers.newSong}
                isStarting={intake.loading}
              />
            ) : project.status !== 'ready' ? (
              <ProcessingView
                project={project}
                isReconnecting={isReconnecting}
                onRetryPolling={retryPolling}
                onOpenHelpFix={() => {
                  setHelpTab('fix');
                  setShowHelpModal(true);
                }}
                onCancelProcess={handleCancelProcess}
                onResetProject={() => {
                  setProject(null);
                  setActiveWorkspaceTab('stage');
                }}
                // The server starts a song again from its link (a YouTube song also from its
                // id), and an upload from the file it kept
                onRetry={
                  project.album_track
                    ? () =>
                        void intake.handleAlbumSongs(
                          project.album_track!.album_id,
                          [{ number: project.album_track!.number }],
                          undefined,
                          project
                        )
                    : isUploadedSong(project)
                      ? () => void intake.handleRetryUpload(project)
                      : () => void intake.handleSelectTrack(retryInput(project), undefined, project)
                }
                isRetrying={intake.loading}
                retryRefusal={
                  intake.retryRefused?.id === project.id ? intake.retryRefused.reason : null
                }
                // After a failed separation the song starts again with Fast, the lightest
                onRetryFast={
                  project.album_track
                    ? () =>
                        void intake.handleAlbumSongs(
                          project.album_track!.album_id,
                          [{ number: project.album_track!.number }],
                          undefined,
                          { ...project, separation_quality: 'fast' }
                        )
                    : isUploadedSong(project)
                      ? () => void intake.handleRetryUpload(project, 'fast')
                      : () =>
                          void intake.handleSelectTrack(retryInput(project), undefined, {
                            ...project,
                            separation_quality: 'fast',
                          })
                }
                // Another upload of a linked song that has a name to search by
                onFindAnother={
                  !isUploadedSong(project) && uploadSearchWords(project)
                    ? () => {
                        setUploadsToFind({
                          words: uploadSearchWords(project)!,
                          except: project.track_id || project.id,
                        });
                        setProject(null);
                        setActiveWorkspaceTab('stage');
                      }
                    : undefined
                }
                // A failed link, or an upload, can be added from an audio file instead
                onUploadFile={() => {
                  setProject(null);
                  setActiveWorkspaceTab('stage');
                  setShortcut('upload');
                }}
                onTryDemo={openDemoSong}
                isOpeningDemo={openingDemo}
              />
            ) : (
              <Suspense fallback={<StudioSkeleton />}>
                <WhenShown onShown={handleStudioShown} />
                {/* Keyed by song: another song starts with a fresh editor, never with the
                    previous song's unsaved lines, filters or open tools */}
                <StudioWorkspace
                  key={project.id}
                  project={project}
                  activeTab={activeWorkspaceTab}
                  onSelectTab={selectWorkspaceTab}
                  hasUnsavedChanges={isLyricsDirty || chordHistory.isDirty}
                  onLyricsDirtyChange={setIsLyricsDirty}
                  onSaveLines={handlers.saveLines}
                  onSaveReady={(save) => {
                    saveLyricsRef.current = save;
                  }}
                  onAdoptSavedLines={(lines, lyricsRev) =>
                    setProject((prev) =>
                      prev
                        ? {
                            ...prev,
                            lines,
                            lyrics_rev:
                              typeof lyricsRev === 'number'
                                ? lyricsRev
                                : (prev.lyrics_rev ?? 0) + 1,
                          }
                        : null
                    )
                  }
                  onEditChord={handleEditChord}
                  onChooseKey={(key) => void handleChooseKey(key)}
                  onDetectChords={() => void handleDetectChords()}
                  detectingChords={detectingChords}
                  onOpenEditModal={handlers.openEditModal}
                  onOpenDeleteModal={songIsMine ? handlers.openDeleteModal : undefined}
                  onOpenCheckup={handlers.openCheckup}
                  favorite={favorite}
                  onToggleFavorite={handlers.toggleFavorite}
                  onCustomInstrumentalUploaded={handlers.customInstrumentalUploaded}
                  audio={audio}
                  mix={mix}
                  theme={theme}
                  showVisualizer={showVisualizer}
                  onToggleVisualizer={handleToggleVisualizer}
                  showChordBar={showChordBar}
                  onToggleChordBar={handleToggleChordBar}
                  quality={quality}
                  showFirstSongCard={firstSong.visible}
                  onDismissFirstSongCard={firstSong.dismiss}
                  onGuideAction={runGuideAction}
                  practice={practice}
                />
              </Suspense>
            )}
          </main>

          {/* Transport dock: fixed mini-player on phones, docked bar on desktop */}
          {isStudioReady && project && !whatsNewOpen && (
            <Suspense fallback={null}>
              <ErrorBoundary isolate>
                <TransportDock
                  masterAudioUrl={project.master_audio_url}
                  lines={project.lines}
                  duration={duration}
                  isPlaying={isPlaying}
                  onTogglePlay={audio.handleTogglePlay}
                  onSeek={audio.handleSeek}
                  audioRef={audioRef}
                  onTimeUpdate={audio.handleTimeUpdate}
                  onLoadedMetadata={audio.handleLoadedMetadata}
                  onEnded={handlers.playbackEnded}
                  onPlaybackError={handlers.playbackError}
                  initialMuted={isMuted}
                  onMuteChange={audio.setIsMuted}
                  playbackRate={audio.playbackRate}
                  onPlaybackRateChange={audio.setPlaybackRate}
                  semitones={mix.semitones}
                  isRemixing={mix.isRemixing}
                  onOpenMixSettings={handleOpenMixSettings}
                  peaks={waveform.peaks}
                  peaksPending={!waveform.settled}
                  mediaTitle={project.title}
                  mediaArtist={project.artist}
                  mediaArtworkUrl={project.thumbnail_url}
                  loopRange={practice.loop.range}
                />
              </ErrorBoundary>
            </Suspense>
          )}
          {isStudioReady && project && <RenderProgressAnnouncer project={project} />}
        </div>

        {/* Studio Modal Dialogs */}
        <StudioModals
          project={project}
          isExportOpen={isExportOpen}
          onCloseExport={() => setIsExportOpen(false)}
          onCancelRender={handleCancelRender}
          onStartRender={handleStartRender}
          selectedTheme={theme.selectedTheme}
          aspectRatio={theme.aspectRatio}
          activeSemitones={mix.semitones}
          syncMode={theme.syncMode}
          onSyncModeChange={theme.setSyncMode}
          primaryColor={theme.customSungColor || undefined}
          secondaryColor={theme.customUnsungColor || undefined}
          singer2Color={theme.customSinger2Color || undefined}
          bothColor={theme.customBothColor || undefined}
          fontSizeScale={theme.fontSizeScale}
          showAuthModal={showAuthModal}
          onAuthSuccess={handleAuthSuccess}
          onCloseAuth={() => setShowAuthModal(false)}
          authDismissable={!isAuthLocked}
          authRequiresPassword={authRequired}
          onSignOut={canSignOut ? handlers.signOut : undefined}
          onOpenAchievements={handlers.openAchievementsFromProfile}
          showHelpModal={showHelpModal}
          helpTab={helpTab}
          onCloseHelp={() => setShowHelpModal(false)}
          onShowFirstSongSteps={firstSong.visible ? undefined : firstSong.show}
          guideScreen={guideScreen}
          onShowFeature={handlers.showFeature}
          onStartTour={guideScreen ? handlers.startTour : undefined}
          onOpenServerSettings={adminEnabled ? handlers.openServerSettings : undefined}
          onOpenWhatsNew={handlers.openWhatsNew}
          currentUser={currentUser}
          showStudioDeleteModal={showStudioDeleteModal}
          onCloseStudioDelete={() => setShowStudioDeleteModal(false)}
          onStudioProjectDeleted={handleStudioProjectDeleted}
          showStudioEditModal={showStudioEditModal}
          onCloseStudioEdit={() => setShowStudioEditModal(false)}
          onStudioMetadataSaved={handleStudioMetadataSaved}
          quality={quality}
          hasUnsavedLyricEdits={isLyricsDirty}
          hasUnsavedEdits={isLyricsDirty || chordHistory.isDirty}
          onSaveEdits={async () => {
            if (isLyricsDirty) await saveLyricsRef.current?.();
            if (chordHistory.isDirty) await handleSaveChords();
          }}
          showCheckup={showCheckup}
          onCloseCheckup={() => setShowCheckup(false)}
          onGuideAction={runGuideAction}
          onLyricsReviewed={(songId, fingerprint) =>
            setProject((prev) =>
              prev && prev.id === songId ? { ...prev, lyrics_reviewed: fingerprint } : prev
            )
          }
        />
        <InstallAppDialog
          isOpen={showInstallSteps}
          onClose={() => setShowInstallSteps(false)}
          onHideButton={installApp.showHeaderButton ? installApp.hideHeaderButton : undefined}
        />
        {/* The owner's pages wait behind the studio passphrase, and a chunk that cannot load
            leaves them closed rather than taking the studio down */}
        {serverPagesOpened && (
          <ErrorBoundary
            fallback={() => null}
            resetKey={serverPage !== null}
            onError={closeServerPage}
          >
            <Suspense fallback={null}>
              <ServerSettingsDialog
                isOpen={serverPage === 'settings' && !showAuthModal}
                onClose={closeServerPage}
                onOpenStats={handlers.openServerStats}
              />
              <ServerStatsDialog
                isOpen={serverPage === 'stats' && !showAuthModal}
                onClose={closeServerPage}
                onOpenSettings={handlers.openServerSettings}
              />
            </Suspense>
          </ErrorBoundary>
        )}
        {/* The list of achievements, opened over the library or a song: a chunk that cannot
            load leaves it closed */}
        {achievementsOpened && (
          <ErrorBoundary
            fallback={() => null}
            resetKey={showAchievements}
            onError={() => setShowAchievements(false)}
          >
            <Suspense fallback={null}>
              <AchievementsDialog
                isOpen={showAchievements && !showAuthModal}
                onClose={() => setShowAchievements(false)}
                user={currentUser}
              />
            </Suspense>
          </ErrorBoundary>
        )}
        {/* The guide, over everything but the toasts. Its code is fetched when first asked
            for; a failure leaves it closed rather than taking the studio down */}
        {guide && !showAuthModal && (
          <ErrorBoundary fallback={() => null} onError={endGuide}>
            <Suspense fallback={null}>
              <GuideTour
                key={'tour' in guide ? `tour:${guide.tour}` : `feature:${guide.feature}`}
                request={guide}
                activeTab={activeWorkspaceTab}
                onSelectTab={selectWorkspaceTab}
                isPlaying={isPlaying}
                onTogglePlay={audio.handleTogglePlay}
                onEnd={endGuide}
              />
            </Suspense>
          </ErrorBoundary>
        )}
      </div>
    </PlaybackClockContext.Provider>
  );
};

export const App: React.FC = () => (
  <CommandPaletteProvider>
    <AppContent />
  </CommandPaletteProvider>
);

export default App;
