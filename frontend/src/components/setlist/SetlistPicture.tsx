/**
 * A setlist as a picture, with the two things done with it: share it and download it.
 *
 * The picture is drawn on a canvas on this page (`utils/setlistPoster`) and shown as it
 * will be saved. **Share** hands the PNG to the phone's own share sheet, where the browser
 * shares files (most phones; few desktop browsers), and **Download** saves it. Nothing is
 * sent to the venue's server or anywhere else: the picture exists only on this device.
 *
 * A guest's page draws the guest's own; the host screen draws any singer's of a past night.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { Button } from '../ui';
import {
  setlistDay,
  setlistFileName,
  setlistInWords,
  songLine,
  type Setlist,
} from '../../utils/setlist';
import {
  POSTER_HEIGHT,
  POSTER_WIDTH,
  drawPoster,
  posterPng,
  type PosterInput,
} from '../../utils/setlistPoster';

export interface SetlistPictureProps {
  /** A night and at least one song. */
  setlist: Setlist;
  /** Whose the buttons say it is: a guest's own ("my"), or one the host makes ("the"). */
  whose?: 'my' | 'the';
  /** The small line at the picture's foot. */
  credit?: string;
}

const CANNOT_DRAW = 'The picture could not be made in this browser.';
const CANNOT_SHARE = 'Sharing did not work here. Download the picture instead.';

interface Made {
  /** What it was drawn from. */
  from: string;
  file: File | null;
}

export const SetlistPicture: React.FC<SetlistPictureProps> = ({
  setlist,
  whose = 'my',
  credit = 'Karaoke Studio',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [made, setMade] = useState<Made | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const night = setlist.night;
  const input = useMemo<PosterInput>(
    () => ({
      singer: setlist.singer,
      night: night?.title ?? '',
      day: night?.endedAt ? setlistDay(night.endedAt) : '',
      songs: setlist.songs.map(songLine),
      credit,
    }),
    [setlist.singer, setlist.songs, night?.title, night?.endedAt, credit]
  );
  // Drawn again only when what it says changes, not each time the same songs are read
  const from = JSON.stringify(input);
  const fileName = setlistFileName(setlist.singer, night?.endedAt ?? 0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let wanted = true;
    const drawn: PosterInput = JSON.parse(from);
    void (async () => {
      const plan = await drawPoster(canvas, drawn, () => wanted);
      const png = plan ? await posterPng(canvas) : null;
      if (!wanted) return;
      setMade({ from, file: png ? new File([png], fileName, { type: 'image/png' }) : null });
    })().catch(() => {
      if (wanted) setMade({ from, file: null });
    });
    return () => {
      wanted = false;
    };
  }, [from, fileName]);

  const ready = made?.from === from;
  const picture = ready ? made.file : null;
  const failed = ready && !made.file;
  const canShare =
    picture !== null &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [picture] });

  const share = async () => {
    if (!picture) return;
    setProblem(null);
    try {
      await navigator.share({ files: [picture], title: `Setlist: ${setlist.singer}` });
    } catch (err) {
      // Closing the share sheet without choosing is not a failure
      if ((err as { name?: unknown } | null)?.name !== 'AbortError') setProblem(CANNOT_SHARE);
    }
  };

  const download = () => {
    if (!picture) return;
    setProblem(null);
    const url = URL.createObjectURL(picture);
    const link = document.createElement('a');
    link.href = url;
    link.download = picture.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // The browser reads the file after the click returns
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  return (
    <div data-testid="setlist-picture" className="space-y-3">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={setlistInWords(setlist)}
        width={POSTER_WIDTH}
        height={POSTER_HEIGHT}
        className="block h-auto w-full max-w-sm"
      />
      <div className="flex flex-wrap gap-2">
        {canShare && (
          <Button
            variant="secondary"
            className="min-h-[44px]"
            leftIcon={<Share2 className="h-4 w-4" aria-hidden="true" />}
            onClick={() => void share()}
          >
            Share {whose} setlist
          </Button>
        )}
        <Button
          variant="secondary"
          className="min-h-[44px]"
          leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
          loading={!ready}
          loadingLabel="Drawing the picture"
          disabled={!picture}
          onClick={download}
        >
          Download {whose} setlist
        </Button>
      </div>
      {(failed || problem) && (
        <p role="alert" className="text-base text-theme-danger">
          {failed ? CANNOT_DRAW : problem}
        </p>
      )}
    </div>
  );
};
