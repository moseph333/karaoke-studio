/**
 * Studio Modals Orchestration Component
 *
 * Hosts global and studio-scoped modal dialogs (Export, Authentication,
 * Help/Usage Guide, Project Deletion, Metadata Editing, stem re-separation and the song
 * check-up).
 */

import React, { Suspense, useState } from 'react';
import { AuthModal } from './AuthModal';
import { DeleteConfirmModal } from './DeleteConfirmModal';
import { ErrorBoundary } from './ErrorBoundary';
import { EditMetadataModal, type EditedMetadata } from './EditMetadataModal';
import { ExportModal, HelpModal, ReseparateDialog, SongCheckupDialog } from '../deferredScreens';
import { ProjectState, SyncDisplayMode } from '../types';
import type { StageLook } from '../theme/stageLooks';
import type { UseQualityJobsReturn } from '../hooks/useQualityJobs';
import type { GuideAction, HelpTab } from '../utils/guideActions';
import type { GuideScreen } from '../utils/guideStops';

export interface StudioModalsProps {
  project: ProjectState | null;
  isExportOpen: boolean;
  onCloseExport: () => void;
  onCancelRender: () => void;
  onStartRender: (options?: {
    includeVisualizer?: boolean;
    includeCountdown?: boolean;
    includeChords?: boolean;
    syncMode?: SyncDisplayMode;
  }) => void;
  selectedTheme: StageLook;
  aspectRatio: '16:9' | '9:16';
  activeSemitones?: number;
  syncMode?: SyncDisplayMode;
  onSyncModeChange?: (mode: SyncDisplayMode) => void;
  primaryColor?: string;
  secondaryColor?: string;
  /** Duet colors and stage backdrop from the Look panel, so exports match the preview. */
  singer2Color?: string;
  bothColor?: string;
  fontSizeScale?: number;
  showAuthModal: boolean;
  onAuthSuccess: (username: string, token: string) => void;
  onCloseAuth?: () => void;
  /** Signed in already: the dialog switches profile and can be closed. */
  authDismissable?: boolean;
  /** The server checks a passphrase (APP_PASSWORD is set). */
  authRequiresPassword?: boolean;
  /** Signs this browser out of the studio. */
  onSignOut?: () => Promise<void> | void;
  /** Opens the list of achievements from the profile dialog. */
  onOpenAchievements?: () => void;
  showHelpModal: boolean;
  /** The tab Help opens on (its shortcut list unless guidance asked for another). */
  helpTab?: HelpTab;
  onCloseHelp: () => void;
  /** Brings back the first-song card from Help; left out while the card is showing. */
  onShowFirstSongSteps?: () => void;
  /** The screen behind Help, when the guide can point at its controls. */
  guideScreen?: GuideScreen | null;
  /** Help's "Show me": points at a feature's control. */
  onShowFeature?: (featureId: string) => void;
  /** Help's tour button: starts the tour of the screen behind it. */
  onStartTour?: () => void;
  /** Opens the owner's Server settings page from Help (servers with an admin passphrase). */
  onOpenServerSettings?: () => void;
  /** Opens the What's new page from Help. */
  onOpenWhatsNew?: () => void;
  /** The nickname at this screen: a song is renamed and deleted by the one that made it. */
  currentUser?: string;
  showStudioDeleteModal: boolean;
  onCloseStudioDelete: () => void;
  onStudioProjectDeleted: () => void;
  showStudioEditModal: boolean;
  onCloseStudioEdit: () => void;
  onStudioMetadataSaved: (updated: EditedMetadata) => void;
  /** Stem re-separation dialog state and actions. */
  quality?: UseQualityJobsReturn;
  hasUnsavedLyricEdits?: boolean;
  hasUnsavedEdits?: boolean;
  onSaveEdits?: () => Promise<void>;
  /** The song check-up and what its buttons do. */
  showCheckup?: boolean;
  onCloseCheckup?: () => void;
  onGuideAction?: (action: GuideAction) => void;
  /** The check-up saved or took off the mark that the song's lyrics are right. */
  onLyricsReviewed?: (projectId: string, fingerprint: string | null) => void;
}

export const StudioModals: React.FC<StudioModalsProps> = ({
  project,
  isExportOpen,
  onCloseExport,
  onCancelRender,
  onStartRender,
  selectedTheme,
  aspectRatio,
  activeSemitones,
  syncMode,
  onSyncModeChange,
  primaryColor,
  secondaryColor,
  singer2Color,
  bothColor,
  fontSizeScale,
  showAuthModal,
  onAuthSuccess,
  onCloseAuth,
  authDismissable = false,
  authRequiresPassword = true,
  onSignOut,
  onOpenAchievements,
  showHelpModal,
  helpTab,
  onCloseHelp,
  onShowFirstSongSteps,
  guideScreen,
  onShowFeature,
  onStartTour,
  onOpenServerSettings,
  onOpenWhatsNew,
  currentUser,
  showStudioDeleteModal,
  onCloseStudioDelete,
  onStudioProjectDeleted,
  showStudioEditModal,
  onCloseStudioEdit,
  onStudioMetadataSaved,
  quality,
  hasUnsavedLyricEdits = false,
  hasUnsavedEdits = false,
  onSaveEdits,
  showCheckup = false,
  onCloseCheckup,
  onGuideAction,
  onLyricsReviewed,
}) => {
  // The export, help, stem and check-up dialogs are deferred chunks (see deferredScreens.ts). Each is
  // mounted from the first time it is opened, so a closed dialog fetches nothing.
  const [exportOpened, setExportOpened] = useState(isExportOpen);
  if (isExportOpen && !exportOpened) setExportOpened(true);
  const [helpOpened, setHelpOpened] = useState(showHelpModal);
  if (showHelpModal && !helpOpened) setHelpOpened(true);
  const isReseparateOpen = Boolean(quality?.isReseparateOpen);
  const [reseparateOpened, setReseparateOpened] = useState(isReseparateOpen);
  if (isReseparateOpen && !reseparateOpened) setReseparateOpened(true);
  const [checkupOpened, setCheckupOpened] = useState(showCheckup);
  if (showCheckup && !checkupOpened) setCheckupOpened(true);

  return (
    <Suspense fallback={null}>
      {/* Export & YouTube Package Modal */}
      {/* A dialog that fails (its chunk cannot load, or it throws while drawing) closes
          instead of taking the studio, and any unsaved edits, down with it */}
      {project && exportOpened && (
        <ErrorBoundary fallback={() => null} resetKey={isExportOpen} onError={onCloseExport}>
          <ExportModal
            project={project}
            isOpen={isExportOpen}
            onClose={onCloseExport}
            onCancelRender={onCancelRender}
            onStartRender={onStartRender}
            selectedTheme={selectedTheme}
            aspectRatio={aspectRatio}
            activeSemitones={activeSemitones}
            syncMode={syncMode}
            onSyncModeChange={onSyncModeChange}
            primaryColor={primaryColor}
            secondaryColor={secondaryColor}
            singer2Color={singer2Color}
            bothColor={bothColor}
            fontSizeScale={fontSizeScale}
            hasUnsavedEdits={hasUnsavedEdits}
            onSaveEdits={onSaveEdits}
          />
        </ErrorBoundary>
      )}

      {/* Shared Studio Passphrase & Friend Profile Modal */}
      <AuthModal
        isOpen={showAuthModal}
        onSuccess={onAuthSuccess}
        onClose={onCloseAuth}
        dismissable={authDismissable}
        requirePassword={authRequiresPassword}
        onSignOut={onSignOut}
        onOpenAchievements={onOpenAchievements}
      />

      {/* Help & Usage Guide Modal */}
      {/* A help chunk that cannot load (an update replaced the build) closes the dialog
          instead of taking the studio, and any unsaved edits, down with it */}
      {helpOpened && (
        <ErrorBoundary fallback={() => null} resetKey={showHelpModal} onError={onCloseHelp}>
          <HelpModal
            isOpen={showHelpModal}
            onClose={onCloseHelp}
            initialTab={helpTab}
            songOpen={project?.status === 'ready'}
            onAction={onGuideAction}
            onShowFirstSongSteps={onShowFirstSongSteps}
            guideScreen={guideScreen}
            onShowFeature={onShowFeature}
            onStartTour={onStartTour}
            onOpenServerSettings={onOpenServerSettings}
            onOpenWhatsNew={onOpenWhatsNew}
          />
        </ErrorBoundary>
      )}

      {/* Studio Project Delete Modal */}
      <DeleteConfirmModal
        isOpen={showStudioDeleteModal}
        projectId={project?.id || ''}
        projectTitle={project?.title || ''}
        projectArtist={project?.artist}
        madeBy={project?.created_by}
        status={project?.status}
        user={currentUser}
        onClose={onCloseStudioDelete}
        onDeleted={onStudioProjectDeleted}
      />

      {/* Studio Edit Metadata Modal */}
      <EditMetadataModal
        isOpen={showStudioEditModal}
        project={
          project
            ? {
                id: project.id,
                title: project.title || '',
                artist: project.artist || '',
                part_names: project.part_names ?? {},
                created_by: project.created_by,
              }
            : null
        }
        user={currentUser}
        onClose={onCloseStudioEdit}
        onSaved={onStudioMetadataSaved}
      />

      {/* Re-make the stems at another quality */}
      {project && quality && reseparateOpened && (
        <ErrorBoundary
          fallback={() => null}
          resetKey={quality.isReseparateOpen}
          onError={quality.closeReseparate}
        >
          <ReseparateDialog
            isOpen={quality.isReseparateOpen}
            onClose={quality.closeReseparate}
            project={project}
            hasUnsavedLyricEdits={hasUnsavedLyricEdits}
            onSubmit={quality.startReseparation}
          />
        </ErrorBoundary>
      )}

      {/* What looks off about the open song, and the tool that fixes each thing */}
      {project && checkupOpened && onCloseCheckup && onGuideAction && (
        <ErrorBoundary fallback={() => null} resetKey={showCheckup} onError={onCloseCheckup}>
          <SongCheckupDialog
            isOpen={showCheckup && project.status === 'ready'}
            onClose={onCloseCheckup}
            project={project}
            onAction={onGuideAction}
            hasUnsavedLyricEdits={hasUnsavedLyricEdits}
            onLyricsReviewed={onLyricsReviewed}
          />
        </ErrorBoundary>
      )}
    </Suspense>
  );
};
