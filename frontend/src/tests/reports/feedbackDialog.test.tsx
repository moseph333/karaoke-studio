/**
 * The feedback dialog: the note, the context that will be sent, and a thank-you after.
 */

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FeedbackDialog } from '../../components/feedback/FeedbackDialog';
import { HelpModal } from '../../components/HelpModal';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the feedback dialog', () => {
  it('shows what will be sent and thanks the sender', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/api/health')) {
          return new Response(JSON.stringify({ version: '2.36.0' }), {
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ ok: true }), {
          headers: { 'Content-Type': 'application/json' },
        });
      })
    );

    render(<FeedbackDialog open onClose={() => {}} screen="studio" />);

    expect(await screen.findByText(/Karaoke Studio 2.36.0/)).toBeInTheDocument();
    expect(screen.getByText(/From the studio/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Your note'), 'The timeline is hard to tap.');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    expect(
      await screen.findByText('Thanks. The person who runs this will see it.')
    ).toBeInTheDocument();
  });
});

describe('feedback from Help', () => {
  it('offers Send feedback in the studio Help', () => {
    render(<HelpModal isOpen onClose={() => {}} />);
    expect(screen.getByRole('button', { name: 'Send feedback' })).toBeInTheDocument();
  });
});
