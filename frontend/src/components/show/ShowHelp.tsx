/**
 * Help on a show's host screen: how a night runs from the first singer to the credits, the
 * two keys the screen answers, and what to do about the problems a night runs into most.
 * Its button starts the tour of the screen (`utils/guideStops`, the `show` tour), which
 * points at each part in turn.
 *
 * The studio's Help (`HelpModal`) is about making songs; nothing of it applies here, so the
 * host screen has its own. Its words are in `utils/showHelp`.
 */

import React from 'react';
import { Compass } from 'lucide-react';
import { Button, Kbd } from '../ui';
import { Dialog, DialogFooter, DialogHeader } from '../ui/Dialog';
import { SHOW_PROBLEMS, SHOW_STEPS } from '../../utils/showHelp';
import { FeedbackButton } from '../feedback/FeedbackButton';

export interface ShowHelpProps {
  isOpen: boolean;
  onClose: () => void;
  /** Starts the tour of the host screen; the caller closes this dialog first. */
  onStartTour?: () => void;
}

const HEADING = 'ks-display border-b-2 border-theme-border pb-1 text-[24px] text-theme-text';

export const ShowHelp: React.FC<ShowHelpProps> = ({ isOpen, onClose, onStartTour }) => (
  <Dialog
    open={isOpen}
    onClose={onClose}
    titleId="show-help-title"
    descriptionId="show-help-desc"
    size="2xl"
    dataModal="show-help"
    showDragHandle
    testId="show-help"
  >
    <DialogHeader
      title="Running a show"
      titleId="show-help-title"
      description="How a karaoke night runs from this screen, and what to do when something goes wrong."
      descriptionId="show-help-desc"
      onClose={onClose}
      closeLabel="Close help"
    />

    <div className="space-y-8">
      <section aria-labelledby="show-help-steps">
        <h3 id="show-help-steps" className={HEADING}>
          How a night runs
        </h3>
        <ol className="divide-y divide-theme-border-subtle">
          {SHOW_STEPS.map((step, at) => (
            <li key={step.title} className="flex gap-4 py-3">
              <span
                aria-hidden="true"
                className="ks-display w-6 shrink-0 text-[20px] tabular-nums text-theme-text-muted"
              >
                {at + 1}
              </span>
              <p className="min-w-0 text-base text-theme-text">
                <span className="font-semibold">{step.title}.</span>{' '}
                <span className="text-theme-text-muted">{step.text}</span>
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="show-help-keys">
        <h3 id="show-help-keys" className={HEADING}>
          Keys
        </h3>
        <dl className="divide-y divide-theme-border-subtle">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
            <dt className="w-28 shrink-0">
              <Kbd keys="Space" size="md" />
            </dt>
            <dd className="text-base text-theme-text">Play or pause the song on stage</dd>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
            <dt className="w-28 shrink-0">
              <Kbd keys={['Mod', 'Z']} size="md" />
            </dt>
            <dd className="text-base text-theme-text">Put back what was just ended or taken off</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="show-help-alone">
        <h3 id="show-help-alone" className={HEADING}>
          Running a night alone
        </h3>
        <p className="py-3 text-base text-theme-text">
          <a
            href="/hosting-a-night.md"
            className="font-semibold text-theme-text underline underline-offset-4"
          >
            A one-page guide for a host running a night alone
          </a>
        </p>
      </section>

      <section aria-labelledby="show-help-problems">
        <h3 id="show-help-problems" className={HEADING}>
          Fix a problem
        </h3>
        <ul className="divide-y divide-theme-border-subtle">
          {SHOW_PROBLEMS.map((problem) => (
            <li key={problem.title} className="py-3">
              <p className="text-base font-semibold text-theme-text">{problem.title}</p>
              <p className="mt-1 text-base text-theme-text-muted">{problem.text}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>

    <DialogFooter>
      <FeedbackButton screen="show" />
      <Button variant="ghost" className="min-h-[44px]" onClick={onClose}>
        Close
      </Button>
      {onStartTour && (
        <Button
          variant="secondary"
          className="min-h-[44px]"
          leftIcon={<Compass className="h-4 w-4" aria-hidden="true" />}
          onClick={onStartTour}
        >
          Show me around
        </Button>
      )}
    </DialogFooter>
  </Dialog>
);
