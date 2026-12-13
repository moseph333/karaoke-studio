/**
 * On a guest's page: their setlist, the songs they sang tonight as a picture to keep or
 * share (`setlist/SetlistPicture`).
 *
 * It appears once the night has had a song. The venue's server finds the songs this phone
 * signed up for and sang; somebody who signed up on a paper slip types the name the host
 * called them by, and the songs sung under it are found too (tonight's only: the room
 * heard them, and the line showed them to every phone). The name is remembered on the
 * phone, so songs they sing later join the picture by themselves.
 *
 * The setlist is read once the page has the line and again a moment after the line says
 * another song has been sung. The last one read is kept on the phone and shown when the
 * venue's code opens nothing any more: hosts close sign-up before the last songs, which is
 * when a singer wants their picture.
 *
 * Under the picture, the songs people loved while they were sung say how many people did
 * (`JoinLove`): the picture itself leaves it out, since it is the singer's to share.
 */

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button, Field, Input } from '../ui';
import { SetlistPicture } from '../setlist/SetlistPicture';
import {
  keepSetlist,
  keptSetlist,
  loadSetlistName,
  saveSetlistName,
  songLine,
  type Setlist,
} from '../../utils/setlist';
import { loadJoinName, peopleWords, readSetlist } from '../../utils/showJoin';

export interface JoinSetlistProps {
  code: string;
  device: string;
  /** The code is not in use (sign-up is closed): the venue is not asked, and the setlist
   *  kept on the phone is shown. */
  ended: boolean;
  /** How far the night has got, in a few letters (how many songs have been sung, and who
   *  is on stage): when it changes a song has ended. Null until the line has been read. */
  stage: string | null;
}

/** How long after the stage changes the setlist is read: the venue writes a song down a
 *  moment after the line moves. */
export const SETLIST_READ_DELAY_MS = 1500;
const NAME_MAX = 40;

export const JoinSetlist: React.FC<JoinSetlistProps> = ({ code, device, ended, stage }) => {
  const [setlist, setSetlist] = useState<Setlist>(() => keptSetlist(code));
  // The name a singer who signed up on paper is found by
  const [name, setName] = useState(loadSetlistName);
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState(loadJoinName);
  const [finding, setFinding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const nameId = useId();
  // Whether the venue has been asked yet, and how far the night had got when it last was
  const asked = useRef(false);
  const lastStage = useRef<string | null>(null);

  const read = useCallback(
    async (asName: string): Promise<Setlist | null> => {
      try {
        const found = await readSetlist(code, device, asName);
        setSetlist(found);
        keepSetlist(code, found);
        return found;
      } catch {
        // What is shown stays: the page reads again when the stage next changes
        return null;
      }
    },
    [code, device]
  );

  useEffect(() => {
    if (ended || stage === null) return;
    // At once the first time and for another name; a moment later when the night moved on
    const moved = asked.current && lastStage.current !== stage;
    lastStage.current = stage;
    const timer = setTimeout(
      () => {
        asked.current = true;
        void read(name);
      },
      moved ? SETLIST_READ_DELAY_MS : 0
    );
    return () => clearTimeout(timer);
  }, [ended, stage, name, read]);

  const find = async () => {
    const wanted = typed.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
    if (!wanted || finding) return;
    setFinding(true);
    setProblem(null);
    try {
      const found = await readSetlist(code, device, wanted);
      if (found.byName === 0) {
        setProblem(
          `Nobody has sung as “${wanted}” tonight yet. Type the name the way the host called it.`
        );
        return;
      }
      saveSetlistName(wanted);
      setName(wanted);
      setSetlist(found);
      keepSetlist(code, found);
      setAsking(false);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That did not go through. Try again.');
    } finally {
      setFinding(false);
    }
  };

  const forget = () => {
    saveSetlistName('');
    setName('');
    setProblem(null);
  };

  if (!setlist.night) return null;
  const songs = setlist.songs.length;
  const loved = setlist.songs.filter((song) => (song.loves ?? 0) > 0);

  return (
    <section
      aria-labelledby="join-setlist-heading"
      data-testid="join-setlist"
      className="space-y-3 border-t-2 border-theme-border pt-5"
    >
      <h2 id="join-setlist-heading" className="ks-display text-[28px] font-black">
        Your setlist
      </h2>
      {songs > 0 ? (
        <>
          <p className="text-base text-theme-text-muted" data-testid="join-setlist-note">
            {songs === 1 ? 'The song you sang' : `The ${songs} songs you sang`}
            {ended ? ` at ${setlist.night.title}` : ' tonight'}, as a picture to keep or share.
          </p>
          <SetlistPicture setlist={setlist} />
          {loved.length > 0 && (
            <ul className="space-y-1 text-base text-theme-text" data-testid="join-setlist-loves">
              {loved.map((song, at) => (
                <li key={`${at}:${song.at}`}>
                  {peopleWords(song.loves ?? 0)} loved {songLine(song).title}.
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="text-base text-theme-text-muted" data-testid="join-setlist-note">
          After you sing, your songs of tonight are here as a picture to keep or share.
        </p>
      )}

      {name ? (
        <p className="flex flex-wrap items-center gap-x-3 text-base text-theme-text-muted">
          <span data-testid="join-setlist-name">With the songs sung as “{name}”.</span>
          {!ended && (
            <Button variant="ghost" className="min-h-[44px]" onClick={forget}>
              Not you?
            </Button>
          )}
        </p>
      ) : ended ? null : asking ? (
        <form
          className="space-y-2"
          data-testid="join-setlist-find"
          onSubmit={(e) => {
            e.preventDefault();
            void find();
          }}
        >
          <Field
            label="The name the host called you"
            htmlFor={nameId}
            hint="The songs sung under it tonight join your setlist."
          >
            <Input
              id={nameId}
              value={typed}
              maxLength={NAME_MAX}
              autoComplete="off"
              onChange={(e) => setTyped(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant="secondary"
              className="min-h-[44px]"
              loading={finding}
              loadingLabel="Looking"
              disabled={!typed.trim()}
            >
              Find my songs
            </Button>
            <Button
              variant="ghost"
              className="min-h-[44px]"
              onClick={() => {
                setAsking(false);
                setProblem(null);
              }}
            >
              Never mind
            </Button>
          </div>
        </form>
      ) : (
        <Button variant="ghost" className="min-h-[44px]" onClick={() => setAsking(true)}>
          Signed up on paper?
        </Button>
      )}
      {problem && (
        <p role="alert" className="text-base text-theme-danger">
          {problem}
        </p>
      )}
    </section>
  );
};
