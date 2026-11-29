/**
 * The studio's areas are tabs on phones (Stage / Timeline / Mix) and side by side from
 * `md` up, where the tab list is hidden and every area shows: only phones give them tab panel
 * semantics.
 */

import { useMediaQuery } from '../../hooks/useMediaQuery';
import type { StudioWorkspaceTab } from '../../types';

/** True while the workspace areas are tabs (below Tailwind's `md`, as the tab list). */
export function useWorkspaceTabs(): boolean {
  return !useMediaQuery('(min-width: 768px)');
}

/** Tab panel attributes for a workspace area while the areas are tabs. Side by side they are
 *  plain regions, still focusable from script (the key chip moves focus to the mix panel). */
export function workspacePanelProps(tab: StudioWorkspaceTab, asTabs: boolean) {
  return asTabs
    ? { role: 'tabpanel', 'aria-labelledby': `workspace-tab-${tab}`, tabIndex: 0 }
    : { tabIndex: -1 };
}

/** The element that takes focus when script moves to a workspace area. */
export const WORKSPACE_PANEL_IDS: Record<StudioWorkspaceTab, string> = {
  stage: 'workspace-panel-stage',
  timeline: 'workspace-panel-timeline',
  mix: 'workspace-panel-mix-audio',
};

/** Where the stage stops when script scrolls to it on a phone: under the header and the
 *  tab list, both of which stay at the top of the screen. */
export const STAGE_SCROLL_MARGIN =
  'scroll-mt-[calc(6.5rem+env(safe-area-inset-top,0px))] short:scroll-mt-12';

/**
 * Brings the stage to the top of a phone's screen once what was just opened has rendered.
 * Practice opens under the stage, which on a phone is below the song's header and behind the
 * player: without this, pressing Practice there changes nothing the singer can see. Side by
 * side (from `md` up) the stage is already in view, and nothing moves.
 */
export function showStageOnPhone(): void {
  window.requestAnimationFrame(() => {
    if (window.matchMedia?.('(min-width: 768px)')?.matches) return;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    document
      .getElementById(WORKSPACE_PANEL_IDS.stage)
      ?.scrollIntoView?.({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
  });
}

/** Moves focus to a workspace area once the tab switch that shows it has rendered. */
export function focusWorkspacePanel(tab: StudioWorkspaceTab): void {
  window.requestAnimationFrame(() =>
    document.getElementById(WORKSPACE_PANEL_IDS[tab])?.focus({ preventScroll: false })
  );
}
