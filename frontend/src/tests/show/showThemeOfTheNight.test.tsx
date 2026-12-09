/**
 * The night's theme, from the host's choice to the screens that wear it: the host
 * screen takes its colours, the cards the stage window shows between singers are dressed in
 * it, and the choice is kept for a reload. The song on stage is not the theme's.
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, within } from '@testing-library/react';
import { ShowScreen } from '../../components/show/ShowScreen';
import { StageWindow } from '../../components/stage-window/StageWindow';
import { ToastProvider } from '../../hooks/useToast';
import { SHOW_QUEUE_STORAGE_KEY, type ShowQueue } from '../../utils/showQueue';
import {
  BULBS_PER_ROW,
  SHOW_THEME_STORAGE_KEY,
  SHOW_THEME_GROUPS,
  showTheme,
} from '../../utils/showThemes';
import {
  STAGE_CHANNEL_NAME,
  STAGE_HOLD_MS,
  type StageMessage,
  type StageScene,
} from '../../utils/stageLink';

const queue: ShowQueue = [
  {
    id: 'e1',
    singer: 'Alex',
    status: 'waiting',
    source: { kind: 'youtube', videoId: 'a3vO3thiYV4', title: 'Dancing Queen', artist: 'Zoom' },
  },
];

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }))
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function openHost() {
  const view = render(
    <ToastProvider>
      <ShowScreen />
    </ToastProvider>,
    { container: document.body.appendChild(document.createElement('div')) }
  );
  return { host: within(view.container), close: () => view.unmount() };
}

function openStage() {
  const view = render(<StageWindow />, {
    container: document.body.appendChild(document.createElement('div')),
  });
  return within(view.container);
}

const pick = (host: ReturnType<typeof openHost>['host'], name: string) => {
  const select = host.getByLabelText('Theme of the night') as HTMLSelectElement;
  const option = Array.from(select.options).find((o) => o.text === name);
  fireEvent.change(select, { target: { value: option?.value } });
};

const root = () => document.documentElement;

describe('the host’s choice of a theme', () => {
  it('offers no theme, the occasions and the themes for any night, and starts with none', () => {
    const { host } = openHost();
    const select = host.getByLabelText('Theme of the night') as HTMLSelectElement;

    expect(Array.from(select.options).map((option) => option.text)).toEqual([
      'No theme',
      ...SHOW_THEME_GROUPS.flatMap((group) => group.themes.map((theme) => theme.name)),
    ]);
    // Each kind under its own heading
    expect(Array.from(select.querySelectorAll('optgroup')).map((group) => group.label)).toEqual([
      'Occasions',
      'Any night',
    ]);
    expect(
      within(select.querySelector('optgroup[label="Any night"]') as HTMLElement)
        .getAllByRole('option')
        .map((option) => option.textContent)
    ).toContain('Campfire');
    expect(select).toHaveValue('');
    expect(root()).not.toHaveAttribute('data-show-theme');
    expect(host.queryByTestId('theme-bulbs')).toBeNull();
  });

  it('puts the theme’s colours on the host screen, and takes them off again', () => {
    const { host } = openHost();

    pick(host, 'Halloween');

    expect(root()).toHaveAttribute('data-show-theme', 'halloween');
    expect(root().style.getPropertyValue('--theme-bg')).toBe('#0e0816');
    expect(root().style.getPropertyValue('--theme-bg-rgb')).toBe('14 8 22');
    expect(root().style.getPropertyValue('--theme-accent')).toBe('#ff8a1f');
    expect(root().style.getPropertyValue('--theme-warning')).toBe('#ffd21f');
    // A quiet strip of the theme's bulbs says which night it is; nothing on this screen moves
    const bulbs = host.getByTestId('theme-bulbs');
    expect(bulbs).toHaveAttribute('aria-hidden', 'true');
    expect(bulbs.children).toHaveLength(BULBS_PER_ROW);
    expect(host.queryByTestId('card-dressing')).toBeNull();

    pick(host, 'Christmas');
    expect(root()).toHaveAttribute('data-show-theme', 'christmas');
    expect(root().style.getPropertyValue('--theme-bg')).toBe('#07180f');
    // A colour Halloween replaced and Christmas does not is the app's own again
    expect(root().style.getPropertyValue('--theme-warning')).toBe('');
    expect(root().style.getPropertyValue('--theme-accent')).toBe('');

    pick(host, 'No theme');
    expect(root()).not.toHaveAttribute('data-show-theme');
    expect(root().style.getPropertyValue('--theme-bg')).toBe('');
    expect(host.queryByTestId('theme-bulbs')).toBeNull();
  });

  it('gives the page back as it was when the host screen closes', () => {
    const { host, close } = openHost();
    pick(host, "Valentine's Day");
    expect(root()).toHaveAttribute('data-show-theme', 'valentines');

    close();

    expect(root()).not.toHaveAttribute('data-show-theme');
    expect(root().style.getPropertyValue('--theme-bg')).toBe('');
  });

  it('keeps the theme for a reload', () => {
    const first = openHost();
    pick(first.host, "New Year's Eve");
    expect(localStorage.getItem(SHOW_THEME_STORAGE_KEY)).toBe('new_year');
    first.close();

    const { host } = openHost();
    expect(host.getByLabelText('Theme of the night')).toHaveValue('new_year');
    expect(root()).toHaveAttribute('data-show-theme', 'new_year');
  });

  it('opens with no theme when what was kept is not one', () => {
    localStorage.setItem(SHOW_THEME_STORAGE_KEY, 'easter');

    const { host } = openHost();

    expect(host.getByLabelText('Theme of the night')).toHaveValue('');
    expect(root()).not.toHaveAttribute('data-show-theme');
  });
});

describe('the stage window’s cards in the night’s theme', () => {
  it('dresses the card between singers, and undresses it with the theme', () => {
    localStorage.setItem(SHOW_QUEUE_STORAGE_KEY, JSON.stringify(queue));
    const stage = openStage();
    const { host } = openHost();

    const plain = stage.getByTestId('stage-up-next');
    expect(plain).not.toHaveAttribute('data-show-theme');
    expect(stage.queryByTestId('card-dressing')).toBeNull();

    pick(host, 'Christmas');

    const card = stage.getByTestId('stage-up-next');
    expect(card).toHaveAttribute('data-show-theme', 'christmas');
    // The card carries the colours itself: the stage window's page is not the host's
    expect(card.style.getPropertyValue('--theme-bg')).toBe('#07180f');
    const dressing = stage.getByTestId('card-dressing');
    expect(dressing).toHaveAttribute('aria-hidden', 'true');
    expect(dressing).toHaveAttribute('data-pieces', 'snow');
    expect(dressing.querySelectorAll('.ks-piece')).toHaveLength(
      showTheme('christmas')!.pieces.count
    );
    // Bulbs along the top and the bottom
    expect(dressing.querySelectorAll('.ks-bulb')).toHaveLength(2 * BULBS_PER_ROW);
    // The words are the card's as before
    expect(stage.getByRole('heading', { name: 'Alex' })).toBeInTheDocument();

    pick(host, 'No theme');
    expect(stage.getByTestId('stage-up-next')).not.toHaveAttribute('data-show-theme');
    expect(stage.queryByTestId('card-dressing')).toBeNull();
  });

  it('dresses the card of an empty night too', () => {
    const stage = openStage();
    const { host } = openHost();

    pick(host, 'Halloween');

    expect(stage.getByTestId('stage-show-idle')).toHaveAttribute('data-show-theme', 'halloween');
    expect(stage.getByTestId('card-dressing')).toHaveAttribute('data-pieces', 'bat');
  });

  it('keeps the theme on the night’s name while the host screen is away', () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const stage = openStage();
    const { host, close } = openHost();
    pick(host, 'Christmas');

    // The host screen is reloaded: the stage holds the night's name, still dressed
    close();

    const held = stage.getByTestId('stage-show-idle');
    expect(stage.getByTestId('stage-window')).toHaveAttribute('data-scene', 'held');
    expect(held).toHaveAttribute('data-show-theme', 'christmas');
    expect(stage.getByTestId('card-dressing')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(STAGE_HOLD_MS + 100);
    });
    expect(stage.queryByTestId('card-dressing')).toBeNull();
    expect(stage.getByTestId('stage-idle')).toBeInTheDocument();
  });

  it('draws a card whose theme it does not know as a plain one', () => {
    const stage = openStage();
    const channel = new BroadcastChannel(STAGE_CHANNEL_NAME);
    const scene: StageScene = { kind: 'idle', title: 'Friday', next: [], theme: 'easter' };
    const message: StageMessage = { type: 'scene', from: 'host-1', scene };

    act(() => channel.postMessage(message));

    expect(stage.getByRole('heading', { name: 'Friday' })).toBeInTheDocument();
    expect(stage.getByTestId('stage-show-idle')).not.toHaveAttribute('data-show-theme');
    expect(stage.queryByTestId('card-dressing')).toBeNull();
    channel.close();
  });
});
