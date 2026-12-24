# Roadmap

Where Karaoke Studio is going: what is being worked on now, what comes next, what waits, and
what is deliberately left out. Written on 2026-12-19 from a review of the whole codebase at
v2.33.0. What has shipped is in [WHATS_NEW.md](WHATS_NEW.md) and [CHANGELOG.md](../CHANGELOG.md).

## Who it is for

- Friends making a karaoke track on the owner's server.
- Guests at a karaoke night, on their phones.
- Another host running a night without the owner.

Not, so far, people installing it for themselves. The install path, the documents for it and
hardening for the open internet stay low on this list for that reason.

## Where things stand

The app does a great deal and its usual paths work. What it lacks is proof and a safety net:

- No full karaoke night has been run on the real server, and nothing has been tried on a real
  phone. Every claim about phones, sound and a covered host window comes from headless browsers.
- The owner hears about a failure only when somebody tells them. Alerts cover YouTube, the
  cloud GPU and a failed update, and only where `ALERT_WEBHOOK_URL` is set.
- A song's unsaved work can be lost in more ways than it should (see Phase 3).

So the order is: find out where things stand, make failures reach the owner, stop work being
lost, harden a night, and then build new things.

## How to read this

Sizes are estimates: **S** under an hour, **M** half a day, **L** a few days, **XL** more.
Every phase carries one **structural item**: work nobody sees that makes the next phase cheaper
or safer. No date is set for a first full night; when one is, Phase 4 moves to the front.

The review read code and ran nothing. An item that says "measured first" must be measured
before it is built, and one that says "the owner's call" waits for a decision.

---

## Now

### Step 0. Find out where things stand

No code changes. Every later phase leans on these.

- [ ] Read the production server's settings (names, not values): is `ALERT_WEBHOOK_URL` set
      (without it no alert is sent), `ADMIN_PASSWORD` (without it the server has no owner),
      `SHOW_PASSWORD` (without it any studio sign-in can steer a running night from the
      remote); does the update unit pass `--force`; when was the Modal app last deployed; is
      the data folder backed up anywhere off its disk. S
- [ ] Measure the production server: free memory idle and during a Fast song, disk per song,
      the size of Docker's build cache, one song's step timings. M
- [ ] Add the real-device checklist as `docs/REAL_DEVICES.md`, with lines for practice
      (microphone, Bluetooth delay, speakers), and walk it on an iPhone and an Android phone. M
- [ ] Rehearse one night end to end: the TV on a second screen, two phones on mobile data, a
      covered host window, a server restart mid-song. M

### Phase 1. Failures reach the owner, and friends cannot break things

- [x] Alerts for a friend's failed song (throttled per cause), a low disk and a library that
      could not be read. The Server stats page says whether alerts are on, with **Send a test**. M
- [x] A full disk says "This server is out of room. Tell the person who runs it." and alerts
      the owner, instead of telling a guest to delete songs. S
- [x] The activity log says whose song failed, at which step and by which cause, and which
      "ready" songs fell back to Fast stems, rough timing or by-ear lyrics. M
- [x] Silence is noticed: the updater and the daily check report in, and a missing report
      alerts. Today a stopped timer or a failed `git fetch` says nothing. M
- [x] A log that survives updates: a rotating file in the data folder. S
- [x] A health check that looks at the library, and an unreadable `projects.json` that refuses
      to be overwritten by an empty one, as the show files already do. S
- [x] The updater checks free space and prunes Docker's build cache before a build, says so
      when CI holds a commit, alerts once for a failing build, and `--force` no longer ignores
      a show. M
- [x] **Update now** is offered to the owner only. S
- [x] A friend edits and deletes only their own songs. M
- [x] A deleted song goes to a bin for a week. M, the owner's call
- [x] Sign-in: show the passphrase, say why the button is dimmed, and say "The server did not
      answer" while it restarts. "Opening night" no longer goes to somebody who made nothing. S
- [x] Rate limits honour `X-Forwarded-For` only from the proxy, or port 8000 is bound to it. S

**Structural item:** pin the Python packages (one lock or constraints file used by CI, the
image and `run.sh`), add automated dependency updates, and move the wall-clock tests out of
the job that gates a deploy. M Done: `backend/constraints.txt` (written by
`backend/tools/pin_packages.py`), `.github/dependabot.yml`, `.github/workflows/pins.yml`
and `.github/workflows/perf.yml`.

### Phase 2. A song that cannot start says why, and YouTube trouble is survivable

- [x] A song has its name from the first second, through a retry and on the failed screen. M
- [x] The failed screen lights the button that can work: **Find another upload**, **Try
      again** only where it can succeed, and a retry for an uploaded file that failed. M
- [x] Plain reasons for the common failures that have none, and two matcher bugs that reject
      real songs (an accent the catalog drops, an artist named like a version word). S
- [x] The heartbeat keeps moving while the cloud GPU works, so a healthy song stops saying "No
      update from the server". Waiting behind other songs says so, with a time. M
- [x] A lyric site that did not answer is told apart from a song with no lyrics, tried once
      more, and named in the check-up. M
- [x] One refused cloud job no longer sends half an hour of songs to Fast stems: one retry, a
      shorter skip, and **Make the stems again** on the song. M
- [x] A download that hangs has a deadline, a queued song can be cancelled, and songs picked
      from an album are made two at a time and start again after a restart. M
- [x] The server paces its requests to YouTube and stops a house-music fetch when YouTube
      starts refusing. M
- [x] While YouTube is failing, yt-dlp's nightly build is tried and kept only if the daily
      check then passes. M
- [ ] A way past a YouTube sign-in wall (a cookies file or a proxy setting, off by default),
      and a song held as "waiting for YouTube" until it answers. L, the owner's call. Not
      built with the rest of the phase: the owner was asked on 2026-12-22 and has not
      answered, and nothing else here depends on it.

**Structural item:** the Modal app carries a version the server checks, the Server stats page
says when it is older than the server, and cloud time has a daily ceiling. M Done:
`backend/assets/cloud_app.json` (kept by `backend/tools/cloud_app.py`, read by
`backend/services/cloud_app.py`) and `CLOUD_DAILY_MINUTES` (`backend/services/cloud_ceiling.py`,
off unless set). The cloud app must be deployed once more by hand for its version to show.

---

## Next

### Phase 3. Work is never lost, and the first song comes out right

- [x] Saving lyrics or chords from a stale tab or a second device no longer overwrites newer
      work without a word: a save carries the revision it was made from. M
- [x] An older mix request that finishes late no longer stores a key the person moved away
      from. S
- [x] After a quick re-import the studio agrees with the server about what is saved. S
- [x] Replacing lyrics asks before it drops the singers' parts. M
- [x] A whole-song offset keeps the review marks and does not make every line hand-timed. S
- [x] Merging overlapping lines gives a song the server accepts; a cancel that failed says so;
      pasted `[mm:ss:xx]` time tags are read as timing. S each
- [x] The last-resort lyric search checks what it found against the title, artist and length,
      and an instrumental is not given another song's lyrics. M
- [x] Unsaved edits survive a phone dropping the tab, and Export offers **Save and render**
      when edits are unsaved. M
- [x] **Use the words as heard** in Re-import and the check-up, for a listing that is the
      wrong song or version. M
- [x] Timing tools: tap sync from the chosen line, an offset with an end line, and a quick way
      to add a chorus the lyrics left out. M to L
- [ ] A kept set of songs with known lyrics and timing, and a runner that scores lyric choice
      and timing without downloading anything. L, the owner's call

**Structural item:** lift the unsaved lyrics out of the timeline, split `App.tsx` by region,
and give the stage, the timeline, the mix panel and the player an error boundary each, so one
render error cannot take the unsaved edits with it. L Done: unsaved lyrics live in the
editor shell (`useLyricEditorState` in `LyricTimelineEditor`), the stage, the timeline, the
mix panel and the player each sit behind an error boundary, and the studio workspace is
already its own region beside `App.tsx`.

### Phase 4. A night that holds

Moves to the front when a date is set for a first full night.

- [x] A covered or minimised host window keeps answering: the heartbeat, cheers, count-in,
      wheel and applause meter no longer depend on page timers. Sized by Step 0's rehearsal. M
      Done with a clock that ticks from a worker and from the page becoming visible; Step 0's
      real-device rehearsal was not run.
- [x] A server restart in the middle of a night does not hand the room to a second screen. M
- [x] A save the server refuses is said in words, and a request that never answers has a time
      limit instead of holding back every later save. M
- [x] A video that never gets going has a time limit and words, falls back to the server's
      copy, and can be replaced from the phone remote. M
- [x] House music stays down until the applause meter has finished listening. S
- [ ] **End the night** apart from **Start a new night**, so guests keep their setlists, and a
      closed sign-up code still shows a guest their place. M, the owner's call
- [x] A late Undo does not count a song twice, and Stats and Past nights agree. M
- [x] While a show is on, song-making waits or runs one job at a time, and heavy local work
      checks free memory first. Measured first. M
      Measured here: one Fast separation peaked at 1055 MB, two together at 2027 MB.
- [x] Guest limits per address sized for a whole room behind one address, measured with a
      scripted night of forty phones. M
      Measured here: thirty sign-ups a minute turned ten of forty phones away; eighty
      let all forty through.
- [x] **Before the doors open**: one button that checks the stage window and its sound, a
      YouTube search and one video copy, disk room, how long the sign-in lasts, the guests'
      address and the microphone. M
- [x] A one-page guide for a host running a night alone, linked from the host screen's Help. M

**Structural item:** one declaration of who may call each show route, with a test that every
route is in exactly one table; a compile-time check that every remote command is handled
everywhere; and the host screen split by region with an error boundary each, so a broken
section cannot stop the room's song. L Done: `backend/show_routes.py`, `never` checks on
the remote command switches, and error boundaries around the host screen's regions.

### Phase 5. The studio on a phone, and getting the video out

- [ ] A **Share** button for the finished video, Render above the text, and no made-up time
      in a render's first minute. M
- [ ] A smaller video that fits in a chat, the backing track in the chosen key as M4A, and all
      stems as one zip. M
- [ ] Android Back closes a dialog, the player follows the phone's own pause, and iPhone sound
      plays with the ring switch on silent. After the checklist. M
- [ ] The player says when audio is buffering, and the timeline's tools have words on a
      phone. S
- [ ] A guest's phone loads its own page first, not the studio's. M
- [ ] Practice on a phone: a microphone that hears nothing says so, Bluetooth delay is allowed
      for, and a short listen warns when the microphone hears the speakers. M
- [ ] A setting that delays the lyrics for a TV, soundbar or Bluetooth speaker. M

**Structural item:** browser errors reach the owner (an error handler, a report route, source
maps), and the frontend toolchain catches up (Node, the linter, React). L
What each update needs was measured in December 2026 and is written beside its hold in
`.github/dependabot.yml`: React 19 (46 type errors, nine tests, `inert`), Tailwind 4 (a new
configuration), ESLint 9 or later (a new configuration file, 175 findings of the new hooks
rules), Vite, Vitest and jsdom together (126 tests), and TypeScript 6, which waits for
openapi-typescript. Each is a pull request of its own that takes its holds out.

---

## Later

### Phase 6. Room on the disk, and data that lasts

- [ ] Each song takes less disk: no first master that copies the backing track, compressed
      stems, mixes pruned by age as well as count, a compressed stream by default. Measured
      first. M
- [ ] A tool that finds files belonging to no song, and a Server stats page that says which
      songs take the space. M
- [ ] A backup that leaves the machine, a restore drill, and an alert when it did not run. M
- [ ] One song restored from a snapshot without stopping the server. M
- [ ] The sign-up page says what is kept about a guest, and a singer can be removed from the
      history. M, the owner's call

**Structural item:** progress ticks stop rewriting the whole library file, stored songs carry
a format version with a migration step, and a second server process on one data folder is
refused. One JSON file per song is the step after that. A database is not planned (see Not
doing). M, then L

### Features

In rough order. The first three were each arrived at by several reviewers independently.

- [ ] **A singer's own key and guide vocal at a show.** Set by the host, or by the guest at
      sign-up, mixed while they wait and remembered for **Add again**. The studio's saved mix
      is not changed. L
- [ ] **A night that does not need YouTube.** A video's copy kept for the room for good, a
      search that falls back to kept videos and library songs, and the next singers' songs
      loaded ahead on the host computer. L
- [ ] **One loudness for the whole night**: library songs, video copies and house music at one
      level, and the show's volume apart from the studio's. M to L
- [ ] **Take a break**: a card on the TV counting down, the phones told, the music up. M
- [ ] **Start several songs** without leaving the search. M
- [ ] **Named lists in the library**, usable as a night's songbook. L
- [ ] **What went wrong tonight**: a night's troubles noted as they happen, per night, with
      one line to the owner. M
- [ ] For the room: a dedication line from the singer on their card, a scoreboard between
      singers, Most loved in the credits. M each
- [ ] For musicians: drums, bass and the rest as stems, a ChordPro download, a `.lrc` download
      that keeps the word timing, a sheet that follows the song. S to L
- [ ] For practice: scores over time and the part to work on, a range found by singing, and a
      key suggestion that knows about singing an octave down. M each
- [ ] An invite for the night to send ahead, a silent second stage window facing the singer,
      and the rest of the night on the remote, laid out for a tablet. M to L

### The song itself

Each is measured on real songs before it ships.

- [ ] KTV look: a line that follows closely gets time to be read before it starts. M
- [ ] The better key change (Rubber Band) for what is heard live, not only for the video. L
- [ ] Backing vocals kept by default, without a split by hand for each song. L
- [ ] A practice score checked against a real voice. L
- [ ] Japanese, Chinese and Korean lines keep their timing when corrected, and romaji can be
      typed and fixed. Right-to-left lyrics read the right way on the stage. M to L
- [ ] Songs made before the chord rework are offered the new chords in their check-up. M

---

## Bigger bets

Each waits for the owner's word, and none is promised.

- **A stage address another device can open** (a smart TV, a streaming stick, a tablet).
  Today the TV must be the host computer's second screen. A first step that is useful alone:
  play library songs and house music in the stage window, so a night has one source of sound. XL
- **"You are next" with the page closed.** A first step: the TV's calling card chimes and can
  say the name. L to XL
- **A link to one finished song** for somebody with no sign-in, and **an invite link** that
  carries a friend in without typing the passphrase. L each
- **A timing editor with the vocal waveform**: drag a word's edges, loop the line being
  edited. XL
- **A singing score the room can see**, **a song kept on the phone** for use away from the
  server, and **a requested song made during the night**. XL each

## Kept in step all along

- **Accessibility.** About a hundred findings of the December audit are open, mostly medium
  and low, listed in the pull requests that fixed the rest. Each phase takes the open ones of
  the screens it touches. The automated check is widened once to the failed screen, the
  timeline's dialogs and Help's tabs. Nothing has been checked with a screen reader.
- **Documents.** The release highlights and the README's "New in" line have fallen behind;
  SELF_HOSTING should say that the studio needs HTTPS and one process; in-app Help is behind
  the README.
- **`CLAUDE.md`** has grown past 130 KB. The show's rules move beside the show's code, and the
  ones a test can check become tests. M
- **Cleanups.** The link and upload pipelines are two hand-kept copies, some production code
  is called only by tests, and about 110 old test files pin class names and line counts. One
  cleanup a phase, in the area being worked on.
- **A fresh checkout passes its own gates** with one script. M

## Not doing

- **Documents and hardening for strangers installing it.** Not the audience, for now.
- **A database.** One process and a library of tens to low hundreds of songs do not need one.
  One JSON file per song comes first; SQLite only if a second process is ever wanted.
- **A router or a state library** in the frontend. Five pages picked by a query parameter do
  not need them; the oversized root components are split instead.
- **Translating the interface.** It is English by design. Lyrics in other languages and
  scripts are a different matter, and are on the list above.

## Not reviewed

The review did not open: whole albums, song loops, the owner's two pages, the ranking of the
song search and the songs to start with, the roulette and do-not-play rules, the guide, Help
and achievements, and the installable-app pieces beyond the service worker. The production
server's own configuration was not read.

## Keeping this file

A pull request that finishes an item ticks its box; one that defers or drops an item moves it
and says why in a line. New work that is not here is added here first. When a phase is done
its heading moves under a short "Done" section at the foot, with the release it shipped in.
