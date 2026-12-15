/**
 * The bars that stay at the top of the page while it scrolls: the header, the phone's tab
 * list under it and the tap-sync band under both.
 *
 * A pinned (`sticky`) bar holds to its nearest scroll container and lets go where its own
 * parent ends. Both went wrong on phones once: `overflow-x: hidden` on `body` made it a
 * scroll container that never scrolls, so nothing stayed; and the tab list's parent ended
 * above the Mix & Look panels, so it left the screen there. jsdom lays nothing out, so this
 * checks the rules that decide it; where the bars really rest was measured in a browser.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StudioHeader } from '../../components/StudioHeader';
import { MobileStudioWorkspaceTabs } from '../../components/MobileStudioWorkspaceTabs';
import { TapToSyncBanner } from '../../components/timeline/TapToSyncBanner';
import { readFrontendFile } from '../helpers/frontendFiles';

const css = readFrontendFile('src/index.css').replace(/\/\*[\s\S]*?\*\//g, '');
const classesOf = (element: Element) => element.className.split(/\s+/);

/** The declarations of every rule whose selector list is exactly `selector`. */
function declarations(selector: string): string[] {
  const found: string[] = [];
  const rule = /([^{}]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = rule.exec(css))) {
    if (match[1].replace(/\s+/g, ' ').trim() === selector) found.push(match[2]);
  }
  return found;
}

describe('the page lets its bars stay pinned', () => {
  it('cuts sideways overflow off body without making it a scroll container', () => {
    // `hidden` for a browser without `clip`, then `clip` for the rest
    expect(declarations('html, body').join('')).toMatch(/overflow-x:\s*hidden/);
    const body = declarations('body').join('');
    expect(body).toMatch(/overflow-x:\s*clip/);
    expect(css.indexOf('overflow-x: clip')).toBeGreaterThan(css.indexOf('overflow-x: hidden'));
  });

  it('never makes body scroll on its own', () => {
    for (const block of [...declarations('body'), ...declarations('html, body')]) {
      expect(block).not.toMatch(/overflow(?:-y)?:\s*(?:auto|scroll)/);
      expect(block).not.toMatch(/overflow:\s*hidden/);
    }
  });
});

describe('where each bar rests', () => {
  it('pins the header to the top, except on a screen too short for it', () => {
    render(
      <StudioHeader
        currentUser="Friend"
        project={null}
        isLyricsDirty={false}
        onOpenHelp={vi.fn()}
        onOpenAuth={vi.fn()}
        onNewSong={vi.fn()}
        isExportModalOpen={false}
        onOpenExportModal={vi.fn()}
      />
    );

    const header = classesOf(screen.getByRole('banner'));
    expect(header).toEqual(expect.arrayContaining(['sticky', 'top-0', 'z-40', 'short:static']));
    // The status bar of an installed phone app makes it taller
    expect(header).toContain('pt-[env(safe-area-inset-top,0px)]');
  });

  it('pins the phone tab list under the header, however tall the status bar makes it', () => {
    render(<MobileStudioWorkspaceTabs activeTab="stage" onSelectTab={vi.fn()} />);

    const tabs = classesOf(screen.getByTestId('mobile-studio-workspace-tabs'));
    expect(tabs).toEqual(
      expect.arrayContaining([
        'sticky',
        'top-[calc(3.5rem+env(safe-area-inset-top,0px))]',
        // The header is not pinned on a short screen, so the tab list takes the top
        'short:top-0',
        'z-30',
      ])
    );
    expect(tabs).not.toContain('top-[3.5rem]');
  });

  it('pins the tap-sync band under whatever is pinned above it', () => {
    render(
      <TapToSyncBanner
        isActive
        syncMode="line"
        onModeChange={vi.fn()}
        targetLine={{ id: 1, text: 'hello world', start_time: 1, end_time: 3, words: [] }}
        targetIndex={0}
        totalLines={1}
        onTap={vi.fn()}
        onExit={vi.fn()}
      />
    );

    const band = classesOf(screen.getByTestId('tap-to-sync-banner'));
    expect(band).toEqual(
      expect.arrayContaining([
        'sticky',
        // A phone: the header and the tab list
        'top-[calc(6.5rem+env(safe-area-inset-top,0px))]',
        // Side by side: the header alone
        'md:top-[calc(3.625rem+env(safe-area-inset-top,0px))]',
        // The one-screen studio does not scroll, and a short screen pins nothing
        'studio:top-0',
        'short:static',
      ])
    );
    expect(band).not.toContain('top-0');
  });

  it('lets the tab list stay pinned down the Mix & Look panels', () => {
    // Its parent on a phone is the whole workspace, not the section that ends above them
    const workspace = readFrontendFile('src/components/studio/StudioWorkspace.tsx');
    const section = /<section\s+aria-label="Stage and timeline"[\s\S]*?className="([^"]+)"/.exec(
      workspace
    );
    expect(section?.[1].split(/\s+/)).toEqual(expect.arrayContaining(['contents', 'md:flex']));
  });
});

describe('what the keyboard moves to stays clear of the bars', () => {
  // Where a focused control ends up needs a real browser: browser-tests/tests/phone.spec.ts
  const rulesFor = (media: string | null) => {
    const source = media ? css.slice(css.indexOf(media)) : css;
    const html = source.match(/(?:^|[\s}{])html\s*\{([^}]*)\}/g) ?? [];
    return html.join(' ');
  };

  it('stops a scroll short of the header and of the player', () => {
    const page = rulesFor(null);
    expect(page).toContain('scroll-padding-top: calc(3.5rem + env(safe-area-inset-top, 0px))');
    expect(page).toContain('scroll-padding-bottom: var(--dock-height, 0px)');
  });

  it('allows for the tab list on a narrow screen, and for no pinned bar on a short one', () => {
    expect(rulesFor('@media (max-width: 767px)')).toContain(
      'scroll-padding-top: calc(3.5rem + 44px + env(safe-area-inset-top, 0px))'
    );
    expect(rulesFor('@media (max-height: 500px)')).toContain('scroll-padding-top: 0px');
  });
});
