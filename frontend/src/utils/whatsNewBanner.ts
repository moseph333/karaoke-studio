/**
 * The one line the What's new banner shows: the version, and the top one or two features
 * a singer would notice.
 */

import type { WhatsNewRelease } from '../types';
import { bannerVersionLabel, versionCore } from './whatsNewSeen';

const QUIET_SCOPE =
  /^(Tools|Cloud|Docs|Logs|API|Health|Disk|Server|Settings|Owner|Updates|Security|Sign-in):/;

/** A short name for a feature line: Stem Fission when the line is about it, else the words. */
export function featureHighlight(text: string): string {
  if (/stem fission/i.test(text)) return 'Stem Fission';
  const body = text.includes(': ') ? text.slice(text.indexOf(': ') + 2) : text;
  if (body.length <= 72) return body;
  return `${body.slice(0, 70).trim()}…`;
}

/** The release whose notes the banner names: the running one, else the newest. */
export function releaseForBanner(
  releases: WhatsNewRelease[],
  running: string
): WhatsNewRelease | null {
  const core = versionCore(running);
  return releases.find((release) => release.version === core) ?? releases[0] ?? null;
}

/** The banner's sentence, without the See what's new link. */
export function bannerMessage(running: string, release: WhatsNewRelease | null): string {
  const label = bannerVersionLabel(running);
  const highlights = (release?.features ?? [])
    .filter((item) => !QUIET_SCOPE.test(item.text))
    .map((item) => featureHighlight(item.text))
    .filter((name, index, all) => all.indexOf(name) === index)
    .slice(0, 2);
  if (highlights.length === 0) return `Karaoke Studio ${label} is here.`;
  return `Karaoke Studio ${label} is here: ${highlights.join(', ')}.`;
}
