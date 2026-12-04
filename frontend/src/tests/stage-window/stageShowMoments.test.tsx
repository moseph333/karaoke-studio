/**
 * What a stage window draws for a show's moments: the note on the card that calls a singer,
 * the count that walks them on, the host's shout-out with and without confetti, and the
 * night's credits with the card they leave behind.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { StageWindow } from '../../components/stage-window/StageWindow';
import { creditsOf, rollSeconds } from '../../utils/showCredits';
import {
  STAGE_CHANNEL_NAME,
  type StageCredits,
  type StageMessage,
  type StageScene,
} from '../../utils/stageLink';

const HOST = 'host-1';
const NOW = Date.UTC(2026, 11, 4, 22, 0, 0);

function openHost() {
  const channel = new BroadcastChannel(STAGE_CHANNEL_NAME);
  return {
    show: (scene: StageScene | null) =>
      act(() => channel.postMessage({ type: 'scene', from: HOST, scene } as StageMessage)),
  };
}

const sceneOf = () => screen.getByTestId('stage-window').getAttribute('data-scene');
const alex = { singer: 'Alex', title: 'Dancing Queen', artist: 'ABBA' };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the card that calls a singer', () => {
  it('says what the room’s history knows of them', () => {
    render(<StageWindow />);
    const host = openHost();

    host.show({
      kind: 'upnext',
      title: 'Thursday night',
      now: { ...alex, note: 'First time here' },
      next: [],
    });

    expect(screen.getByRole('heading', { name: 'Alex' })).toBeInTheDocument();
    expect(screen.getByTestId('stage-singer-note')).toHaveTextContent('First time here');
  });

  it('says nothing of a singer the history has nothing on', () => {
    render(<StageWindow />);
    const host = openHost();

    host.show({ kind: 'upnext', title: 'Thursday night', now: alex, next: [] });

    expect(screen.queryByTestId('stage-singer-note')).toBeNull();
  });
});

describe('the count that walks a singer on', () => {
  it('names the singer and counts 3, 2, 1 down to the moment the song starts', () => {
    render(<StageWindow />);
    const host = openHost();

    host.show({
      kind: 'walkon',
      title: 'Thursday night',
      now: { ...alex, note: '10th song here' },
      until: NOW + 3000,
    });

    expect(sceneOf()).toBe('walkon');
    const card = within(screen.getByTestId('stage-walk-on'));
    expect(card.getByRole('heading', { name: 'Alex' })).toBeInTheDocument();
    expect(card.getByText('Dancing Queen · ABBA')).toBeInTheDocument();
    expect(card.getByText(/Thursday night · Give it up for/)).toBeInTheDocument();
    expect(card.getByTestId('stage-singer-note')).toHaveTextContent('10th song here');
    expect(card.getByTestId('stage-count')).toHaveTextContent('3');

    act(() => void vi.advanceTimersByTime(1100));
    expect(card.getByTestId('stage-count')).toHaveTextContent('2');
    act(() => void vi.advanceTimersByTime(1000));
    expect(card.getByTestId('stage-count')).toHaveTextContent('1');
    // The song is the host's to start: until its scene arrives the count stays at 1
    act(() => void vi.advanceTimersByTime(2000));
    expect(card.getByTestId('stage-count')).toHaveTextContent('1');
  });

  it('picks the count up part-way when the window opens during it', () => {
    render(<StageWindow />);
    const host = openHost();

    host.show({ kind: 'walkon', title: 'Thursday night', now: alex, until: NOW + 1500 });

    expect(screen.getByTestId('stage-count')).toHaveTextContent('2');
  });

  it('gives way to the song when the host starts it', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show({ kind: 'walkon', title: 'Thursday night', now: alex, until: NOW + 3000 });

    host.show({ kind: 'lyrics' });

    expect(screen.queryByTestId('stage-walk-on')).toBeNull();
    expect(sceneOf()).toBe('lyrics');
  });
});

describe('a shout-out', () => {
  it('heads the card that calls a singer and the card with nobody waiting', () => {
    render(<StageWindow />);
    const host = openHost();

    host.show({
      kind: 'upnext',
      title: 'Thursday night',
      now: alex,
      next: [],
      shout: { text: 'Happy birthday Sam!' },
    });
    expect(screen.getByTestId('stage-shout')).toHaveTextContent('Happy birthday Sam!');
    expect(screen.getByRole('heading', { name: 'Alex' })).toBeInTheDocument();
    expect(screen.queryByTestId('stage-confetti')).toBeNull();

    host.show({
      kind: 'idle',
      title: 'Thursday night',
      next: [],
      shout: { text: 'Happy birthday Sam!' },
    });
    expect(screen.getByTestId('stage-shout')).toHaveTextContent('Happy birthday Sam!');
    expect(screen.getByRole('heading', { name: 'Thursday night' })).toBeInTheDocument();
  });

  it('falls under confetti when the host asked for it, drawn the same every time', () => {
    render(<StageWindow />);
    const host = openHost();
    const scene: StageScene = {
      kind: 'idle',
      title: 'Thursday night',
      next: [],
      shout: { text: 'Happy birthday Sam!', confetti: true },
    };

    host.show(scene);
    const confetti = screen.getByTestId('stage-confetti');
    // Decoration: nothing for a screen reader, and nothing at all with less motion asked for
    expect(confetti).toHaveAttribute('aria-hidden', 'true');
    expect(confetti.className).toContain('motion-reduce:hidden');
    expect(confetti.children.length).toBeGreaterThan(20);
    const drawn = confetti.innerHTML;

    host.show({ ...scene, title: 'Friday night' });
    expect(screen.getByTestId('stage-confetti').innerHTML).toBe(drawn);
  });

  it('is gone from the cards once the host takes it down', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show({ kind: 'idle', title: 'Thursday night', next: [], shout: { text: 'Last call' } });

    host.show({ kind: 'idle', title: 'Thursday night', next: [] });

    expect(screen.queryByTestId('stage-shout')).toBeNull();
  });
});

describe('the night’s credits', () => {
  const credits = creditsOf('Thursday night', [
    { singer: 'Alex', song: 'Dancing Queen · ABBA' },
    { singer: 'Bo', song: 'Halo' },
    { singer: 'Alex', song: 'Jolene' },
  ]) as StageCredits;

  it('rolls everybody who sang with their songs, the counts, the honours and thanks', () => {
    render(<StageWindow />);
    const host = openHost();

    host.show({ kind: 'credits', credits, play: 1 });

    expect(sceneOf()).toBe('credits');
    const roll = screen.getByTestId('stage-credits-roll');
    expect(within(roll).getByRole('heading', { name: 'Thursday night' })).toBeInTheDocument();
    const cast = within(screen.getByTestId('stage-credits-cast')).getAllByRole('listitem');
    expect(cast.map((part) => part.textContent)).toEqual([
      'AlexDancing Queen · ABBAJolene',
      'BoHalo',
    ]);
    expect(roll).toHaveTextContent('3 songs · 2 singers');
    expect(roll).toHaveTextContent('Opened the night');
    expect(roll).toHaveTextContent('Sang the most: 2 songs');
    expect(roll).toHaveTextContent('Thank you for singing');
    // As long as the credits are: they pass at one speed
    expect(roll.style.animationDuration).toBe(`${rollSeconds(credits)}s`);
  });

  it('leaves a closing card behind when the roll ends', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show({ kind: 'credits', credits, play: 1 });

    fireEvent.animationEnd(screen.getByTestId('stage-credits-roll'));

    expect(screen.queryByTestId('stage-credits-roll')).toBeNull();
    const end = within(screen.getByTestId('stage-credits-end'));
    expect(end.getByRole('heading', { name: 'Good night' })).toBeInTheDocument();
    expect(end.getByText('Thursday night')).toBeInTheDocument();
    expect(end.getByText('3 songs · 2 singers')).toBeInTheDocument();
  });

  it('rolls from the top when the host rolls them again', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show({ kind: 'credits', credits, play: 1 });
    fireEvent.animationEnd(screen.getByTestId('stage-credits-roll'));

    host.show({ kind: 'credits', credits, play: 2 });

    expect(screen.getByTestId('stage-credits-roll')).toBeInTheDocument();
    expect(screen.queryByTestId('stage-credits-end')).toBeNull();
  });

  it('gives way to the cards when the host takes them down', () => {
    render(<StageWindow />);
    const host = openHost();
    host.show({ kind: 'credits', credits, play: 1 });

    host.show({ kind: 'idle', title: 'Thursday night', next: [] });

    expect(screen.queryByTestId('stage-credits')).toBeNull();
    expect(screen.getByTestId('stage-show-idle')).toBeInTheDocument();
  });
});
