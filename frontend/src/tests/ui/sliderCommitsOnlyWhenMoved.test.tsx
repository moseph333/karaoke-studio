/**
 * A slider that commits its value when the thumb is let go (a song's position on a show's
 * host screen) used to commit on any key coming up and whenever the focus left it. Tab
 * passing through it committed the value it happened to show, which moved the room's song
 * back by up to a second, twice. And a move back to the value it was mounted with was
 * never committed, which froze the position at 0:00.
 */
import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Slider } from '../../components/ui/Slider';

const Position = ({ onEnd, start = 30 }: { onEnd: (value: number) => void; start?: number }) => {
  const [value, setValue] = useState(start);
  return (
    <>
      <button type="button">Before</button>
      <Slider
        label="Song position"
        value={value}
        min={0}
        max={100}
        step={1}
        onChange={setValue}
        onChangeEnd={onEnd}
      />
      <button type="button">After</button>
    </>
  );
};

describe('a slider that commits when it is let go', () => {
  it('commits nothing when Tab only passes through it', async () => {
    const user = userEvent.setup();
    const onEnd = vi.fn();
    render(<Position onEnd={onEnd} />);
    screen.getByRole('button', { name: 'Before' }).focus();

    await user.tab();
    expect(screen.getByRole('slider', { name: 'Song position' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();

    expect(onEnd).not.toHaveBeenCalled();
  });

  it('commits once after the thumb is moved with a key', () => {
    const onEnd = vi.fn();
    render(<Position onEnd={onEnd} />);
    const slider = screen.getByRole('slider', { name: 'Song position' });

    fireEvent.change(slider, { target: { value: '35' } });
    fireEvent.keyUp(slider, { key: 'ArrowRight' });
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenLastCalledWith(35);

    // Leaving it afterwards commits nothing more
    fireEvent.blur(slider);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('commits a move back to the value it started with', () => {
    const onEnd = vi.fn();
    render(<Position onEnd={onEnd} start={0} />);
    const slider = screen.getByRole('slider', { name: 'Song position' });

    fireEvent.change(slider, { target: { value: '40' } });
    fireEvent.change(slider, { target: { value: '0' } });
    fireEvent.pointerUp(slider);

    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenLastCalledWith(0);
  });
});
