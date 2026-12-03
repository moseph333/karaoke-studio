/** Being told of an achievement: one toast when it is earned, with a way to the list. */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '../../hooks/useToast';
import { useAchievementNotices } from '../../hooks/useAchievements';
import {
  noteLibrary,
  noteMark,
  readAchievements,
  setAchievementNotices,
} from '../../utils/achievementLog';
import { setAuthUser } from '../../api';

const Studio: React.FC<{ user?: string; enabled?: boolean; onSee?: () => void }> = ({
  user = 'Sam',
  enabled = true,
  onSee = () => {},
}) => {
  useAchievementNotices({ user, enabled, onSee });
  return null;
};

const renderStudio = (props: React.ComponentProps<typeof Studio> = {}) =>
  render(
    <ToastProvider>
      <Studio {...props} />
    </ToastProvider>
  );

const toasts = () => Array.from(document.querySelectorAll('[data-toast-type]'));

beforeEach(() => {
  localStorage.clear();
  setAuthUser('Sam');
});

describe('a notice for an achievement', () => {
  it('says nothing to somebody who has earned nothing', () => {
    renderStudio();
    expect(toasts()).toHaveLength(0);
  });

  it('names the achievement when it is earned', () => {
    renderStudio();
    act(() => noteMark('demo'));
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toHaveTextContent('Achievement: Sound check. You opened the demo song.');
  });

  it('says it once: doing the same thing again raises nothing', () => {
    renderStudio();
    act(() => noteMark('demo'));
    act(() => noteMark('demo'));
    expect(toasts()).toHaveLength(1);
    expect(readAchievements().untold).toEqual([]);
  });

  it('opens the list from its button', async () => {
    const onSee = vi.fn();
    renderStudio({ onSee });
    act(() => noteMark('demo'));
    await userEvent.click(
      within(toasts()[0] as HTMLElement).getByRole('button', { name: 'See achievements' })
    );
    expect(onSee).toHaveBeenCalledTimes(1);
  });

  it('tells a regular of everything their library earned in one toast, not five', () => {
    renderStudio();
    act(() =>
      noteLibrary(
        Array.from({ length: 27 }, () => ({
          status: 'ready' as const,
          created_by: 'Sam',
          favorited_by: ['Sam'],
        }))
      )
    );
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toHaveTextContent(/^5 achievements: .+ and 3 more\./);
  });

  it('says what a karaoke night earned once the studio is open', () => {
    // The host screen only counts
    noteMark('singers');
    expect(readAchievements().untold).toEqual(['open-mic']);
    renderStudio();
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]).toHaveTextContent('Achievement: Open mic.');
    expect(readAchievements().untold).toEqual([]);
  });

  it('counts the day the studio is opened', () => {
    renderStudio();
    expect(readAchievements().marks.days).toBe(1);
  });
});

describe('a notice that is not wanted', () => {
  it('is not shown once the notices are switched off, and the achievement is still earned', () => {
    setAchievementNotices(false);
    renderStudio();
    act(() => noteMark('demo'));
    expect(toasts()).toHaveLength(0);
    expect(Object.keys(readAchievements().earned)).toEqual(['sound-check']);
  });

  it('does not come back for old achievements when the notices are switched on again', () => {
    setAchievementNotices(false);
    renderStudio();
    act(() => noteMark('demo'));
    act(() => setAchievementNotices(true));
    expect(toasts()).toHaveLength(0);
  });

  it('waits behind the sign-in, and is shown once somebody is in', () => {
    const { rerender } = renderStudio({ enabled: false });
    act(() => noteMark('demo'));
    expect(toasts()).toHaveLength(0);
    expect(readAchievements().marks.days).toBeUndefined();

    rerender(
      <ToastProvider>
        <Studio enabled />
      </ToastProvider>
    );
    expect(toasts()).toHaveLength(1);
  });

  it('is for the nickname that earned it only', () => {
    renderStudio({ user: 'Sam' });
    act(() => noteMark('demo', 'Alex'));
    expect(toasts()).toHaveLength(0);
    expect(readAchievements('Alex').untold).toEqual(['sound-check']);
  });

  it('is announced to screen readers like any toast', () => {
    renderStudio();
    act(() => noteMark('demo'));
    expect(screen.getByText(/Achievement: Sound check/)).toBeInTheDocument();
  });
});
