/** The list of achievements: which are earned, how far along the rest are. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AchievementsDialog } from '../../components/achievements/AchievementsDialog';
import { ACHIEVEMENTS } from '../../utils/achievements';
import {
  achievementNotices,
  noteLibrary,
  noteMark,
  notePracticePass,
} from '../../utils/achievementLog';
import { setAuthUser } from '../../api';

const open = (user = 'Sam') => render(<AchievementsDialog isOpen onClose={() => {}} user={user} />);

const row = (id: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-achievement="${id}"]`);
  if (!found) throw new Error(`No row for ${id}`);
  return found;
};

const songs = (count: number) =>
  Array.from({ length: count }, () => ({ status: 'ready' as const, created_by: 'Sam' }));

beforeEach(() => {
  localStorage.clear();
  setAuthUser('Sam');
});

describe('the achievements dialog', () => {
  it('renders nothing while closed', () => {
    render(<AchievementsDialog isOpen={false} onClose={() => {}} user="Sam" />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('lists every achievement, in a group for somebody new and one for regulars', () => {
    open();
    expect(screen.getByRole('heading', { level: 2, name: 'Achievements' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'First steps' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Regulars' })).toBeInTheDocument();
    expect(document.querySelectorAll('[data-achievement]')).toHaveLength(ACHIEVEMENTS.length);
    for (const achievement of ACHIEVEMENTS) {
      expect(row(achievement.id)).toHaveTextContent(achievement.name);
      expect(row(achievement.id)).toHaveTextContent(achievement.how);
    }
  });

  it('says how many are earned and whose they are', () => {
    noteMark('demo');
    noteMark('tour');
    open();
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      `2 of ${ACHIEVEMENTS.length} earned. They are kept in this browser, under the nickname Sam.`
    );
  });

  it('marks an earned one and says when it was earned', () => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 3, 20, 0).getTime());
    noteMark('demo');
    vi.restoreAllMocks();
    open();
    expect(row('sound-check')).toHaveAttribute('data-earned', 'true');
    expect(
      within(row('sound-check')).getByRole('heading', { level: 4, name: 'Earned: Sound check' })
    ).toBeInTheDocument();
    expect(row('sound-check')).toHaveTextContent('2026');
    expect(row('grand-tour')).toHaveAttribute('data-earned', 'false');
    expect(
      within(row('grand-tour')).getByRole('heading', {
        level: 4,
        name: 'Not earned yet: The grand tour',
      })
    ).toBeInTheDocument();
  });

  it('shows how far along a count is', () => {
    noteLibrary(songs(4));
    open();
    expect(row('opening-night')).toHaveAttribute('data-earned', 'true');
    expect(row('setlist')).toHaveTextContent('4 of 10');
    expect(row('songbook')).toHaveTextContent('4 of 25');
  });

  it('shows the best score so far for the ones about singing in tune', () => {
    notePracticePass({ songId: 'a', share: 0.62, whole: true }, new Date(2026, 11, 3, 12));
    open();
    expect(row('crowd-pleaser')).toHaveTextContent('Best so far: 62%');
    expect(row('showstopper')).toHaveTextContent('Best so far: 62%');
  });

  it('counts each group', () => {
    noteLibrary(songs(10));
    noteMark('demo');
    open();
    const first = document.querySelector<HTMLElement>('[data-group="first"]')!;
    const regular = document.querySelector<HTMLElement>('[data-group="regular"]')!;
    const firstTotal = ACHIEVEMENTS.filter((a) => a.group === 'first').length;
    const regularTotal = ACHIEVEMENTS.filter((a) => a.group === 'regular').length;
    expect(first).toHaveTextContent(`2 of ${firstTotal}`);
    expect(regular).toHaveTextContent(`1 of ${regularTotal}`);
  });

  it('lights a row the moment it is earned while the list is open', () => {
    open();
    expect(row('sound-check')).toHaveAttribute('data-earned', 'false');
    act(() => noteMark('demo'));
    expect(row('sound-check')).toHaveAttribute('data-earned', 'true');
  });

  it('shows the signed-in nickname’s own, not another’s', () => {
    noteMark('demo', 'Alex');
    open('Sam');
    expect(row('sound-check')).toHaveAttribute('data-earned', 'false');
  });

  it('switches the notices off and on', async () => {
    const user = userEvent.setup();
    open();
    const notices = screen.getByRole('switch', { name: 'Tell me when I earn one' });
    expect(notices).toBeChecked();

    await user.click(notices);
    expect(notices).not.toBeChecked();
    expect(achievementNotices()).toBe(false);

    await user.click(notices);
    expect(notices).toBeChecked();
    expect(achievementNotices()).toBe(true);
  });

  it('closes from its buttons', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<AchievementsDialog isOpen onClose={onClose} user="Sam" />);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'Close achievements' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
