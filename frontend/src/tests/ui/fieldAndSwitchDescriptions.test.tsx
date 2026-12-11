/**
 * A field's error or hint, and a switch's description, are tied to the control they are
 * about: a screen reader says "Type the singer's name first" when the field takes the
 * focus, and says the field is invalid, instead of leaving the sentence to be found.
 */

import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Field, Input, Switch } from '../../components/ui';

describe('a field and what is said about it', () => {
  it('ties an error to its control and marks the control invalid', () => {
    render(
      <Field label="Singer" htmlFor="singer" error="Type the singer’s name first.">
        <Input id="singer" value="" onChange={() => {}} />
      </Field>
    );

    const input = screen.getByRole('textbox', { name: 'Singer' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Type the singer’s name first.');
    // Said when it appears, too
    expect(screen.getByRole('alert')).toHaveTextContent('Type the singer’s name first.');
  });

  it('ties a hint to its control without calling the control invalid', () => {
    render(
      <Field label="Name of the night" htmlFor="night" hint="Shown on the TV between singers.">
        <Input id="night" value="" onChange={() => {}} />
      </Field>
    );

    const input = screen.getByRole('textbox', { name: 'Name of the night' });
    expect(input).toHaveAccessibleDescription('Shown on the TV between singers.');
    expect(input).not.toHaveAttribute('aria-invalid');
  });

  it('keeps a description the control already points at', () => {
    render(
      <>
        <p id="more">Up to 60 letters.</p>
        <Field label="Singer" htmlFor="singer" error="Type the singer’s name first.">
          <Input id="singer" aria-describedby="more" value="" onChange={() => {}} />
        </Field>
      </>
    );

    expect(screen.getByRole('textbox', { name: 'Singer' })).toHaveAccessibleDescription(
      'Up to 60 letters. Type the singer’s name first.'
    );
  });

  it('adds nothing to a field with neither', () => {
    render(
      <Field label="Singer" htmlFor="singer">
        <Input id="singer" value="" onChange={() => {}} />
      </Field>
    );

    const input = screen.getByRole('textbox', { name: 'Singer' });
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(input).not.toHaveAttribute('aria-invalid');
  });
});

describe('a switch and its description', () => {
  it('is described by the sentence under its label, which stays out of its name', () => {
    render(
      <Switch
        checked
        onChange={() => {}}
        label="Count singers in"
        description="The stage window counts 3, 2, 1 before a song starts"
      />
    );

    const control = screen.getByRole('switch', { name: 'Count singers in' });
    expect(control).toHaveAccessibleDescription(
      'The stage window counts 3, 2, 1 before a song starts'
    );
  });

  it('points at nothing when it has no description', () => {
    render(<Switch checked={false} onChange={() => {}} label="Take turns" />);

    expect(screen.getByRole('switch', { name: 'Take turns' })).not.toHaveAttribute(
      'aria-describedby'
    );
  });
});
