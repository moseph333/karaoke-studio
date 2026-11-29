/**
 * The fullscreen stage on a phone: the screen is asked to turn the way the stage is shaped
 * once the browser is really fullscreen, a phone that cannot be turned by the page is told to
 * turn by hand, and the stage fills what the browser's bars and the notch leave.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen as page } from '@testing-library/react';
import { LyricDisplay } from '../../components/LyricDisplay';
import { releaseScreenTurn, turnScreenToStage } from '../../utils/screenTurn';
import type { LyricLine } from '../../types';

const lines: LyricLine[] = [
  {
    id: 1,
    text: 'hello world',
    start_time: 1,
    end_time: 3,
    words: [
      { word: 'hello', start_time: 1, end_time: 2 },
      { word: 'world', start_time: 2, end_time: 3 },
    ],
  },
];

const hadOrientation = 'orientation' in window.screen;
const realOrientation = (window.screen as { orientation?: unknown }).orientation;
const realRequest = HTMLElement.prototype.requestFullscreen;

/** A phone browser's `screen.orientation`: `lock` answers as the test says. */
function installOrientation(lock: (wanted: string) => Promise<void>) {
  const orientation = { lock: vi.fn(lock), unlock: vi.fn() };
  Object.defineProperty(window.screen, 'orientation', { configurable: true, value: orientation });
  return orientation;
}

/** A browser with the Fullscreen API: asking makes the stage the fullscreen element. */
function installFullscreen() {
  let element: Element | null = null;
  const show = (next: Element | null) => {
    element = next;
    return Promise.resolve();
  };
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => element,
  });
  HTMLElement.prototype.requestFullscreen = vi.fn(function (this: HTMLElement) {
    return show(this);
  });
  document.exitFullscreen = vi.fn(() => show(null));
}

async function pressFullscreen() {
  await act(async () => {
    fireEvent.click(page.getByTestId('stage-fullscreen-toggle'));
    // The fullscreen request and the turn that follows it
    await Promise.resolve();
    await Promise.resolve();
  });
}

function renderStage(aspectRatio = '16:9') {
  render(<LyricDisplay lines={lines} currentTime={0} duration={60} aspectRatio={aspectRatio} />);
}

beforeEach(() => {
  installFullscreen();
});

afterEach(() => {
  if (hadOrientation) {
    Object.defineProperty(window.screen, 'orientation', {
      configurable: true,
      value: realOrientation,
    });
  } else {
    delete (window.screen as { orientation?: unknown }).orientation;
  }
  HTMLElement.prototype.requestFullscreen = realRequest;
  delete (document as { fullscreenElement?: unknown }).fullscreenElement;
  delete (document as { exitFullscreen?: unknown }).exitFullscreen;
});

describe('turning the screen for the fullscreen stage', () => {
  it('asks for a sideways screen once a wide stage is fullscreen', async () => {
    const orientation = installOrientation(() => Promise.resolve());
    renderStage();

    await pressFullscreen();

    expect(HTMLElement.prototype.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(orientation.lock).toHaveBeenCalledWith('landscape');
  });

  it('asks for an upright screen for a 9:16 stage', async () => {
    const orientation = installOrientation(() => Promise.resolve());
    renderStage('9:16');

    await pressFullscreen();

    expect(orientation.lock).toHaveBeenCalledWith('portrait');
  });

  it('stays fullscreen when the browser refuses to turn the screen', async () => {
    const refused = Object.assign(new Error('refused'), { name: 'NotSupportedError' });
    installOrientation(() => Promise.reject(refused));
    renderStage();

    await pressFullscreen();

    expect(page.getByTestId('lyric-display-stage')).toHaveAttribute('data-fullscreen', 'true');
  });

  it('does not ask a browser that could not go fullscreen', async () => {
    // Safari on an iPhone: no Fullscreen API, so the stage only fills the page
    HTMLElement.prototype.requestFullscreen = undefined as never;
    const orientation = installOrientation(() => Promise.resolve());
    renderStage();

    await pressFullscreen();

    expect(page.getByTestId('lyric-display-stage')).toHaveAttribute('data-fullscreen', 'true');
    expect(orientation.lock).not.toHaveBeenCalled();
  });

  it('lets the screen turn freely again on the way out', async () => {
    const orientation = installOrientation(() => Promise.resolve());
    renderStage();
    await pressFullscreen();

    await pressFullscreen();

    expect(orientation.unlock).toHaveBeenCalled();
    expect(document.exitFullscreen).toHaveBeenCalledTimes(1);
    expect(page.getByTestId('lyric-display-stage')).toHaveAttribute('data-fullscreen', 'false');
  });
});

describe('the line asking for the phone to be turned', () => {
  it('is on the fullscreen stage only, and only shown to an upright touch screen', async () => {
    renderStage();
    expect(page.queryByTestId('stage-turn-hint')).not.toBeInTheDocument();

    await pressFullscreen();

    const hint = page.getByTestId('stage-turn-hint');
    expect(hint).toHaveTextContent('Turn your phone sideways for a bigger stage');
    // Hidden unless the screen is upright and touched: CSS decides, so a phone the browser
    // did turn, a tablet on its side and a desktop never see it
    const classes = hint.className.split(/\s+/);
    expect(classes).toContain('hidden');
    expect(classes).toContain('[@media(orientation:portrait)_and_(pointer:coarse)]:block');
  });

  it('is left out for a 9:16 stage, which already fits an upright phone', async () => {
    renderStage('9:16');

    await pressFullscreen();

    expect(page.queryByTestId('stage-turn-hint')).not.toBeInTheDocument();
  });
});

describe('the fullscreen stage on a phone screen', () => {
  it('is as tall as the browser bars leave and stays inside the notch', async () => {
    renderStage();

    await pressFullscreen();

    const classes = page.getByTestId('lyric-display-stage').className.split(/\s+/);
    expect(classes).toContain('h-dvh');
    expect(classes).not.toContain('h-screen');
    for (const side of ['top', 'right', 'bottom', 'left']) {
      expect(classes.some((c) => c.includes(`env(safe-area-inset-${side},0px)`))).toBe(true);
    }
    // The toolbar sits over the picture, so it clears the notch itself
    expect(page.getByTestId('stage-toolbar').className).toContain('env(safe-area-inset-top,0px)');
    expect(page.getByTestId('stage-toolbar').className).toContain('env(safe-area-inset-right,0px)');
  });

  it('gives the key and mute buttons a 44px target', async () => {
    renderStage();

    await pressFullscreen();

    for (const id of ['stage-pitch-down', 'stage-pitch-up', 'stage-volume-btn']) {
      const classes = page.getByTestId(id).className.split(/\s+/);
      expect(classes).toContain('min-h-[44px]');
      expect(classes).toContain('min-w-[44px]');
    }
  });
});

describe('screenTurn', () => {
  it('answers false where the screen cannot be turned', async () => {
    delete (window.screen as { orientation?: unknown }).orientation;

    await expect(turnScreenToStage('16:9')).resolves.toBe(false);
    expect(() => releaseScreenTurn()).not.toThrow();
  });

  it('answers whether the browser agreed', async () => {
    installOrientation(() => Promise.resolve());
    await expect(turnScreenToStage('16:9')).resolves.toBe(true);

    installOrientation(() => Promise.reject(new Error('not fullscreen')));
    await expect(turnScreenToStage('16:9')).resolves.toBe(false);
  });

  it('survives a browser whose unlock throws', () => {
    const orientation = installOrientation(() => Promise.resolve());
    orientation.unlock.mockImplementation(() => {
      throw new Error('nothing held');
    });

    expect(() => releaseScreenTurn()).not.toThrow();
  });
});
