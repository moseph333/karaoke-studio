/**
 * Picking another video for a singer whose video cannot be played.
 *
 * "That video could not be played. Pick another upload of the song" used to be all the host
 * screen said: there was nothing to pick with. The host had to skip the singer, type their
 * name again, search, add them, and move them back up the line, with the singer standing at
 * the microphone. This dialog searches for the song again, with the words already filled in,
 * and puts the video that is picked in the singer's place: on stage, or where they wait.
 *
 * The search is the one Add a singer uses, and so is the list. The video that cannot be
 * played is left out of it.
 */
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { billedName, type ShowEntry, type ShowSource } from '../../utils/showQueue';
import {
  searchShowVideos,
  searchWordsFor,
  videoSource,
  type ShowVideoResult,
} from '../../utils/showVideos';
import { VideoResults } from '../show-videos/VideoResults';
import { Button, Field, Input, Spinner } from '../ui';
import { Dialog, DialogHeader } from '../ui/Dialog';

const SEARCH_AWAY = 'The search did not answer. Try again in a moment.';

export interface ShowPickVideoProps {
  /** The singer whose video is being replaced; null keeps the dialog closed. */
  entry: ShowEntry | null;
  onPick: (entry: ShowEntry, source: ShowSource) => void;
  onClose: () => void;
}

export const ShowPickVideo: React.FC<ShowPickVideoProps> = ({ entry, onPick, onClose }) => {
  const ids = useId().replace(/:/g, '');
  const titleId = `pick-video-title-${ids}`;
  const descriptionId = `pick-video-about-${ids}`;
  const wordsId = `pick-video-words-${ids}`;
  const [words, setWords] = useState('');
  const [videos, setVideos] = useState<ShowVideoResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = useRef(0);
  const fieldRef = useRef<HTMLInputElement>(null);

  const entryId = entry?.id ?? null;
  const playing = entry?.source.kind === 'youtube' ? entry.source.videoId : null;

  const search = useCallback(
    async (typed: string) => {
      const asked = typed.trim();
      if (!asked) return;
      const mine = ++run.current;
      setSearching(true);
      setProblem(null);
      try {
        const found = await searchShowVideos(asked);
        // The one that cannot be played is not offered again
        if (mine === run.current) setVideos(found.filter((video) => video.id !== playing));
      } catch {
        if (mine === run.current) {
          setVideos(null);
          setProblem(SEARCH_AWAY);
        }
      } finally {
        if (mine === run.current) setSearching(false);
      }
    },
    [playing]
  );

  // Opened for a singer: the song's own words are filled in and looked up at once
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!entry || openedFor.current === entry.id) {
      if (!entry) openedFor.current = null;
      return;
    }
    openedFor.current = entry.id;
    const first = searchWordsFor(entry.source);
    setWords(first);
    setVideos(null);
    setProblem(null);
    void search(first);
  }, [entry, entryId, search]);

  if (!entry) return null;
  const singer = billedName(entry);
  const found = videos?.length ?? 0;
  // One line that is always there says how the search went: a list that appears is silent
  const said = searching
    ? 'Searching YouTube'
    : problem
      ? ''
      : videos === null
        ? ''
        : found === 0
          ? 'No other videos found. Try the artist with the title.'
          : `${found} ${found === 1 ? 'video' : 'videos'} to pick from`;

  return (
    <Dialog
      open
      onClose={onClose}
      titleId={titleId}
      descriptionId={descriptionId}
      size="2xl"
      initialFocusRef={fieldRef}
      testId="show-pick-video"
    >
      <DialogHeader
        title="Pick another video"
        titleId={titleId}
        description={`For ${singer}, in place of “${entry.source.title}”. ${singer} keeps their place.`}
        descriptionId={descriptionId}
        onClose={onClose}
        closeLabel="Close pick another video"
      />
      <div className="space-y-3">
        <form
          role="search"
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void search(words);
          }}
        >
          <div className="min-w-0 flex-1 basis-56">
            <Field label="Song, artist or a YouTube link" htmlFor={wordsId}>
              <Input
                ref={fieldRef}
                id={wordsId}
                value={words}
                autoComplete="off"
                enterKeyHint="search"
                onChange={(event) => setWords(event.target.value)}
              />
            </Field>
          </div>
          <Button
            type="submit"
            variant="secondary"
            className="min-h-[44px]"
            leftIcon={<Search className="h-4 w-4" aria-hidden="true" />}
            loading={searching}
            loadingLabel="Searching"
            disabled={!words.trim()}
          >
            Search
          </Button>
        </form>
        {problem && (
          <p role="alert" className="text-sm text-theme-danger">
            {problem}
          </p>
        )}
        <p
          role="status"
          className="flex items-center gap-2 text-sm text-theme-text-muted"
          data-testid="show-pick-video-said"
        >
          {searching && <Spinner />}
          {said}
        </p>
        {videos && videos.length > 0 && (
          <VideoResults
            testId="show-pick-video-results"
            videos={videos}
            pickLabel="Pick"
            pickIcon={<Check className="h-4 w-4" aria-hidden="true" />}
            pickName={(video) => `Pick the video ${video.title}`}
            onPick={(video) => onPick(entry, videoSource(video))}
            screen="host"
          />
        )}
      </div>
    </Dialog>
  );
};
