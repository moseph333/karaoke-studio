/**
 * While the server restarts for an update, the proxy in front of it answers a sign-in with
 * its own error page (502, 503, 504). The sign-in read any refusal without the server's own
 * words as "Incorrect passphrase", so somebody typing the right one during a deploy was told
 * it was wrong. Only the server's 401 is about the passphrase now.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthModal } from '../../components/AuthModal';
import { SERVER_DID_NOT_ANSWER, signInRefusal } from '../../utils/signInRefusal';

const WRONG = 'Incorrect passphrase. Please try again.';
const page = (status: number) =>
  new Response('<html><body><h1>Bad Gateway</h1></body></html>', {
    status,
    headers: { 'Content-Type': 'text/html' },
  });
const said = (status: number, detail: unknown) =>
  new Response(JSON.stringify({ detail }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

afterEach(() => vi.restoreAllMocks());

async function signIn(answer: Response) {
  const user = userEvent.setup();
  const onSuccess = vi.fn();
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer);
  render(<AuthModal isOpen requirePassword onSuccess={onSuccess} />);
  await user.type(document.getElementById('auth-password') as HTMLInputElement, 'sing along');
  await user.type(screen.getByLabelText('Your nickname'), 'Ana');
  await user.click(screen.getByRole('button', { name: 'Enter Studio' }));
  return { alert: await screen.findByRole('alert'), onSuccess };
}

describe('what a refused sign-in is called', () => {
  it.each([502, 503, 504, 500])(
    'is the server not answering for a proxy’s %i page',
    async (status) => {
      expect(await signInRefusal(page(status), WRONG)).toBe(SERVER_DID_NOT_ANSWER);
    }
  );

  it('is a wrong passphrase only when the server refuses it', async () => {
    expect(await signInRefusal(page(401), WRONG)).toBe(WRONG);
    expect(await signInRefusal(page(403), WRONG)).toBe(WRONG);
    expect(await signInRefusal(page(404), WRONG)).toBe(SERVER_DID_NOT_ANSWER);
  });

  it('is the server’s own sentence when it sends one, whatever the status', async () => {
    expect(await signInRefusal(said(401, 'Incorrect passphrase'), WRONG)).toBe(
      'Incorrect passphrase'
    );
    expect(await signInRefusal(said(503, 'The library could not be read.'), WRONG)).toBe(
      'The library could not be read.'
    );
  });

  it('still says how long the wait is after too many wrong tries', async () => {
    const limited = new Response('{}', { status: 429, headers: { 'Retry-After': '45' } });

    expect(await signInRefusal(limited, WRONG)).toMatch(/^Too many wrong tries\./);
  });
});

describe('the studio’s sign-in', () => {
  it('says the server did not answer while a proxy answers for it', async () => {
    const { alert, onSuccess } = await signIn(page(502));

    expect(alert).toHaveTextContent(
      'The server did not answer. It may be restarting: try again in a moment.'
    );
    expect(alert).not.toHaveTextContent(/incorrect/i);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('keeps what was typed, for the next try', async () => {
    await signIn(page(503));

    expect(document.getElementById('auth-password')).toHaveValue('sing along');
    expect(screen.getByLabelText('Your nickname')).toHaveValue('Ana');
  });

  it('still says a wrong passphrase is wrong', async () => {
    const { alert } = await signIn(said(401, 'Incorrect passphrase'));

    expect(alert).toHaveTextContent('Incorrect passphrase');
  });
});
