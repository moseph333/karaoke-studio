/**
 * An export option's box is drawn beside a see-through native checkbox, and its focus ring
 * is a shadow. Windows contrast themes draw no shadows, so the box also carries a
 * see-through outline, which those themes show in a system colour.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ExportCheckOption } from '../../components/export/ExportCheckOption';

describe('an export option in a contrast theme', () => {
  it('outlines the drawn box when the keyboard is on its checkbox', () => {
    render(
      <ExportCheckOption
        label="Show the chords"
        checked={false}
        onChange={vi.fn()}
        testId="option"
        containerTestId="option-row"
      />
    );
    const box = screen.getByTestId('option').nextElementSibling as HTMLElement;
    const classes = box.className.split(/\s+/);
    expect(classes).toContain('peer-focus-visible:outline');
    expect(classes).toContain('peer-focus-visible:outline-2');
    expect(classes).toContain('peer-focus-visible:outline-transparent');
    // The ring stays for every other theme
    expect(classes).toContain('peer-focus-visible:ring-2');
    expect(screen.getByTestId('option').className.split(/\s+/)).toContain('peer');
  });
});
