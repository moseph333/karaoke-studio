/**
 * Server Stats
 *
 * The owner's other page: what this server holds, what it has made and what that took. The
 * library as it is now, the last 30 days of songs made and songs that failed (and why), how
 * long the cloud machines ran, where the disk went, what every room's shows have sung, and
 * whether YouTube still answers this server, and whether the server would tell its owner
 * when something breaks.
 * It opens locked like Server settings, by the same admin passphrase. It changes two things:
 * one button sends the owner a test alert, and Deleted songs (`DeletedSongs`) puts a deleted
 * song back or removes it for good.
 */

import React, { useState } from 'react';
import { apiFetch, readApiError } from '../../api';
import { adminHeaders } from '../../utils/adminSession';
import { useServerStats } from '../../hooks/useServerStats';
import {
  cloudApp,
  cloudLimit,
  cloudWorkName,
  failedSongs,
  fellBack,
  otherJobsWords,
  ownerWatch,
  presetName,
  shortWords,
  songWords,
  youTubeHealth,
  youTubeKindName,
  type CloudApp,
  type CloudLimit,
  type ServerStats,
} from '../../utils/serverStats';
import {
  countWords,
  dateWords,
  dayWords,
  durationWords,
  momentWords,
  plural,
  sizeWords,
} from '../../utils/statsFormat';
import { DayColumns } from '../stats/DayColumns';
import { RankedBars } from '../stats/RankedBars';
import { StatFigures } from '../stats/StatFigures';
import { Button } from '../ui/Button';
import { Dialog, DialogFooter, DialogHeader } from '../ui/Dialog';
import { AdminGate } from './AdminGate';
import { DeletedSongs } from './DeletedSongs';
import { ServerReports } from './ServerReports';
import { NOTE, Section, SUBHEADING } from './statsSection';

export interface ServerStatsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /** Goes to the owner's other page, Server settings. */
  onOpenSettings?: () => void;
}

const Library: React.FC<{ library: ServerStats['library'] }> = ({ library }) => {
  const waiting = [
    library.making > 0 ? `${countWords(library.making)} being made` : '',
    library.failed > 0 ? `${countWords(library.failed)} failed` : '',
  ].filter(Boolean);
  return (
    <Section id="library" title="The library">
      <StatFigures
        figures={[
          { label: 'Songs', value: countWords(library.songs), note: waiting.join(', ') },
          { label: 'Music', value: durationWords(library.music_seconds) },
          {
            label: 'Added in 30 days',
            value: countWords(library.added_30_days),
            note: `${countWords(library.added_7_days)} in the last 7`,
          },
          {
            label: 'With a video',
            value: countWords(library.with_video),
            note: library.favourites > 0 ? `${countWords(library.favourites)} are favourites` : '',
          },
        ]}
      />
      {library.songs > 0 && (
        <>
          <h4 className={SUBHEADING}>How their stems were made</h4>
          <RankedBars
            label="Songs by how their stems were made"
            unordered
            full={library.songs}
            rows={library.by_preset.map((row) => ({
              key: row.preset,
              name: presetName(row.preset),
              amount: row.songs,
              figure: plural(row.songs, 'song'),
            }))}
          />
          <h4 className={SUBHEADING}>Where they came from</h4>
          <RankedBars
            label="Songs by where they came from"
            full={library.songs}
            rows={library.by_source.map((row) => ({
              key: row.source,
              name: row.source,
              amount: row.songs,
              figure: plural(row.songs, 'song'),
            }))}
          />
          <h4 className={SUBHEADING}>
            Who made them
            {library.maker_count > library.makers.length &&
              `: the first ${library.makers.length} of ${countWords(library.maker_count)}`}
          </h4>
          <RankedBars
            label="Songs by who made them"
            rows={library.makers.map((row) => ({
              key: row.name,
              name: row.name,
              amount: row.songs,
              figure: plural(row.songs, 'song'),
            }))}
          />
        </>
      )}
    </Section>
  );
};

const SONG_ROW = 'border-b border-theme-border-subtle py-2 text-sm';

/** Whose song failed, where it stopped and why, the newest first. */
const FailedSongs: React.FC<{ activity: ServerStats['activity'] }> = ({ activity }) => {
  const songs = failedSongs(activity.failed_songs);
  if (songs.length === 0) return null;
  return (
    <>
      <h4 className={SUBHEADING}>The songs that failed</h4>
      <ul
        aria-label="The songs that failed, the newest first"
        data-testid="server-stats-failed-songs"
        className="border-t border-theme-border-subtle"
      >
        {songs.map((song, at) => (
          <li key={`${song.at}-${at}`} className={SONG_ROW}>
            <p className="break-words">
              <span className="font-semibold text-theme-text">{songWords(song)}</span>{' '}
              <span className="text-theme-text-muted">
                {song.by ? `made by ${song.by}, ` : ''}
                {momentWords(song.at)}
              </span>
            </p>
            <p className="break-words text-theme-text">
              {song.step ? `Failed while ${song.step}. ` : ''}
              {song.reason}.
            </p>
            {song.error && (
              <p className="break-words font-mono text-xs text-theme-text-muted">{song.error}</p>
            )}
          </li>
        ))}
      </ul>
    </>
  );
};

/** The ready songs that came out with less than was asked for. */
const FellBack: React.FC<{ activity: ServerStats['activity'] }> = ({ activity }) => {
  const short = fellBack(activity.fell_back);
  if (!short) return null;
  const counts = [
    short.fast_stems > 0 ? `${plural(short.fast_stems, 'song')} got Fast stems` : '',
    short.basic_timing > 0 ? `${plural(short.basic_timing, 'song')} got basic timing` : '',
    short.by_ear > 0 ? `${plural(short.by_ear, 'song')} got lyrics written by ear` : '',
  ].filter(Boolean);
  return (
    <>
      <h4 className={SUBHEADING}>Ready, but with less than was asked for</h4>
      <p className={NOTE} data-testid="server-stats-fell-back-counts">
        {counts.join(', ')}.
      </p>
      <ul
        aria-label="Ready songs that came out with less, the newest first"
        data-testid="server-stats-fell-back"
        className="mt-2 border-t border-theme-border-subtle"
      >
        {short.songs.map((song, at) => (
          <li key={`${song.at}-${at}`} className={SONG_ROW}>
            <p className="break-words">
              <span className="font-semibold text-theme-text">{songWords(song)}</span>{' '}
              <span className="text-theme-text-muted">
                {song.by ? `made by ${song.by}, ` : ''}
                {momentWords(song.at)}
              </span>
            </p>
            <p className="text-theme-text">{shortWords(song)}.</p>
          </li>
        ))}
      </ul>
    </>
  );
};

const Work: React.FC<{ activity: ServerStats['activity'] }> = ({ activity }) => {
  const recent = activity.last_30_days;
  const others = otherJobsWords(recent.other_jobs);
  const troubles = [
    recent.songs_failed > 0 ? `${countWords(recent.songs_failed)} failed` : '',
    recent.songs_cancelled > 0 ? `${countWords(recent.songs_cancelled)} cancelled` : '',
  ].filter(Boolean);
  return (
    <Section id="work" title="The last 30 days">
      <StatFigures
        figures={[
          { label: 'Songs made', value: countWords(recent.songs), note: troubles.join(', ') },
          {
            label: 'A song takes',
            value:
              recent.song_seconds === null ? 'No song yet' : durationWords(recent.song_seconds),
            note: recent.song_seconds === null ? '' : 'From asked for to ready, the middle one',
          },
          { label: 'Music made', value: durationWords(recent.music_seconds) },
          {
            label: 'Videos exported',
            value: countWords(recent.videos),
            note: recent.videos_failed > 0 ? `${countWords(recent.videos_failed)} failed` : '',
          },
        ]}
      />
      <h4 className={SUBHEADING}>Songs made, day by day</h4>
      <DayColumns
        label="Songs made on each of the last 30 days"
        measure="Made"
        troubleMeasure="Failed"
        testId="server-stats-days"
        days={activity.days.map((day) => ({
          day: day.day,
          amount: day.songs,
          trouble: day.failed,
          words:
            `${plural(day.songs, 'song')} made` +
            (day.failed > 0 ? `, ${countWords(day.failed)} failed` : ''),
        }))}
      />
      {activity.failures.length > 0 && (
        <>
          <h4 className={SUBHEADING}>Why songs failed</h4>
          <RankedBars
            label="Why songs failed, the commonest reason first"
            testId="server-stats-failures"
            rows={activity.failures.map((failure) => ({
              key: failure.cause ?? failure.reason,
              name: failure.reason,
              amount: failure.count,
              figure: plural(failure.count, 'time'),
            }))}
          />
        </>
      )}
      <FailedSongs activity={activity} />
      <FellBack activity={activity} />
      {others && <p className={`mt-4 ${NOTE}`}>Also finished: {others}.</p>}
      <p className={`mt-4 ${NOTE}`}>
        {activity.since
          ? `Counted since ${dateWords(activity.since)}: ${plural(activity.all.songs, 'song')} made and ${plural(activity.all.videos, 'video')} exported in all.`
          : 'Nothing has been counted yet: songs and videos are counted as they are made from now on.'}
      </p>
    </Section>
  );
};

/** Whether the workers deployed on Modal are as new as this server. They are deployed by
 *  hand, so a server that was updated can be calling an older deployment, and what goes
 *  wrong then looks like something else. */
const CloudAppVersion: React.FC<{ app: CloudApp }> = ({ app }) => {
  const deployed =
    app.deployed > 0 ? `is version ${app.deployed}` : 'was deployed before it had a version';
  if (app.state === 'older') {
    return (
      <p role="alert" className="mb-4 text-sm text-theme-danger" data-testid="cloud-app-older">
        The cloud app is older than this server: it {deployed}, and this server expects version{' '}
        {app.expected}. Deploy it again from the repository with “modal deploy gpu/modal_app.py”.
        Until then cloud jobs run the older workers, and some may fail or run on this server
        instead.
      </p>
    );
  }
  if (app.state === 'newer') {
    return (
      <p role="status" className="mb-4 text-sm text-theme-warning" data-testid="cloud-app-newer">
        The cloud app is version {app.deployed}, newer than the version {app.expected} this server
        expects. That is so after going back to an earlier version of the server; otherwise update
        the server.
      </p>
    );
  }
  return (
    <p className={`mb-4 ${NOTE}`} data-testid="cloud-app-current">
      The cloud app is version {app.deployed}, the one this server expects
      {app.seenAt ? ` (it last answered ${momentWords(app.seenAt)})` : ''}.
    </p>
  );
};

/** The owner's ceiling on cloud time in a day (Server settings), and where the day stands. */
const CloudDayLimit: React.FC<{ limit: CloudLimit }> = ({ limit }) => {
  const used = durationWords(limit.usedSeconds);
  const most = durationWords(limit.minutes * 60);
  if (!limit.reached) {
    return (
      <p className={`mb-4 ${NOTE}`} data-testid="cloud-limit">
        In the last 24 hours the cloud ran {used} of the {most} it may in a day (the limit in Server
        settings).
      </p>
    );
  }
  return (
    <p role="status" className="mb-4 text-sm text-theme-warning" data-testid="cloud-limit">
      The cloud has run its limit for a day: {used} of {most} in the last 24 hours. No new job is
      sent to it{limit.clearsAt ? ` until about ${momentWords(limit.clearsAt)}` : ''}: stems are
      made with Fast here, videos render here, and song loops and vocal splits are refused. The
      limit is in Server settings.
    </p>
  );
};

const Cloud: React.FC<{
  activity: ServerStats['activity'];
  app: CloudApp | null;
  limit: CloudLimit | null;
}> = ({ activity, app, limit }) => {
  const recent = activity.cloud_last_30_days;
  const all = activity.cloud_all.reduce((sum, run) => sum + run.seconds, 0);
  // A server whose log of cloud runs is gone still says that its cloud app is behind
  if (activity.cloud_all.length === 0 && (!app || app.state === 'current')) return null;
  return (
    <Section id="cloud" title="The cloud, in 30 days">
      {app && <CloudAppVersion app={app} />}
      {limit && <CloudDayLimit limit={limit} />}
      {recent.length === 0 ? (
        <p className={NOTE}>Nothing ran in the cloud in the last 30 days.</p>
      ) : (
        <RankedBars
          label="How long the cloud machines ran, by what they did"
          rows={recent.map((run) => ({
            key: run.what,
            name: cloudWorkName(run.what),
            amount: run.seconds,
            figure: durationWords(run.seconds),
            note: `in ${plural(run.runs, 'run')}`,
          }))}
        />
      )}
      <p className={`mt-4 ${NOTE}`}>
        Time a cloud machine spent on a job, which is what a cloud bill counts; waiting for one to
        start is left out. {durationWords(all)} in all since counting began.
      </p>
    </Section>
  );
};

const Disk: React.FC<{ disk: ServerStats['disk'] }> = ({ disk }) => {
  const low = disk.disk_free !== null && disk.min_free > 0 && disk.disk_free < disk.min_free;
  return (
    <Section id="disk" title="The disk">
      <StatFigures
        figures={[
          { label: 'Used by the studio', value: sizeWords(disk.used_by_studio) },
          {
            label: 'Free on the disk',
            value: disk.disk_free === null ? 'Not known' : sizeWords(disk.disk_free),
            note: disk.disk_total === null ? '' : `of ${sizeWords(disk.disk_total)}`,
          },
        ]}
      />
      {low && (
        <p role="alert" className="mt-3 text-sm text-theme-danger">
          The disk is nearly full: the server takes no new songs below {sizeWords(disk.min_free)}{' '}
          free.
        </p>
      )}
      {disk.folders.length > 0 && (
        <>
          <h4 className={SUBHEADING}>What fills it</h4>
          <RankedBars
            label="The studio's files by what they are, the largest first"
            testId="server-stats-folders"
            rows={disk.folders.map((folder) => ({
              key: folder.id,
              name: folder.name,
              amount: folder.bytes,
              figure: sizeWords(folder.bytes),
              note: `in ${plural(folder.files, 'file')}`,
            }))}
          />
        </>
      )}
    </Section>
  );
};

const Shows: React.FC<{ shows: ServerStats['shows'] }> = ({ shows }) => (
  <Section id="shows" title="Shows, in 30 nights">
    {shows.songs === 0 ? (
      <p className={NOTE}>
        {shows.since
          ? 'Nobody has sung at a show in the last 30 nights.'
          : 'No show has sung a song yet. A song counts once its singer has finished it.'}
      </p>
    ) : (
      <>
        <StatFigures
          figures={[
            { label: 'Songs sung', value: countWords(shows.songs) },
            { label: 'Singers', value: countWords(shows.singers) },
            { label: 'Nights', value: countWords(shows.nights) },
            { label: 'From phones', value: countWords(shows.from_phones) },
          ]}
        />
        <h4 className={SUBHEADING}>Sung most</h4>
        <RankedBars
          label="The songs sung most at shows"
          rows={shows.top_songs.slice(0, 5).map((song, at) => ({
            key: `${at}:${song.title}`,
            name: song.title,
            detail: song.source === 'youtube' ? undefined : song.artist || undefined,
            amount: song.count,
            figure: plural(song.count, 'time'),
          }))}
        />
        {shows.rooms.length > 1 && (
          <p className={`mt-4 ${NOTE}`}>
            Every room together. Songs ever sung in each:{' '}
            {shows.rooms.map((room) => `${room.room} ${countWords(room.songs)}`).join(', ')}.
          </p>
        )}
      </>
    )}
  </Section>
);

/** Whether YouTube still answers this server. Everything the studio takes from YouTube
 *  goes through yt-dlp, which stops working as it ages: a song that fails tells whoever
 *  asked for it, and only this tells the owner that all of them do. */
const YouTube: React.FC<{ youtube: unknown }> = ({ youtube }) => {
  const health = youTubeHealth(youtube);
  if (!health) return null;
  const failing = health.kinds.filter((kind) => kind.failing);
  const asked = health.kinds.some((kind) => kind.worked + kind.failed > 0);
  const age = health.age_days;
  return (
    <Section id="youtube" title="YouTube">
      {failing.map((kind) => (
        <div key={kind.kind} role="alert" className="mb-4">
          <p className="text-sm text-theme-danger">
            {youTubeKindName(kind.kind)}: the last {countWords(kind.failing?.count ?? 0)} failed
            {kind.failing?.since ? `, since ${momentWords(kind.failing.since)}` : ''}. An update of
            the server installs the newest yt-dlp, which is the usual cure.
          </p>
          {kind.failing?.error && (
            <p className="mt-1 break-words font-mono text-xs text-theme-text-muted">
              {kind.failing.error}
            </p>
          )}
        </div>
      ))}
      {asked ? (
        <StatFigures
          testId="server-stats-youtube-kinds"
          figures={health.kinds.map((kind) => ({
            label: youTubeKindName(kind.kind) ?? kind.kind,
            value: countWords(kind.worked),
            note: kind.failed > 0 ? `${countWords(kind.failed)} failed` : '',
          }))}
        />
      ) : (
        <p className={NOTE}>Nothing has been asked of YouTube since the server started.</p>
      )}
      {health.version && (
        <p className={`mt-4 ${NOTE}`}>
          {asked ? 'Counted since the server started. ' : ''}
          It asks with yt-dlp {health.version}
          {health.released && age !== null
            ? `, released ${dayWords(health.released)} (${plural(age, 'day')} ago)`
            : ''}
          .
        </p>
      )}
      {health.old && (
        <p role="status" className="mt-2 text-sm text-theme-warning">
          That is old. YouTube changes every few weeks, and a yt-dlp this old often stops
          downloading: an update of the server installs the newest.
        </p>
      )}
    </Section>
  );
};

type TestOutcome = { ok: boolean; words: string } | null;

/** Whether the server would tell its owner when something breaks, which nothing else on the
 *  page says: without an alert address a failed song is known only to whoever made it. */
const Alerts: React.FC<{ watch: unknown }> = ({ watch }) => {
  const told = ownerWatch(watch);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<TestOutcome>(null);
  if (!told) return null;

  const sendTest = async () => {
    setSending(true);
    setOutcome(null);
    try {
      const res = await apiFetch('/api/admin/alerts/test', {
        method: 'POST',
        headers: adminHeaders(),
      });
      if (!res.ok) {
        setOutcome({ ok: false, words: await readApiError(res, 'The test could not be sent.') });
        return;
      }
      const { sent } = (await res.json()) as { sent?: unknown };
      setOutcome(
        sent === true
          ? { ok: true, words: 'Sent. It should be on your phone now.' }
          : {
              ok: false,
              words:
                'The alert address did not take the message. The server’s log says how it answered.',
            }
      );
    } catch (err) {
      setOutcome({
        ok: false,
        words: err instanceof Error ? err.message : 'The test could not be sent.',
      });
    } finally {
      setSending(false);
    }
  };

  const { at, ok, failed } = told.dailyCheck;
  const { updater } = told;
  return (
    <Section id="alerts" title="Alerts">
      {told.alerts.on ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="min-w-0 flex-1 basis-60 text-sm text-theme-text">
            Alerts are on{told.alerts.to ? `, and go to ${told.alerts.to}` : ''}. You are told when
            a song fails, when the disk is getting low and when YouTube stops answering.
          </p>
          <Button
            variant="secondary"
            loading={sending}
            loadingLabel="Sending"
            onClick={() => void sendTest()}
          >
            Send a test
          </Button>
        </div>
      ) : (
        <p
          role="status"
          className="text-sm text-theme-warning"
          data-testid="server-stats-alerts-off"
        >
          Alerts are off, so nothing tells you when a song fails, when the disk is getting low or
          when YouTube stops answering. To turn them on, set ALERT_WEBHOOK_URL in the server’s .env
          file to the address of an ntfy topic (https://ntfy.sh/a-name-you-choose) or of a Telegram
          bot, and restart the server.
        </p>
      )}
      {outcome && (
        <p
          role={outcome.ok ? 'status' : 'alert'}
          className={`mt-2 text-sm ${outcome.ok ? 'text-theme-text' : 'text-theme-danger'}`}
        >
          {outcome.words}
        </p>
      )}
      <p className={`mt-4 ${NOTE}`} data-testid="server-stats-daily-check">
        {at === null
          ? 'The daily check of YouTube and the lyric lookup has not run on this server yet. The updater runs it once a day.'
          : `The daily check of YouTube and the lyric lookup last ran ${momentWords(at)} and ${
              ok ? 'passed' : 'failed'
            }.`}
      </p>
      {at !== null && !ok && failed && (
        <p className="mt-1 break-words font-mono text-xs text-theme-text-muted">{failed}</p>
      )}
      {at !== null && told.dailyCheck.quiet && (
        <p role="status" className="mt-1 text-sm text-theme-warning">
          That is more than two days ago. It should run every day.
        </p>
      )}
      {updater && (
        <p className={`mt-4 ${NOTE}`} data-testid="server-stats-updater">
          {updater.at === null
            ? 'No updater has reported in on this server.'
            : `The updater last ran ${momentWords(updater.at)}${
                updater.failed ? ' and did not end well' : ''
              }.`}
        </p>
      )}
      {updater && updater.at !== null && updater.note && (
        <p className="mt-1 break-words font-mono text-xs text-theme-text-muted">{updater.note}</p>
      )}
      {updater?.quiet && (
        <p role="status" className="mt-1 text-sm text-theme-warning">
          That is hours ago, and it should run every half hour: its timer may have stopped. Until it
          runs, no update arrives and yt-dlp is not refreshed.
        </p>
      )}
    </Section>
  );
};

export const ServerStatsDialog: React.FC<ServerStatsDialogProps> = ({
  isOpen,
  onClose,
  onOpenSettings,
}) => {
  const { phase, stats, error, busy, unlock, refresh, reload } = useServerStats(isOpen);

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      titleId="server-stats-title"
      descriptionId="server-stats-desc"
      size="3xl"
      dataModal="server-stats"
      showDragHandle
      testId="server-stats-dialog"
    >
      <DialogHeader
        title="Server stats"
        titleId="server-stats-title"
        description="What this server holds, what it has made and what that took."
        descriptionId="server-stats-desc"
        onClose={onClose}
        closeLabel="Close server stats"
      />

      <AdminGate
        open={isOpen}
        phase={phase}
        error={error}
        busy={busy}
        onUnlock={unlock}
        onRetry={() => void reload()}
        fieldId="server-stats-passphrase"
        ownerCan="read its stats"
        without="its stats cannot be read"
      />

      {phase === 'ready' && stats && (
        <>
          <div className="space-y-8">
            <Alerts watch={stats.watch} />
            <Library library={stats.library} />
            <Work activity={stats.activity} />
            <Cloud
              activity={stats.activity}
              app={cloudApp(stats.cloud_app)}
              limit={cloudLimit(stats.cloud_limit)}
            />
            <Disk disk={stats.disk} />
            <DeletedSongs />
            <Shows shows={stats.shows} />
            <YouTube youtube={stats.youtube} />
            <ServerReports reports={stats.reports} onChanged={() => void refresh()} />
          </div>
          <p className={`mt-6 ${NOTE}`}>
            Karaoke Studio {stats.server.version}, running since{' '}
            {dateWords(stats.server.started_at)}.
          </p>
          {error && (
            <p role="alert" className="mt-4 text-sm text-theme-danger">
              {error}
            </p>
          )}
        </>
      )}

      <DialogFooter>
        {onOpenSettings && (
          <Button variant="ghost" fullWidth="mobile" onClick={onOpenSettings}>
            Server settings
          </Button>
        )}
        {phase === 'ready' && (
          <Button
            variant="ghost"
            fullWidth="mobile"
            loading={busy}
            loadingLabel="Counting"
            onClick={() => void refresh()}
          >
            Count again
          </Button>
        )}
        <Button variant="secondary" fullWidth="mobile" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </Dialog>
  );
};

export default ServerStatsDialog;
