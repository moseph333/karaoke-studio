/**
 * Cover art in lists and headers is asked for at the size it is shown, not as downloaded.
 */

import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StudioMetaHeader } from '../../components/StudioMetaHeader';
import { coverArt } from '../../utils/coverArt';
import type { ProjectState } from '../../types';

describe('coverArt', () => {
  it('asks this server for the small square of a picture it keeps', () => {
    expect(coverArt({ id: 'abc', thumbnail_url: '/static/downloads/abc.jpg' })).toEqual({
      src: '/api/project/abc/cover?size=96',
      srcSet: '/api/project/abc/cover?size=96 1x, /api/project/abc/cover?size=192 2x',
    });
  });

  it('puts srcSet before src, so Safari does not fetch both sizes', () => {
    const art = coverArt({ id: 'abc', thumbnail_url: '/static/downloads/abc.jpg' });

    // React sets attributes in key order, and Safari loads `src` as soon as it is set
    expect(Object.keys(art ?? {})).toEqual(['srcSet', 'src']);
  });

  it('names the song by its id, whatever the picture file is called', () => {
    const art = coverArt({ id: 'album-t02', thumbnail_url: '/static/downloads/album.webp' });

    expect(art?.src).toBe('/api/project/album-t02/cover?size=96');
  });

  it('escapes an id that is not address-safe', () => {
    expect(coverArt({ id: 'a b/c', thumbnail_url: '/static/downloads/x.jpg' })?.src).toBe(
      '/api/project/a%20b%2Fc/cover?size=96'
    );
  });

  it('uses a picture on another site as it is', () => {
    const url = 'https://i.ytimg.com/vi/x/hqdefault.jpg';

    expect(coverArt({ id: 'abc', thumbnail_url: url })).toEqual({ src: url });
  });

  it('gives nothing for a song without a picture', () => {
    expect(coverArt({ id: 'abc' })).toBeNull();
    expect(coverArt({ id: 'abc', thumbnail_url: null })).toBeNull();
    expect(coverArt({ id: 'abc', thumbnail_url: '' })).toBeNull();
  });
});

describe('the song header', () => {
  it('draws the small cover, with the larger one for a dense screen', () => {
    const project = {
      id: 'abc',
      track_id: 'abc',
      status: 'ready',
      progress: 100,
      title: 'Neon Skyline',
      artist: 'The Midnight Static',
      thumbnail_url: '/static/downloads/abc.jpg',
    } as ProjectState;

    const { container } = render(
      <StudioMetaHeader project={project} onOpenEditModal={() => {}} onOpenDeleteModal={() => {}} />
    );
    const picture = container.querySelector('img');

    expect(picture?.getAttribute('src')).toBe('/api/project/abc/cover?size=96');
    expect(picture?.getAttribute('srcset')).toContain('/api/project/abc/cover?size=192 2x');
  });
});
