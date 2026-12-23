/**
 * Three common failures had no plain reason of their own. "This video is unavailable"
 * missed the rule written for "Video unavailable" and got "Something went wrong". YouTube's
 * 403 was read as a network error: "usually temporary, try again in a minute". And a lookup
 * that could not search YouTube at all had no rule.
 */
import { describe, expect, it } from 'vitest';
import { explainProcessingError } from '../../utils/processingErrors';

const GONE = 'This song is no longer available at that link.';

describe('an unavailable video', () => {
  it.each([
    'ERROR: [youtube] abc: Video unavailable',
    'ERROR: [youtube] abc: This video is unavailable',
    'ERROR: [youtube] abc: This video is not available',
    'ERROR: [youtube] abc: This video isn’t available anymore',
    "ERROR: [youtube] abc: This content isn't available.",
  ])('%j is a song that is gone', (error) => {
    const reason = explainProcessingError(error);

    expect(reason.summary).toBe(GONE);
    expect(reason.retry).toBe('no');
    expect(reason.another).toBe('first');
  });

  it('is still a private video when it says so', () => {
    expect(
      explainProcessingError('ERROR: [youtube] abc: Video unavailable. This video is private')
        .summary
    ).toMatch(/private/);
  });

  it('is still a region block when it says so', () => {
    expect(
      explainProcessingError('The uploader has not made this video available in your country')
        .summary
    ).toMatch(/blocked in the region/);
  });

  it('leaves a format YouTube would not hand over as it was', () => {
    expect(
      explainProcessingError('ERROR: [youtube] abc: Requested format is not available').summary
    ).toMatch(/would not hand over/);
  });
});

describe('a download the site refused with 403', () => {
  const reason = explainProcessingError(
    'ERROR: unable to download video data: HTTP Error 403: Forbidden'
  );

  it('is said as a refusal, not as a download that did not get through', () => {
    expect(reason.summary).toMatch(/refused to hand over .* 403/);
    expect(reason.advice).not.toMatch(/usually temporary|in a minute/);
    expect(reason.advice).toMatch(/Try again later/);
    expect(reason.advice).toMatch(/another upload/);
  });

  it('may work later or with another upload, so neither is lit', () => {
    expect(reason.retry).toBe('also');
    expect(reason.another).toBe('also');
  });

  it('leaves a server error a download that did not get through', () => {
    expect(explainProcessingError('HTTP Error 503: Service Unavailable').summary).toBe(
      'The download did not get through.'
    );
  });
});

describe('a YouTube search that failed', () => {
  it('says the server could not search, and that trying again can work', () => {
    const reason = explainProcessingError('YouTube search failed: The read operation timed out');

    expect(reason.summary).toBe('The server could not search YouTube for this song.');
    expect(reason.retry).toBe('first');
    expect(reason.another).toBe('no');
  });

  it('is a sign-in check when that is why', () => {
    expect(
      explainProcessingError('YouTube search failed: Sign in to confirm you’re not a bot').summary
    ).toMatch(/asked for a sign-in/);
  });

  it('is not a song with no matching upload', () => {
    expect(
      explainProcessingError('Could not find “Jolene” by Dolly Parton on YouTube').summary
    ).toMatch(/No YouTube upload of this song matched/);
  });
});

describe('a download the server stopped at its deadline', () => {
  const error = 'The download took longer than 15 minutes and was stopped (DOWNLOAD_TIMEOUT_SEC)';

  it('says the download was too slow, and offers to try again first', () => {
    const reason = explainProcessingError(error);

    expect(reason.summary).toBe('The download was too slow, so the server stopped it.');
    expect(reason.advice).toMatch(/a little at a time.*Try again in a few minutes/);
    expect(reason.retry).toBe('first');
    expect(reason.another).toBe('also');
  });

  it('is not read as a lost connection', () => {
    expect(explainProcessingError(error).summary).not.toBe('The download did not get through.');
  });
});
