# Karaoke Studio

Local-first web app that turns any song into karaoke: it splits the vocals from the backing track, times the lyrics down to the word, lets you fix anything on a live timeline, and exports 1080p karaoke videos.

![Karaoke Studio](docs/karaoke-preview.png)

Type a song's title, paste a link (YouTube, SoundCloud, Bandcamp, Vimeo, the Internet Archive, Spotify, Apple Music, TIDAL or Deezer) or upload an audio file. A few minutes later the song is in your library, ready to sing.

- **Stems.** The vocals and the backing track are separated by Demucs or RoFormer at three qualities, on your computer or on a cloud GPU.
- **Word-timed lyrics.** Lyrics come from LRCLIB and NetEase, or you paste them, and each word is timed to the singing. Any line can be fixed on the timeline.
- **Your key, your mix.** Shift the key without changing the tempo, sing along with the original singer, or keep the backing vocals or your duet partner in.
- **Practice.** Repeat a hard part, switch the original singer on and off, see your pitch against the melody and get a score for each pass.
- **Videos and files.** 1080p60 videos in five looks, 16:9 or 9:16 Shorts, plus `.lrc` and `.ass` subtitles, stems, and a chord and lyric sheet to read on a phone, print or save as a PDF.
- **Karaoke nights.** A host screen with a queue of singers, the stage on the TV, YouTube karaoke videos beside your own songs, sign-ups by phone, and a remote for the host's own phone, so the show can be run from the bar. House music plays in the room before the first singer, between singers and after the last, from a list the venue keeps or fills from a Spotify playlist's link, and the host can call a singer up to a walk-up song of their own. Guests cheer the singer from their phones and an applause meter scores the room after each song; a guest's phone says roughly how long their wait is and lets them change their song or let the next singer go first. A duet or a group signs up as one song, a guest whose name somebody is already singing under tonight is asked whether that is them before they are signed up, and the host can rename a waiting singer, a singer who is not there when called keeps their place on hold, and the host sets how many songs one phone may have waiting and calls last call. The TV counts each singer in, carries the host's shout-outs and rolls the credits when the night is over; karaoke roulette lets the wheel pick for a singer who cannot decide, one of 22 themes dresses the night, and a first-timers night welcomes anybody singing in the room for the first time. Friends who share a server each run a show of their own, apart from the house's: a browser new to the server is asked once whose show it is.
- **A night to remember.** Every song is written down as it ends: past nights, the songs a regular sang before and the room's stats for the host, and for each singer a setlist of their night as a picture to share or download.
- **On your phone.** Install it as an app and share songs to it from YouTube or Spotify.

| | |
| :---: | :---: |
| ![Song search](docs/screenshots/song-search.png) <br> Song search | ![Lines that need review](docs/screenshots/needs-review.png) <br> Fixing the timing |
| ![Export dialog](docs/screenshots/export.png) <br> Export | ![Phone stage](docs/screenshots/phone-stage.png) <br> Phone: stage |

More screenshots and every feature in detail: [docs/FEATURES.md](docs/FEATURES.md).

## Quick start

You need Python 3.11+, Node.js 18+ and FFmpeg with `libass`. Then, from the repository:

```bash
./run.sh
```

It creates the Python environment, installs everything, builds the frontend and opens the studio at `http://localhost:8000`. That gives you the Fast stem quality. For Balanced and Best, install the extra models too:

```bash
INSTALL_ML_EXTRAS=1 ./run.sh
```

Or with Docker, which includes the extras:

```bash
docker compose up -d
```

No song of your own yet? Press **Try the demo song** under "How it works" on the home screen. It makes a one-minute song in about a second, and every tool works on it.

Running it for other people, on a cloud GPU or behind a passphrase: see [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md).

## Your first song

The studio shows these steps on a card the first time you open a finished song, and **Help** (<kbd>?</kbd>) has them too. **Show me around**, on that card or under "How it works", rings one part of the screen at a time and says what it does. **Achievements**, behind the button with your nickname, lists ten things to try for a start and twelve more that regulars earn.

1. **Add a song.** Type its title, its artist or both and pick it from the songs listed under the box (small typos are fine, and the artwork plays a 30-second preview). Not sure which? **What should I sing?** under the box lists songs everybody knows, what is popular now and songs other people already made here. Or paste a song link (YouTube, SoundCloud, Bandcamp, Vimeo, the Internet Archive, Spotify, Apple Music, TIDAL or Deezer), or switch to **Local Audio File** and upload one. **Advanced options** holds the stem quality (Fast, Balanced, Best) and a box for your own lyrics.
2. **Wait a few minutes.** The screen shows the stage it is on and about how long the whole song still takes, going by the songs your server made before. You can leave: the song keeps processing and waits in your library, and the studio says so when it is ready, wherever you are in it by then. Best quality on a CPU, and a server's first Balanced or Best song (it downloads its model once), take longer.
3. **Play and sing.** Press <kbd>Space</kbd>. The words light up as they are sung. To learn a hard part, press **Practice** next to the song's title and let that part go round.
4. **Check the lyrics.** Everything is automatic, so now and then a lyric is wrong or a line is out of time. The **check-up** button next to the song's title counts what looks off and takes you to each fix; **Needs review** above the timeline shows the lines the aligner was unsure about.
5. **Set your key.** In **Audio mix**, shift the key to your range (the tempo stays the same) and turn the guide vocal up to sing along with the original singer. The same panel can leave the backing vocals or your duet partner in while the voice you sing is removed.
6. **Make a video.** **Export** renders a 1080p karaoke video of the song as it is now: its lyrics and timing, the key and the vocals kept in Audio mix, and the look and format (16:9 or 9:16 Shorts) from Stage look. Most songs take a few minutes, and you can close the dialog while it renders. The same dialog has the chord and lyric sheet, subtitle files and the stems, and walks you through [putting the video on YouTube](docs/FEATURES.md#putting-the-video-on-youtube).

## When results are off

**Help → Fix a problem** has these with a button to each tool. The song's **check-up** lists the ones the studio can see for itself: missing lyrics, lyrics that look like another song's or another version's, lines that may be out of time, singing without lyrics, stems that fell back to another quality, and a background job that failed. A new song is corrected before you see it where the studio can tell how: weak lines are timed again, and where the singing was written down (by the cloud GPU, or on the server's own CPU) the lyric listing that matches it is used and sung parts the lyrics leave out are added.

| What you notice | What to do |
| :--- | :--- |
| There are no lyrics | **Re-import** in the timeline: search with a simpler title or the original artist, or paste the lyrics (plain text or LRC). Pasted words are timed to the singing. Where the singing was written down (cloud GPU or the server's CPU) the words are written down as heard instead: read them through. When the lyric sites did not answer while the song was made, the check-up says so instead of "no lyrics were found": search again once they are back. |
| The lyrics are for another song or version | Fix the title or artist with the pencil next to the title (on a song you made; ask whoever made it, or the person who runs the server, otherwise), then **Re-import → Re-query LRCLIB** and apply the listing that matches what is sung. Where the singing was written down, **Use the words as heard** in Re-import or the check-up times those words instead. A new song takes the matching listing by itself, and the check-up says when none matched and which lines are not sung. If you have listened and the lyrics are right, **These lyrics are right** in the check-up stops the warning until the words change. |
| The words are early or late through the whole song | **Offset** shifts every line, or from the chosen line through an end line; start with 0.1 to 0.5 s. If the gap changes through the song, re-align all lines from the Re-import dialog or the command palette. |
| One part is out of time | **Needs review** filters the unsure lines. A line's **⋯** menu has **Re-align this line**; you can also nudge it, expand it to move words, or use **Tap sync** from the chosen line for a long stretch. A flagged line that is fine has **Looks right** under it, which stops flagging it until it changes. |
| Some sung parts have no words | The **Vocals without lyrics** notice above the timeline plays each stretch. **Add the chorus here** copies the last lines into it, or insert a line, type the words and re-align. Lines the studio added there by ear are marked **Heard, check the words**. |
| I can still hear the singer | Set **Guide vocal** to Off in Audio mix. If it is still there, **Improve** re-makes the stems at Balanced or Best while the song stays playable. |
| I want the backing vocals left in | **Split** next to Backing vocals in Audio mix, then raise the Backing vocals level and leave Guide vocal at Off. |
| The backing track sounds thin or watery | **Improve** at a better quality, or **Replace** the instrumental with a real one. |
| I asked for Best and got Fast | The better model could not run (cloud GPU busy or unreachable, the server's cloud time for the day used up, model not installed, too little memory). The check-up says which, in a sentence, with **Make the stems again**: it opens on the quality you asked for, and a cloud GPU that did not take the song is usually back within minutes. |
| It is a duet, but every line has one colour | **Duet parts → By Voice**; if it finds one voice, use Alternating or set lines with the singer chip. |
| It is not a duet, but lines have two colours | **Duet parts → Make it one singer**, then save. Older songs were split whenever the vocals sounded like two voices. |
| I want my duet partner's voice left in | Give each line its singer (**Duet parts**), then **Lead by singer → By singer** in Audio mix: your part down, your partner's up. For a man and a woman who sing at the same time, **Male / female** there and **Split**. |
| The song is too high or too low | Shift the key in Audio mix, or press **Suggest a key for my voice**. |
| The chords or the key are wrong | Chords are read from the backing track by ear: about two bars in three are right on a guitar or piano song, fewer on dense rock. **Detect the chords again** in Audio mix redoes a song made before the studio read them better; the pencil in the chord bar fixes one chord, and **Fix the chords** on the sheet (**Sheet** in the chord bar) renames every chord of a name at once, removes, adds or moves one; **The song's key** in Audio mix sets the key when the studio read it wrong. |
| The search does not list my song, or lists another version | Add the artist to the title, or type a line of the lyrics; small typos are fine. Tell versions apart by the album, the year, the length and the badge (Live, Remix, Edit), and tap the artwork to hear 30 seconds. **Show more songs** lists the matches after the first five. **Search YouTube uploads**, under the songs, lists videos of a recording the catalogs do not have; or paste a link, or upload the audio. |
| Processing failed | The failed song says what happened in plain words (a private, blocked or removed song, a sign-in check, a song picked from the search, or a Spotify, Apple Music, TIDAL or Deezer link, with no matching YouTube upload, a live stream or a recording longer than the server allows, a download the site refused, a YouTube search that failed, a download that was too slow or did not get through) and lights the button most likely to get the song made. **Try again**, which starts the song again with the lyrics you pasted for it, is offered only where the same song can work the second time (a download that did not get through, a server restart), not for a private or removed video. A song from an uploaded file is started again from the file the server kept, so it is only uploaded again when the file itself could not be read. Most Vimeo videos need a sign-in the server does not have. **Find another upload** opens the search on the song with its YouTube uploads listed, for a video that is private, removed, blocked or has no match. Or paste another copy of the song, or download the audio yourself and upload it. A song picked from a whole album is cut out of the album again by **Try again**. |
| The video render failed, or takes very long | **Try Again** in Export. A render draws every frame, so a few minutes is normal; you can close the dialog while it runs, and a failed render keeps the previous video. |
| I don't know how to get the video onto YouTube | Render and download it, then follow **Upload to YouTube** under the finished video. See [Putting the video on YouTube](docs/FEATURES.md#putting-the-video-on-youtube). |
| Re-timing the lyrics or re-making the stems failed | The song keeps its previous timing and stems. Only one job runs on a song at a time: wait for it, then start again. |

## More to read

| | |
| :--- | :--- |
| [docs/FEATURES.md](docs/FEATURES.md) | Every feature in detail: stems and vocal parts, whole albums, lyrics and sync, practice, the five looks, exports, the library, achievements, karaoke nights, phones, keyboard shortcuts |
| [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md) | Running a server: Docker, updates that wait for running jobs, models and their licences, every setting, the Server settings and Server stats pages, the bin that keeps a deleted song for a week, restoring the library, the API, tools |
| [docs/api.md](docs/api.md) | Karaoke request API for bots and hotkeys: token setup, curl examples, signed callbacks |
| [docs/WHATS_NEW.md](docs/WHATS_NEW.md) | Highlights of each release; every change is in [CHANGELOG.md](CHANGELOG.md) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it is built: routes, background jobs, worker protocols, the design system |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Where it is going: what is being worked on now, what comes next, the bigger bets and what is left out on purpose |

**New in 2.28:** with the cloud GPU, a new song's lyrics are checked against what is heard sung, so the matching listing is used and missing parts are added; weak lines are timed again before a song is ready; and the host screen has its own Help and a tour.

## Development and tests

```bash
# Backend tests and linter (the suite sets its own test passphrase)
pytest
ruff check backend && ruff format --check backend

# Frontend tests, linter, type check and production build
cd frontend
npm ci && npm test && npm run lint && npm run format:check && npx tsc -p . --noEmit && npm run build

# The studio in real browsers (Chromium, Firefox, WebKit), against the build above
cd ../browser-tests
npm ci && npx playwright install chromium firefox webkit && npm test
```

The browser tests ([browser-tests/README.md](browser-tests/README.md)) cover what the unit suites cannot see: a song really playing, the stage window following the studio in a second window, a whole show night, signing in, losing the connection, phone layouts, accessibility as a browser computes it, and what a visit costs in bytes.

Releases are automated with [release-please](https://github.com/googleapis/release-please): commits on `main` follow Conventional Commits, a release PR collects them with the version bump and `CHANGELOG.md`, and merging it tags the release and publishes its notes.

Engines that need model weights are tested with fake worker processes, so the suites run offline. For the design system, routes, background jobs and worker protocols, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Licence and disclaimer

For personal, educational and fair-use practice with media you own or have permission to use. Provided as-is under the [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE). Model weights downloaded at run time keep their own licences (see [Models and licences](docs/SELF_HOSTING.md#models-and-licences)); the lyric aligner's is non-commercial.
