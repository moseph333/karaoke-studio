/**
 * A studio dialog that fails while it draws (or whose chunk cannot load) closes. It must not
 * take the studio down: the timeline behind it may hold lyric edits nobody has saved.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { StudioModals, type StudioModalsProps } from '../../components/StudioModals';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { STAGE_LOOKS } from '../../theme/stageLooks';
import type { ProjectState } from '../../types';

vi.mock('../../deferredScreens', () => {
  const Broken = ({ isOpen }: { isOpen: boolean }) => {
    if (isOpen) throw new Error('this dialog cannot be drawn');
    return null;
  };
  return {
    ExportModal: Broken,
    ReseparateDialog: Broken,
    SongCheckupDialog: Broken,
    HelpModal: () => null,
  };
});

const project = { id: 'song1', title: 'Paper Lanterns', status: 'ready' } as ProjectState;

function studio(props: Partial<StudioModalsProps>) {
  const all: StudioModalsProps = {
    project,
    isExportOpen: false,
    onCloseExport: vi.fn(),
    onCancelRender: vi.fn(),
    onStartRender: vi.fn(),
    selectedTheme: STAGE_LOOKS[0],
    aspectRatio: '16:9',
    showAuthModal: false,
    onAuthSuccess: vi.fn(),
    showHelpModal: false,
    onCloseHelp: vi.fn(),
    showStudioDeleteModal: false,
    onCloseStudioDelete: vi.fn(),
    onStudioProjectDeleted: vi.fn(),
    showStudioEditModal: false,
    onCloseStudioEdit: vi.fn(),
    onStudioMetadataSaved: vi.fn(),
    ...props,
  };
  // As in the app: the studio and its dialogs under the page's one error screen
  return (
    <ErrorBoundary>
      <p>Unsaved lyric edits</p>
      <StudioModals {...all} />
    </ErrorBoundary>
  );
}

describe('a studio dialog that fails', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('closes Export and leaves the studio as it was', async () => {
    const onCloseExport = vi.fn();
    render(studio({ isExportOpen: true, onCloseExport }));

    await waitFor(() => expect(onCloseExport).toHaveBeenCalled());
    expect(screen.getByText('Unsaved lyric edits')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('closes the song check-up and leaves the studio as it was', async () => {
    const onCloseCheckup = vi.fn();
    render(studio({ showCheckup: true, onCloseCheckup, onGuideAction: vi.fn() }));

    await waitFor(() => expect(onCloseCheckup).toHaveBeenCalled());
    expect(screen.getByText('Unsaved lyric edits')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('closes the stems dialog and leaves the studio as it was', async () => {
    const closeReseparate = vi.fn();
    const quality = {
      isReseparateOpen: true,
      closeReseparate,
      startReseparation: vi.fn(),
    } as unknown as NonNullable<StudioModalsProps['quality']>;
    render(studio({ quality }));

    await waitFor(() => expect(closeReseparate).toHaveBeenCalled());
    expect(screen.getByText('Unsaved lyric edits')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
