/**
 * Why a server cannot do something is written by the server for its owner. The page says it
 * in words for whoever is singing.
 */
import { describe, expect, it } from 'vitest';
import { plainReason } from '../../utils/serverReason';

describe('a reason the server gives, as the page words it', () => {
  it.each([
    [
      'audio-separator is not installed (see requirements-ml.txt)',
      'the software it needs is not installed',
    ],
    ['PyTorch is not installed', 'the software it needs is not installed'],
    ['torchaudio is not installed', 'the software it needs is not installed'],
    [
      'torchaudio 2.1 is too old (2.10 or newer is needed)',
      'the software it needs is not installed',
    ],
    ['the modal package is not installed', 'the cloud GPU is not set up'],
    [
      'Modal credentials are missing (MODAL_TOKEN_ID and MODAL_TOKEN_SECRET)',
      'the cloud GPU is not set up',
    ],
    [
      'Model weights are not downloaded and automatic download is disabled',
      'its model is not downloaded',
    ],
    [
      'The MMS model is not downloaded and automatic download is disabled',
      'its model is not downloaded',
    ],
  ])('%s', (written, shown) => {
    expect(plainReason(written)).toBe(shown);
  });

  it('leaves a reason that is already plain as the server wrote it', () => {
    expect(plainReason('Not enough memory')).toBe('Not enough memory');
    expect(plainReason('  ')).toBe('');
    expect(plainReason(null)).toBe('');
  });

  it('never names a package, a file or a setting', () => {
    for (const written of [
      'audio-separator is not installed (see requirements-ml.txt)',
      'Modal credentials are missing (MODAL_TOKEN_ID and MODAL_TOKEN_SECRET)',
      'PyTorch is not installed',
    ]) {
      expect(plainReason(written)).not.toMatch(/requirements|MODAL_|PyTorch|audio-separator/);
    }
  });
});
