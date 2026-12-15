/**
 * An uploaded background video, or a song's loop, moves while the song plays and holds
 * still while it is paused, as every other background does. It used to loop on behind a
 * paused song, with nothing on the stage to stop it.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StageBackground } from '../../components/stage/StageBackground';

const stage = (isPlaying: boolean) => (
  <StageBackground
    media={{ kind: 'video', url: '/static/output/loop.mp4' }}
    isPlaying={isPlaying}
  />
);

describe('a video behind the lyrics', () => {
  let play: ReturnType<typeof vi.spyOn>;
  let pause: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('holds still while the song is paused', () => {
    render(stage(false));
    const video = screen.getByTestId('stage-custom-bg') as HTMLVideoElement;
    expect(video.autoplay).toBe(false);
    expect(play).not.toHaveBeenCalled();
    expect(pause).toHaveBeenCalled();
  });

  it('moves when the song plays and stops again when it is paused', () => {
    const { rerender } = render(stage(false));
    rerender(stage(true));
    expect(play).toHaveBeenCalledTimes(1);

    pause.mockClear();
    rerender(stage(false));
    expect(pause).toHaveBeenCalledTimes(1);
  });
});
