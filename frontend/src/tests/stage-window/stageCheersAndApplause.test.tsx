/**
 * What a stage window draws of the room's part in a show: the cheers guests tap on their
 * phones, floating up its edges over whatever is on, and the applause meter after a song,
 * which follows the levels the host screen sends and then shows the score.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import { StageWindow } from '../../components/stage-window/StageWindow';
import { METER_BLOCKS } from '../../utils/showApplause';
import {
  CHEER_PIECES_MAX,
  CHEER_PIECES_PER_BATCH,
  CHEER_STRIP,
  type Cheers,
} from '../../utils/showCheers';
import { STAGE_CHANNEL_NAME, type StageMessage, type StageScene } from '../../utils/stageLink';
import { installFakeYouTube, removeFakeYouTube } from '../helpers/fakeYouTube';

const HOST = 'host-1';
const NOW = Date.UTC(2026, 11, 4, 22, 0, 0);

function openHost(name = HOST) {
  const channel = new BroadcastChannel(STAGE_CHANNEL_NAME);
  const post = (message: StageMessage) => act(() => channel.postMessage(message));
  return {
    show: (scene: StageScene | null) => post({ type: 'scene', from: name, scene }),
    cheer: (cheers: Cheers) => post({ type: 'cheers', from: name, cheers }),
    level: (level: number) => post({ type: 'level', from: name, level }),
  };
}

const pieces = () => screen.queryAllByTestId('stage-cheer');
const alex = { singer: 'Alex', title: 'Dancing Queen' };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  installFakeYouTube();
});
afterEach(() => {
  vi.useRealTimers();
  removeFakeYouTube();
});

describe('cheers from the room', () => {
  it('float up the edges over the song that is on, a piece for each', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show({ kind: 'youtube', videoId: 'a3vO3thiYV4', play: 1 });

    host.cheer({ heart: 2, star: 1 });

    expect(
      pieces()
        .map((piece) => piece.getAttribute('data-cheer-kind'))
        .sort()
    ).toEqual(['heart', 'heart', 'star']);
    // Over the video, not in its place
    expect(screen.getByTestId('stage-window')).toHaveAttribute('data-scene', 'youtube');
    for (const piece of pieces()) {
      const { left, right } = piece.style;
      const inset = parseFloat(left || right);
      expect(left === '' ? right : left).toMatch(/vw$/);
      expect(inset).toBeLessThan(CHEER_STRIP);
      expect(piece.querySelector('svg')).not.toBeNull();
    }
    expect(new Set(pieces().map((piece) => (piece.style.left ? 'left' : 'right'))).size).toBe(2);
  });

  it('are nothing a screen reader or a pointer meets', () => {
    render(<StageWindow />);
    openHost().show({ kind: 'idle', title: 'Friday', next: [] });

    const layer = screen.getByTestId('stage-cheers');

    expect(layer).toHaveAttribute('aria-hidden', 'true');
    expect(layer.className).toContain('pointer-events-none');
    // And not drawn at all for somebody who asked for less motion
    expect(layer.className).toContain('motion-reduce:hidden');
  });

  it('are gone once they have risen', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show({ kind: 'youtube', videoId: 'a3vO3thiYV4', play: 1 });
    host.cheer({ fire: 3 });
    expect(pieces()).toHaveLength(3);

    act(() => void vi.advanceTimersByTime(8000));

    expect(pieces()).toHaveLength(0);
  });

  it('are a handful of pieces for a batch of a hundred, and never more than the edges hold', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show({ kind: 'youtube', videoId: 'a3vO3thiYV4', play: 1 });

    host.cheer({ heart: 100 });
    expect(pieces()).toHaveLength(CHEER_PIECES_PER_BATCH);

    for (let batch = 0; batch < 10; batch += 1) host.cheer({ note: 100 });
    expect(pieces()).toHaveLength(CHEER_PIECES_MAX);

    // Room again once those have risen
    act(() => void vi.advanceTimersByTime(8000));
    host.cheer({ star: 1 });
    expect(pieces()).toHaveLength(1);
  });

  it('are taken only from the show’s own host', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show({ kind: 'youtube', videoId: 'a3vO3thiYV4', play: 1 });

    openHost('somebody-else').cheer({ heart: 5 });

    expect(pieces()).toHaveLength(0);
  });
});

describe('the applause meter', () => {
  const listening: StageScene = {
    kind: 'applause',
    title: 'Friday at Sluggos',
    now: alex,
    until: NOW + 6000,
  };
  const lit = () => Number(screen.getByTestId('stage-meter').getAttribute('data-lit'));

  it('asks the room to make some noise for the singer and counts the seconds down', () => {
    render(<StageWindow />);
    openHost().show(listening);

    expect(screen.getByTestId('stage-window')).toHaveAttribute('data-scene', 'applause');
    const card = within(screen.getByTestId('stage-applause'));
    expect(card.getByText('Friday at Sluggos · Make some noise for')).toBeInTheDocument();
    expect(card.getByRole('heading', { name: 'Alex' })).toBeInTheDocument();
    expect(card.getByTestId('stage-applause-left')).toHaveTextContent('6');
    expect(screen.getByTestId('stage-meter').children).toHaveLength(METER_BLOCKS);
    expect(lit()).toBe(0);

    act(() => void vi.advanceTimersByTime(2100));
    expect(card.getByTestId('stage-applause-left')).toHaveTextContent('4');
    act(() => void vi.advanceTimersByTime(10_000));
    expect(card.getByTestId('stage-applause-left')).toHaveTextContent('0');
  });

  it('lights up as far as the room is loud, and leaves a block at its loudest', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show(listening);

    host.level(0.75);
    expect(lit()).toBe(METER_BLOCKS * 0.75);

    host.level(0.25);
    expect(lit()).toBe(METER_BLOCKS * 0.25);
    const blocks = Array.from(screen.getByTestId('stage-meter').children);
    const held = blocks.findIndex((block) => block.className.includes('bg-theme-text'));
    expect(held).toBe(METER_BLOCKS * 0.75 - 1);
    expect(blocks.filter((block) => block.className.includes('bg-theme-accent'))).toHaveLength(
      METER_BLOCKS * 0.25
    );
  });

  it('takes no level from somebody who is not the host, nor one that is no number', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show(listening);

    openHost('somebody-else').level(1);
    expect(lit()).toBe(0);

    host.level(Number.NaN);
    expect(lit()).toBe(0);
    host.level(9);
    expect(lit()).toBe(METER_BLOCKS);
  });

  it('says the score to beat while the room is at it', () => {
    render(<StageWindow />);
    openHost().show({ ...listening, best: 72 });

    expect(screen.getByTestId('stage-applause')).toHaveTextContent('To beat: 72');
  });

  it('shows the score and a few words for it when the listening is over', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show({ ...listening, best: 72 });
    host.level(0.9);

    host.show({
      ...listening,
      best: 72,
      result: { score: 64, verdict: 'A big cheer', record: false, encore: false },
    });

    const card = within(screen.getByTestId('stage-applause'));
    expect(card.getByText('Friday at Sluggos · The room has spoken')).toBeInTheDocument();
    expect(card.getByTestId('stage-applause-score')).toHaveTextContent('64');
    expect(card.getByTestId('stage-applause-verdict')).toHaveTextContent('A big cheer');
    expect(card.getByText('Loudest tonight: 72')).toBeInTheDocument();
    expect(card.queryByTestId('stage-applause-left')).toBeNull();
    // The blocks stay lit as far as the score, whatever the room does now
    expect(lit()).toBe(Math.round(0.64 * METER_BLOCKS));
    host.level(0.1);
    expect(lit()).toBe(Math.round(0.64 * METER_BLOCKS));
  });

  it('says so when the room was the loudest of the night', () => {
    render(<StageWindow />);
    openHost().show({
      ...listening,
      best: 72,
      result: { score: 93, verdict: 'Encore!', record: true, encore: true },
    });

    const card = within(screen.getByTestId('stage-applause'));
    expect(card.getByTestId('stage-applause-verdict')).toHaveTextContent('Encore!');
    expect(card.getByText('Loudest of the night')).toBeInTheDocument();
    expect(card.queryByText(/Loudest tonight/)).toBeNull();
  });

  it('starts the next singer’s meter from nothing', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show(listening);
    host.level(1);

    host.show({ ...listening, now: { singer: 'Bo', title: 'Jolene' }, until: NOW + 20_000 });

    expect(screen.getByRole('heading', { name: 'Bo' })).toBeInTheDocument();
    expect(lit()).toBe(0);
    const blocks = Array.from(screen.getByTestId('stage-meter').children);
    expect(blocks.some((block) => block.className.includes('bg-theme-text'))).toBe(false);
  });

  it('gives way to the card that calls the next singer', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show(listening);

    host.show({ kind: 'upnext', title: 'Friday at Sluggos', now: alex, next: [] });

    expect(screen.queryByTestId('stage-applause')).toBeNull();
    expect(screen.getByTestId('stage-up-next')).toBeInTheDocument();
  });
});
