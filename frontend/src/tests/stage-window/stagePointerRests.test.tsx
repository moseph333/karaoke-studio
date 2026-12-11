/**
 * A TV has no pointer: one left over a stage window is put away once it has been still for
 * a few seconds, over the cards and the videos, and is back when it is moved or pressed.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { StageWindow } from '../../components/stage-window/StageWindow';
import { STAGE_CHANNEL_NAME, type StageMessage, type StageScene } from '../../utils/stageLink';
import { YT_STATE } from '../../utils/youtube';
import { FakeYouTubePlayer, installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';

/** As long as the fill-the-screen prompt stays: the two leave together. */
const STILL_MS = 4000;

function openHost() {
  const channel = new BroadcastChannel(STAGE_CHANNEL_NAME);
  return {
    show: (scene: StageScene) =>
      act(() => channel.postMessage({ type: 'scene', from: 'host', scene } as StageMessage)),
  };
}

const stage = () => screen.getByTestId('stage-window');
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
/** The pointer goes to a place on the screen. */
const moveTo = (x: number, y: number) =>
  fireEvent.mouseMove(window, { screenX: x, screenY: y, clientX: x, clientY: y });

const called: StageScene = {
  kind: 'upnext',
  title: 'Friday',
  now: { singer: 'Ana', title: 'Halo' },
  next: [],
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  removeFakeYouTube();
});

describe('the pointer over a stage window’s cards', () => {
  it('is there while the window is being set up, and put away once it has been still', () => {
    render(<StageWindow />);
    openHost().show(called);

    expect(stage()).toHaveAttribute('data-pointer', 'awake');
    expect(stage()).not.toHaveClass('cursor-none');

    wait(STILL_MS);

    expect(stage()).toHaveAttribute('data-pointer', 'resting');
    // On the window and on everything in it: a card's own elements too
    expect(stage()).toHaveClass('cursor-none', '[&_*]:!cursor-none');
  });

  it('is back as soon as it is moved, and put away again when it stops', () => {
    render(<StageWindow />);
    openHost().show(called);
    wait(STILL_MS);

    moveTo(300, 200);
    expect(stage()).toHaveAttribute('data-pointer', 'awake');
    expect(stage()).not.toHaveClass('cursor-none');

    // Still moving: the wait starts again from the last move
    wait(STILL_MS - 500);
    moveTo(320, 210);
    wait(STILL_MS - 500);
    expect(stage()).toHaveAttribute('data-pointer', 'awake');

    wait(500);
    expect(stage()).toHaveAttribute('data-pointer', 'resting');
  });

  it('stays away when the card changes under it: the browser’s own “move” goes nowhere', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show(called);
    moveTo(300, 200);
    wait(STILL_MS);
    expect(stage()).toHaveAttribute('data-pointer', 'resting');

    // The next card: the browser reports a move at the place the pointer already is
    host.show({ kind: 'idle', title: 'Friday', next: [] });
    moveTo(300, 200);

    expect(stage()).toHaveAttribute('data-pointer', 'resting');
  });

  it('is back when it moves in a browser that reports no place on the screen', () => {
    render(<StageWindow />);
    openHost().show(called);
    fireEvent.mouseMove(window, { screenX: 0, screenY: 0, clientX: 640, clientY: 300 });
    wait(STILL_MS);
    expect(stage()).toHaveAttribute('data-pointer', 'resting');

    fireEvent.mouseMove(window, { screenX: 0, screenY: 0, clientX: 660, clientY: 320 });

    expect(stage()).toHaveAttribute('data-pointer', 'awake');
  });

  it('is back when it is pressed without moving', () => {
    render(<StageWindow />);
    openHost().show(called);
    moveTo(300, 200);
    wait(STILL_MS);

    fireEvent.mouseDown(window, { screenX: 300, screenY: 200 });

    expect(stage()).toHaveAttribute('data-pointer', 'awake');
  });

  it('is not woken by a key: Space and the arrows are how a TV is driven', () => {
    render(<StageWindow />);
    openHost().show(called);
    wait(STILL_MS);

    fireEvent.keyDown(window, { key: 'ArrowRight' });

    expect(stage()).toHaveAttribute('data-pointer', 'resting');
  });
});

describe('the pointer over a YouTube video', () => {
  beforeEach(() => installFakeYouTube());

  async function playing() {
    render(<StageWindow />);
    openHost().show({ kind: 'youtube', videoId: 'a3vO3thiYV4', play: 1 });
    await act(async () => {});
    const player = FakeYouTubePlayer.current!;
    act(() => {
      player.ready();
      player.setState(YT_STATE.playing);
    });
    player.calls.length = 0;
    return player;
  }

  it('leaves YouTube’s frame the pointer while it is awake', async () => {
    await playing();

    const video = screen.getByTestId('stage-youtube');
    expect(video).not.toHaveClass('[&>iframe]:pointer-events-none');
  });

  it('takes the frame’s pointer away with the window’s, so none shows over the video', async () => {
    await playing();
    wait(STILL_MS);

    const video = screen.getByTestId('stage-youtube');
    expect(stage()).toHaveAttribute('data-pointer', 'resting');
    expect(video).toHaveClass('[&>iframe]:pointer-events-none');

    moveTo(400, 300);
    expect(video).not.toHaveClass('[&>iframe]:pointer-events-none');
  });

  it('does with a press what YouTube does with one on a video: pauses it, or plays it', async () => {
    const player = await playing();
    wait(STILL_MS);
    const video = screen.getByTestId('stage-youtube');

    fireEvent.pointerDown(video);
    expect(player.calls).toEqual(['pause']);

    // A video the browser would not start: the one click it needs
    act(() => player.setState(YT_STATE.unstarted));
    wait(STILL_MS);
    player.calls.length = 0;
    fireEvent.pointerDown(video);
    expect(player.calls).toEqual(['play']);
  });

  it('leaves a press to YouTube while the pointer is awake', async () => {
    const player = await playing();

    fireEvent.pointerDown(screen.getByTestId('stage-youtube'));

    expect(player.calls).toEqual([]);
  });
});
