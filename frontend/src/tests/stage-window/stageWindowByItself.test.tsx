/**
 * A stage window that hears nothing: opened by its address with no studio or show open, or
 * on another device, where none can ever be heard. It says so on its waiting card after a
 * moment, and what to do about it, and takes it back as soon as a studio or a show speaks.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { ALONE_AFTER_MS, StageWindow } from '../../components/stage-window/StageWindow';
import { STAGE_CHANNEL_NAME, type StageMessage } from '../../utils/stageLink';

/** Another page of the app on the stage link. */
function onTheLink() {
  const channel = new BroadcastChannel(STAGE_CHANNEL_NAME);
  return { says: (message: StageMessage) => act(() => channel.postMessage(message)) };
}

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const note = () => screen.queryByTestId('stage-alone');

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a stage window that nothing reaches', () => {
  it('waits a moment before it says anything: a studio that is open answers at once', () => {
    render(<StageWindow />);

    expect(screen.getByTestId('stage-idle')).toHaveTextContent('Open a song in the studio');
    expect(note()).toBeNull();

    wait(ALONE_AFTER_MS - 100);
    expect(note()).toBeNull();
  });

  it('then says where it has to be opened, and what to do for a TV', () => {
    render(<StageWindow />);

    wait(ALONE_AFTER_MS);

    const said = note();
    expect(said).toHaveTextContent('Nothing is sending to this window yet');
    expect(said).toHaveTextContent('open in this same browser on this computer');
    expect(said).toHaveTextContent('connect it to that computer as a second screen');
    expect(said).toHaveTextContent('opened on another device, this page stays empty');
    // Beside what it waited with, not in its place
    expect(screen.getByTestId('stage-idle')).toHaveTextContent('Open a song in the studio');
  });
});

describe('a stage window a studio or a show reaches', () => {
  it('never says it is by itself once a studio has asked for it', () => {
    render(<StageWindow />);
    const studio = onTheLink();

    studio.says({ type: 'who' });
    wait(ALONE_AFTER_MS * 3);

    expect(screen.getByTestId('stage-idle')).toBeInTheDocument();
    expect(note()).toBeNull();
  });

  it('takes the words back when a studio speaks after them', () => {
    render(<StageWindow />);
    wait(ALONE_AFTER_MS);
    expect(note()).not.toBeNull();

    onTheLink().says({ type: 'who' });

    expect(note()).toBeNull();
    expect(screen.getByTestId('stage-idle')).toBeInTheDocument();
  });

  it('does not say them again when a show it followed has gone', () => {
    render(<StageWindow />);
    const host = onTheLink();

    host.says({ type: 'scene', from: 'host', scene: { kind: 'idle', title: 'Friday', next: [] } });
    expect(screen.getByTestId('stage-show-idle')).toBeInTheDocument();
    // The host screen closes for good: no night's name to hold
    host.says({ type: 'scene', from: 'host', scene: null });
    wait(ALONE_AFTER_MS * 3);

    expect(screen.getByTestId('stage-idle')).toBeInTheDocument();
    expect(note()).toBeNull();
  });

  it('is not reached by another stage window: that one sends no stage', () => {
    render(<StageWindow />);
    const other = onTheLink();

    other.says({ type: 'hello' });
    other.says({ type: 'closed' });
    wait(ALONE_AFTER_MS);

    expect(note()).not.toBeNull();
  });
});
