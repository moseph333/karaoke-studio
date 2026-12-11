/**
 * A section of the host screen that folds to its heading.
 *
 * The host screen's side column holds what is pressed during a song (add a singer, a
 * shout-out, the music's volume) and the lists a venue sets up once (walk-up songs, the
 * do-not-play list, past nights). Open all at once they are a column several screens long,
 * with the first kind lost among the second. A set-up section is therefore folded: only
 * its heading shows, with a count of what it holds, until the host opens it.
 *
 * The section says where its heading and its body are (`FoldHeading`, `FoldBody`); the
 * screen wraps it in a `ShowFold` that says whether it is open. Without one (the remote,
 * a section shown by itself) the heading is a plain heading and the body is there. A
 * folded body stays mounted and hidden, so a name half typed in it outlasts a look
 * elsewhere.
 */

import React, { createContext, useContext, useId, useMemo } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../utils/cn';
import { focusRing } from '../ui/variants';

export interface FoldState {
  open: boolean;
  onToggle: (open: boolean) => void;
}

interface FoldContextValue extends FoldState {
  bodyId: string;
}

const FoldContext = createContext<FoldContextValue | null>(null);

export interface ShowFoldProps {
  /** Whether the section is open; without it the section does not fold. */
  fold?: FoldState;
  children: React.ReactNode;
}

export const ShowFold: React.FC<ShowFoldProps> = ({ fold, children }) => {
  const bodyId = useId();
  const open = fold?.open;
  const onToggle = fold?.onToggle;
  const value = useMemo(
    () => (open === undefined || !onToggle ? null : { open, onToggle, bodyId }),
    [open, onToggle, bodyId]
  );
  return <FoldContext.Provider value={value}>{children}</FoldContext.Provider>;
};

export interface FoldHeadingProps {
  id: string;
  /** The heading's level: a section's is 2, a part of a section's 3. */
  level?: 2 | 3;
  className?: string;
  /** What the section holds, said beside its name: a count, "Connected". */
  summary?: React.ReactNode;
  children: React.ReactNode;
}

const summaryText =
  'font-theme-body text-base font-semibold normal-case tabular-nums text-theme-text-muted';

export const FoldHeading: React.FC<FoldHeadingProps> = ({
  id,
  level = 2,
  className,
  summary,
  children,
}) => {
  const fold = useContext(FoldContext);
  const Heading = level === 2 ? 'h2' : 'h3';
  const said =
    summary === undefined || summary === null || summary === false || summary === '' ? null : (
      <span className={cn(summaryText, !fold && 'ml-2')}>{summary}</span>
    );
  if (!fold) {
    return (
      <Heading id={id} className={className}>
        {children}
        {said}
      </Heading>
    );
  }
  return (
    <Heading id={id} className={className}>
      <button
        type="button"
        aria-expanded={fold.open}
        aria-controls={fold.bodyId}
        onClick={() => fold.onToggle(!fold.open)}
        // Tailwind resets a button's capitals: the heading's are asked for again
        className={cn(
          'flex min-h-[44px] w-full items-center gap-3 text-left uppercase hover:text-theme-accent',
          focusRing
        )}
      >
        <span className="min-w-0 flex-1 break-words">{children}</span> {said}
        <ChevronDown
          className={cn('h-5 w-5 shrink-0 text-theme-text-muted', fold.open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
    </Heading>
  );
};

/** Everything of the section under its heading. */
export const FoldBody: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const fold = useContext(FoldContext);
  if (!fold) return <>{children}</>;
  return (
    // `contents`: the section lays its body out as if this were not here. The attribute
    // takes a folded body out of the accessibility tree; the class is what hides it
    <div id={fold.bodyId} hidden={!fold.open} className={fold.open ? 'contents' : 'hidden'}>
      {children}
    </div>
  );
};
