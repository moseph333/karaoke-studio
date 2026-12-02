/**
 * axe-core over a page as the browser lays it out and styles it, at WCAG 2.1 A and AA: what
 * `accessibility.spec.ts` holds every screen to, and what a spec about one screen's states
 * (a show's search with a video being watched) holds those to.
 */

import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const LABEL_IN_NAME = 'label-content-name-mismatch';

// A word on the stage is drawn twice, one over the other: the word, and the lit fill that
// sweeps across it as it is sung. axe reads both and wants "City City" in a name that says
// "City" once, as the stage shows it. Those buttons are left out of that one rule; every
// other control is held to it (a name that contains the words the control shows, WCAG
// 2.5.3), and the word buttons to every other rule.
const DRAWN_TWICE = '.ks-word';

/** What axe finds wrong with the page, one line each; none when it is as it should be. */
export async function violations(page: Page): Promise<string[]> {
  const general = await new AxeBuilder({ page })
    .withTags(WCAG)
    .disableRules([LABEL_IN_NAME])
    .analyze();
  const labels = await new AxeBuilder({ page })
    .withRules([LABEL_IN_NAME])
    .exclude(DRAWN_TWICE)
    .analyze();
  return [...general.violations, ...labels.violations].flatMap((violation) =>
    violation.nodes.map((node) => `${violation.id}: ${node.target.join(' ')} (${violation.help})`)
  );
}
