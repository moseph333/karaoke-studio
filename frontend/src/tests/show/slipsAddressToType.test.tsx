/**
 * The address to type on a sign-up slip: the place on one line and the venue's code beside
 * it in large letters, where the whole address used to be 6 pt and broken wherever its
 * line ran out.
 */

import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { SlipsSheet } from '../../components/join/SlipsSheet';
import { slipAddressSizes } from '../../utils/slipAddress';

const CODE = 'K7Q2M9XD';
/** The widths the sizes are reckoned with: a point in millimetres, and a letter's share. */
const PT = 0.3528;
const widthMm = (letters: number, share: number, points: number) => letters * share * points * PT;

describe('the sizes of the address on a slip', () => {
  it('set an everyday address large: the code at 15 pt, the place near 9.5', () => {
    const sizes = slipAddressSizes('karaoke.example.com/?join=', CODE);

    expect(sizes.code).toBe(15);
    expect(sizes.place).toBeGreaterThanOrEqual(9);
    expect(sizes.breaks).toBe(false);
  });

  it('keep the two on the one line of a slip, whatever the place’s length', () => {
    for (const place of [
      'k.co/?join=',
      'karaoke.example.com/?join=',
      'karaoke.the-rusty-anchor.example.org/?join=',
    ]) {
      const sizes = slipAddressSizes(place, CODE);
      const letters = place.length + (sizes.says ? 'or type '.length : 0);
      const line = widthMm(letters, 0.47, sizes.place) + widthMm(CODE.length, 0.7, sizes.code);

      expect(sizes.breaks, place).toBe(false);
      // A slip is 85 mm wide inside its margins
      expect(line, place).toBeLessThanOrEqual(85);
    }
  });

  it('say "or type" before an everyday place, and give a long one the line to itself', () => {
    expect(slipAddressSizes('karaoke.example.com/?join=', CODE).says).toBe(true);

    const longer = slipAddressSizes('karaoke.the-rusty-anchor.example.org/?join=', CODE);
    expect(longer.says).toBe(false);
    // Without the words it is still type a person reads at arm's length
    expect(longer.place).toBeGreaterThanOrEqual(7);
  });

  it('set a longer place smaller, never under 6.5 pt, and only then break it', () => {
    const everyday = slipAddressSizes('karaoke.example.com/?join=', CODE);
    const longer = slipAddressSizes('karaoke.the-rusty-anchor.example.org/?join=', CODE);
    const endless = slipAddressSizes(`karaoke.${'the-rusty-anchor.'.repeat(4)}org/?join=`, CODE);

    expect(longer.place).toBeLessThan(everyday.place);
    expect(longer.place).toBeGreaterThanOrEqual(6.5);
    expect(endless).toMatchObject({ place: 6.5, breaks: true });
  });

  it('keep a code of sixteen characters, the longest there is, to its third of the line', () => {
    const sizes = slipAddressSizes('karaoke.example.com/?join=', CODE + CODE);

    expect(sizes.code).toBeLessThan(15);
    expect(sizes.code).toBeGreaterThanOrEqual(6.5);
    expect(widthMm(16, 0.7, sizes.code)).toBeLessThanOrEqual(30.5);
  });
});

describe('a slip', () => {
  it('carries the address to type on every slip: the place, then the code by itself', () => {
    render(<SlipsSheet code={CODE} />);

    for (const slip of screen.getAllByTestId('slip')) {
      const address = within(slip).getByTestId('slip-address');
      const place = within(address).getByTestId('slip-place');
      const code = within(address).getByTestId('slip-code');

      expect(place).toHaveTextContent(`${window.location.host}/?join=`);
      expect(code).toHaveTextContent(new RegExp(`^${CODE}$`));
      // Read in order, it is the address the QR says, after the words that say what it is for
      expect(address).toHaveTextContent(`or type ${window.location.host}/?join=${CODE}`);
    }
  });

  it('sets the code larger than anything else on the slip but its heading, and breaks neither', () => {
    render(<SlipsSheet code={CODE} />);
    const slip = screen.getAllByTestId('slip')[0];
    const place = within(slip).getByTestId('slip-place').parentElement as HTMLElement;
    const code = within(slip).getByTestId('slip-code');

    expect(code.style.fontSize).toBe('15pt');
    expect(parseFloat(place.style.fontSize)).toBeGreaterThanOrEqual(9);
    expect(place.style.whiteSpace).toBe('nowrap');
    expect(code.style.whiteSpace).toBe('nowrap');
    // The 6 pt line under the QR is gone
    expect(slip.innerHTML).not.toContain('6pt');
  });
});
