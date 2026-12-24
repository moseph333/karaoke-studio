import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExportModal } from '../../components/ExportModal';
import type { ProjectState } from '../../types';

const project: ProjectState = {
  id: 'export-song',
  status: 'ready',
  progress: 100,
  lines: [],
  semitones: 0,
  guide_volume: 0,
};

describe('Export with unsaved edits', () => {
  it('offers Save and render, saves, then starts the render', async () => {
    const user = userEvent.setup();
    const onSaveEdits = vi.fn().mockResolvedValue(undefined);
    const onStartRender = vi.fn();
    render(
      <ExportModal
        project={project}
        isOpen
        onClose={vi.fn()}
        onStartRender={onStartRender}
        hasUnsavedEdits
        onSaveEdits={onSaveEdits}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Save and render' }));
    expect(onSaveEdits).toHaveBeenCalled();
    expect(onStartRender).toHaveBeenCalled();
  });
});
