/**
 * The sign-up code on the TV: while the host shows it, the stage's cards carry the venue's
 * address as a QR in a corner, and the QR is a real one (dark on white, with its margin).
 */

import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ShowIdleCard, UpNextCard } from '../../components/stage-window/StageCards';
import { QrCode } from '../../components/ui/QrCode';
import { QR_QUIET, qrModules, qrPath } from '../../utils/qr';
import { joinCode, joinUrl, joinUrlShown, slipsCode } from '../../utils/showJoin';

const ADDRESS = 'https://karaoke.example.com/?join=K7Q2M9XD';

describe('a QR code', () => {
  it('has its three finder squares, and is small enough to read off a TV', () => {
    const modules = qrModules(ADDRESS);
    const size = modules.length;

    // A short address fits a small code: big squares at any distance
    expect(size).toBeLessThanOrEqual(33);
    expect(modules.every((row) => row.length === size)).toBe(true);
    // Each finder is a dark 7x7 ring around a dark 3x3 middle: its corners and centre are dark
    for (const [row, column] of [
      [0, 0],
      [0, size - 7],
      [size - 7, 0],
    ]) {
      expect(modules[row][column]).toBe(true);
      expect(modules[row + 6][column + 6]).toBe(true);
      expect(modules[row + 3][column + 3]).toBe(true);
      expect(modules[row + 1][column + 1]).toBe(false);
    }
    // The fourth corner has none
    expect(modules[size - 1][size - 1] && modules[size - 7][size - 7]).toBe(false);
  });

  it('says a different thing for a different address', () => {
    expect(qrPath(qrModules(ADDRESS))).not.toBe(qrPath(qrModules(`${ADDRESS}X`)));
  });

  it('is drawn dark on white inside its quiet margin, whatever the app’s colours', () => {
    render(<QrCode value={ADDRESS} label="Scan to sign up" testId="qr" />);
    const svg = screen.getByRole('img', { name: 'Scan to sign up' });
    const side = qrModules(ADDRESS).length + QR_QUIET * 2;

    expect(svg).toHaveAttribute('viewBox', `0 0 ${side} ${side}`);
    expect(svg.querySelector('rect')).toHaveAttribute('fill', '#ffffff');
    const path = svg.querySelector('path')!;
    expect(path).toHaveAttribute('fill', '#000000');
    // The first run starts at the margin, not at the edge
    expect(path.getAttribute('d')).toMatch(new RegExp(`^M${QR_QUIET} ${QR_QUIET}h7v1h-7z`));
  });
});

describe('the address in the code', () => {
  it('is the page the guest opens, and is read back from it', () => {
    const address = joinUrl('K7Q2M9XD', { origin: 'https://karaoke.example.com', pathname: '/' });

    expect(address).toBe(ADDRESS);
    expect(joinUrlShown(address)).toBe('karaoke.example.com/?join=K7Q2M9XD');
    expect(joinCode('?join=k7q2m9xd')).toBe('K7Q2M9XD');
    expect(joinCode('?join=../../etc')).toBeNull();
    expect(joinCode('?show=1')).toBeNull();
    expect(slipsCode('?slips=K7Q2M9XD')).toBe('K7Q2M9XD');
  });
});

describe('the stage’s cards between singers', () => {
  const next = [{ singer: 'Bo', title: 'Jolene' }];

  it('carry the code in a corner while the host shows it', () => {
    render(<ShowIdleCard title="Friday" next={[]} join={ADDRESS} />);

    const corner = screen.getByTestId('stage-sign-up');
    expect(corner).toHaveTextContent('Scan to sign up from your phone');
    expect(corner).toHaveTextContent('karaoke.example.com/?join=K7Q2M9XD');
    expect(corner.querySelector('svg')).toHaveAttribute('data-qr-value', ADDRESS);
    // With nobody waiting the card points at the phone, not at the host
    expect(screen.getByText('Pick your song from your phone.')).toBeInTheDocument();
  });

  it('carry it beside the singer who is up next, too', () => {
    render(
      <UpNextCard
        title="Friday"
        now={{ singer: 'Ana', title: 'Halo' }}
        next={next}
        join={ADDRESS}
      />
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Ana' })).toBeInTheDocument();
    expect(screen.getByTestId('stage-sign-up')).toBeInTheDocument();
  });

  it('show none while the host does not', () => {
    render(<ShowIdleCard title="Friday" next={[]} />);

    expect(screen.queryByTestId('stage-sign-up')).not.toBeInTheDocument();
    expect(screen.getByText('Tell the host what you want to sing.')).toBeInTheDocument();
  });
});
