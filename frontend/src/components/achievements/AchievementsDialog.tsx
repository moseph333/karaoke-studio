/**
 * Achievements Dialog
 *
 * Every achievement in its two groups, the ones for somebody new and the ones for regulars.
 * An earned one is lit (the yellow mark) and says when; one still to earn says what to do
 * and how far along it is. The rows come from `utils/achievements`, where the person stands
 * from `useAchievementState`. The switch at the foot turns the notices off for people who
 * would rather not be told.
 */

import React from 'react';
import { useAchievementState } from '../../hooks/useAchievements';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_GROUPS,
  progressText,
  type Achievement,
} from '../../utils/achievements';
import { cn } from '../../utils/cn';
import { Button } from '../ui/Button';
import { Dialog, DialogFooter, DialogHeader } from '../ui/Dialog';
import { Switch } from '../ui/Switch';

export interface AchievementsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** The nickname whose achievements these are. */
  user: string;
}

const earnedOn = (at: number): string =>
  new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export const AchievementsDialog: React.FC<AchievementsDialogProps> = (props) =>
  props.isOpen ? <AchievementsContent {...props} /> : null;

const AchievementsContent: React.FC<AchievementsDialogProps> = ({ onClose, user }) => {
  const { marks, earned, notices, setNotices } = useAchievementState(user);
  const have = ACHIEVEMENTS.filter((achievement) => achievement.id in earned).length;

  const row = (achievement: Achievement) => {
    const at = earned[achievement.id];
    const isEarned = at !== undefined;
    const progress = isEarned ? null : progressText(achievement, marks);
    return (
      <li
        key={achievement.id}
        data-achievement={achievement.id}
        data-earned={isEarned ? 'true' : 'false'}
        className="flex items-start gap-3 border-b border-theme-border-subtle py-3"
      >
        {/* Lit when earned, like a bulb of the marquee */}
        <span
          aria-hidden="true"
          className={cn(
            'mt-1.5 h-3 w-3 shrink-0',
            isEarned ? 'bg-theme-accent' : 'bg-theme-border-subtle'
          )}
        />
        <div className="min-w-0 flex-1">
          <h4
            className={cn(
              'ks-display text-[20px] leading-tight',
              isEarned ? 'text-theme-text' : 'text-theme-text-muted'
            )}
          >
            <span className="sr-only">{isEarned ? 'Earned: ' : 'Not earned yet: '}</span>
            {achievement.name}
          </h4>
          <p className="text-pretty text-sm text-theme-text-muted">{achievement.how}</p>
        </div>
        {(isEarned || progress) && (
          <p
            className={cn(
              'shrink-0 pt-0.5 text-right text-sm tabular-nums',
              isEarned ? 'text-theme-text' : 'text-theme-text-muted'
            )}
          >
            {isEarned ? earnedOn(at) : progress}
          </p>
        )}
      </li>
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      titleId="achievements-title"
      descriptionId="achievements-desc"
      size="lg"
      showDragHandle
      dataModal="achievements"
      testId="achievements-dialog"
    >
      <DialogHeader
        title="Achievements"
        titleId="achievements-title"
        description={`${have} of ${ACHIEVEMENTS.length} earned. They are kept in this browser, under the nickname ${user}.`}
        descriptionId="achievements-desc"
        onClose={onClose}
        closeLabel="Close achievements"
      />
      <div className="space-y-6">
        {ACHIEVEMENT_GROUPS.map((group) => {
          const rows = ACHIEVEMENTS.filter((achievement) => achievement.group === group.id);
          const earnedHere = rows.filter((achievement) => achievement.id in earned).length;
          const headingId = `achievements-group-${group.id}`;
          return (
            <section key={group.id} aria-labelledby={headingId} data-group={group.id}>
              <div className="flex items-baseline justify-between gap-3 border-b-2 border-theme-border pb-1">
                <h3 id={headingId} className="ks-display text-[24px] font-black text-theme-text">
                  {group.title}
                </h3>
                <p className="text-sm tabular-nums text-theme-text-muted">
                  {earnedHere} of {rows.length}
                </p>
              </div>
              <p className="pt-2 text-sm text-theme-text-muted">{group.text}</p>
              <ul>{rows.map(row)}</ul>
            </section>
          );
        })}
        <Switch
          checked={notices}
          onChange={setNotices}
          label="Tell me when I earn one"
          description="A short notice in the corner. Off, they are only listed here."
          testId="achievement-notices"
        />
      </div>
      <DialogFooter>
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </Dialog>
  );
};
