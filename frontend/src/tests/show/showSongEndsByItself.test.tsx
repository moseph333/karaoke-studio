/**
 * A song that ends by itself on a show's host screen. "Now singing" gives way to "Up next"
 * and takes the button the keyboard was on with it; the focus used to be left on the page
 * and nothing said the song was over.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useSongEnded } from '../../hooks/useSongEnded';
import type { ShowEntry } from '../../utils/showQueue';

const singer = (id: string, name: string) => ({ id, singer: name }) as unknown as ShowEntry;
const ANA = singer('a', 'Ana');
const BO = singer('b', 'Bo');

/** A panel as the host screen draws it: buttons while a singer is on, a heading always. */
const Panel = ({ current, next }: { current: ShowEntry | null; next: ShowEntry | null }) => {
  const said = useSongEnded(current, next, 'now-heading');
  return (
    <>
      <h2 id="now-heading" tabIndex={-1}>
        {current ? 'Now singing' : 'Up next'}
      </h2>
      {current && <button type="button">Song is over</button>}
      <button type="button">Add a singer</button>
      <p role="status">{said}</p>
    </>
  );
};

describe('a song that ends by itself', () => {
  it('moves the focus from the button that left to the new heading and says who is next', () => {
    const { rerender } = render(<Panel current={ANA} next={BO} />);
    screen.getByRole('button', { name: 'Song is over' }).focus();
    expect(screen.getByRole('status')).toHaveTextContent('');

    rerender(<Panel current={null} next={BO} />);

    expect(screen.getByRole('heading', { name: 'Up next' })).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('Ana’s song has ended. Up next: Bo.');
  });

  it('leaves the focus alone when it is on a control that stayed', () => {
    const { rerender } = render(<Panel current={ANA} next={null} />);
    const add = screen.getByRole('button', { name: 'Add a singer' });
    add.focus();

    rerender(<Panel current={null} next={null} />);

    expect(add).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('Ana’s song has ended.');
  });

  it('says nothing more once the next singer is on', () => {
    const { rerender } = render(<Panel current={ANA} next={BO} />);
    rerender(<Panel current={null} next={BO} />);
    rerender(<Panel current={BO} next={null} />);
    expect(screen.getByRole('status')).toHaveTextContent('');
  });
});
