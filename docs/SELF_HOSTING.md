# Running a server

How to install Karaoke Studio, keep a shared server up to date, choose models and set every option. The [README](../README.md#quick-start) has the short version.

## Install

### One-command local launch

```bash
./run.sh
```

Checks FFmpeg, creates the Python environment, installs dependencies (CPU PyTorch by default), builds the frontend if needed, starts the server on port `8000` and opens your browser. Set `INSTALL_ML_EXTRAS=1` to also install the RoFormer extras for Balanced and Best, and `TORCH_INDEX_URL` to pick another PyTorch build (for example CUDA):

```bash
INSTALL_ML_EXTRAS=1 ./run.sh
```

**The versions it installs.** `backend/constraints.txt` names the exact version of every Python package the studio is tested with, and `run.sh`, the Docker image and CI all install with it, so an install made today and one made next month hold the same packages (yt-dlp alone is always the newest, see below). The file was made on Python 3.12. Where those versions cannot be installed (another Python, a platform one of them has no build for), `run.sh` says so and installs the newest versions that fit instead; `PINNED_VERSIONS=0 ./run.sh` goes straight to that. The file is written by `python -m backend.tools.pin_packages`, which has pip choose every version together, so it is never edited a line at a time: run it after changing a requirements file, with `--upgrade` for the newest versions that fit. A package the tool holds (`pin_packages.HELD`) stays at that version even then: torch is held at 2.15.0, because 2.16.0 made local Fast separation about 14 times slower on an Intel Xeon without AVX2. On GitHub, a workflow does that each Monday and opens a pull request with the result (`.github/workflows/pins.yml`), and Dependabot does the same for the frontend's packages, the Actions and the image's base images (`.github/dependabot.yml`); a fork that does not want them deletes those two files.

### Docker Compose

```bash
docker compose up -d
```

The image includes the ML extras (build with `--build-arg INSTALL_ML_EXTRAS=0` for a smaller, Fast-only image). Model weights live in the `karaoke-models` volume, so they download once and survive rebuilds. To expose the app through a Cloudflare Tunnel, set `CLOUDFLARE_TUNNEL_TOKEN` in `.env` and run:

```bash
docker compose --profile tunnel up -d
```

**Keep yt-dlp new.** Everything taken from YouTube goes through yt-dlp, and YouTube changes under it every few weeks: a copy a few months old still searches and then stops downloading. Docker reuses the layer that installs the Python packages for as long as `backend/requirements.txt` stays the same, so a plain rebuild keeps the yt-dlp of the day that layer was first built. The image therefore installs the newest yt-dlp in a layer of its own, which is built again whenever the build argument `YTDLP_REFRESH` changes: `YTDLP_REFRESH=$(date +%F) docker compose build` (`scripts/update_when_idle.sh` does this on every update). `./run.sh` upgrades a yt-dlp more than a month old when it starts (set `YTDLP_UPGRADE=0` in its environment to leave it alone). yt-dlp is installed with Deno, the JavaScript runtime it solves YouTube's challenges in, and the solver of the same release (`yt-dlp[default,deno]` in `backend/requirements.txt`, and in both upgrades): without one, yt-dlp reads YouTube with a single client, a way it calls deprecated. Deno comes from PyPI, so nothing else needs installing. The Server stats page says which yt-dlp is installed and whether YouTube still answers. A server updated by `scripts/update_when_idle.sh` also gets a new yt-dlp between commits, and checks YouTube once a day (see [Keeping it working between updates](#keeping-it-working-between-updates)).

### Updating a shared server

To update a shared instance without cutting off anyone's song import or render, run `scripts/update_when_idle.sh` from the checkout (from cron or a systemd timer, say) instead of `git pull && docker compose up -d --build`. While a karaoke night is on it does nothing and leaves the update for a later run. `--force` waits for the night as well, and the first run after it carries the forced update out; `--force-during-show` is the one that restarts under a song, for you at a shell. Otherwise it builds the new image while the old container keeps serving, then pauses new songs, uploads, renders, re-made stems, vocal splits, song loops, album songs and a show's video and house music downloads (everyone sees a notice; editing and playback keep working), waits until the running jobs finish or `UPDATE_DRAIN_MAX_SEC` passes, and only then recreates the container. Before it builds it looks at the free space where Docker keeps its images, which on a small server is the disk the songs are on: with less than `UPDATE_BUILD_MIN_FREE_MB` (6 GB) it removes Docker's unused build cache and unnamed images, then all of the build cache (the next build takes longer, nothing else is lost), and if there is still too little it leaves the build for a later run and sends one alert, since a build that fills the disk would stop the running server saving. If the build fails, or compose refuses to start the new container, the old container keeps serving and the next run tries again. A new version that starts but never comes up healthy is not tried again (see below). `--force` rebuilds without a new commit. Every build it makes installs the newest yt-dlp (it passes the day as `YTDLP_REFRESH`; set that variable yourself to keep the copy an earlier build installed), so `--force` is also how a server with nothing new to deploy gets a yt-dlp that works again.

After the restart the script waits for Docker to call the new container healthy (`UPDATE_HEALTH_WAIT_SEC`). If it is not by then, or keeps dying and being restarted, the script prints the container's last log lines, puts the checkout and the old image back, starts the old version again and exits 1. That commit is then left alone until a newer one arrives or `--force` asks for it again, so a version that cannot start takes the server down for a few minutes once, not on every run. Healthy means `GET /api/health` answers 200, which it does not while the server cannot read its song library (it answers 503 and says so), so a new version that cannot read the library is put back too. If the server was already running unhealthy before the update, a new version that runs and is unhealthy as well stays, and you are sent an alert: the old one would be no better. An update that comes up removes the image it replaced. Only one update runs at a time: a call made while another is building or waiting leaves it to finish.

When the checkout's origin is on GitHub, the script moves to a new commit only once that commit's CI run has passed. A failed run keeps the install on the version it is running and sends one alert for that commit, and a run that is still going is waited for (`UPDATE_CI_WAIT_SEC`), then left for the next call. A commit whose run was seen failed or still going stays held back on later calls that cannot read a result. Otherwise, if there is no result to read (GitHub's API cannot be reached, or the commit has no CI run), the update goes ahead and the log says so. `UPDATE_REQUIRE_CI=0` turns the check off; `--force` does not.

#### Keeping it working between updates

YouTube changes under yt-dlp every few weeks, often while `main` has nothing new, so the script also looks after yt-dlp on the runs where there is nothing to update (`UPDATE_SELF_HEAL=1`, the default):

- **A newer yt-dlp is built in.** Once a day, and on every run while the server says YouTube is failing or the last check failed, it asks the container whether PyPI has a newer yt-dlp. If it has, the script builds the image again with it and restarts the way an update does: never during a karaoke night, after running jobs finish, and back to the old image if the new container does not come up. A refresh to the same yt-dlp is not tried again for `UPDATE_REFRESH_GAP_SEC`. Setting `YTDLP_REFRESH` yourself keeps yt-dlp as it is.
- **Its nightly build, while YouTube fails.** When YouTube changes, yt-dlp's fix is in its nightly build days before it is in a release. So while the server says YouTube is failing, or the last check failed, and PyPI has no newer release, the script builds the image with the nightly build instead (the build argument `YTDLP_CHANNEL=nightly`, which makes pip take pre-releases) and runs the check on the new container. The nightly stays only if the check passes: when it does not, the image from before it is put back, and the next nightly is tried when it is out. While a nightly is kept (`<data dir>/.ytdlp_channel` names it; the Server stats page shows the installed version, which then has a time after its day) every build, an update's included, installs nightly builds, until yt-dlp has a release as new as the kept nightly; from then on the server is back on releases. `UPDATE_YTDLP_NIGHTLY=0` never tries one. A server where YouTube works never does either.
- **A daily check.** Once a day, and after every update, it runs `python -m backend.tools.canary` in the container: a YouTube search, the download of a 19-second video, and the lyric lookup for a well-known song, from the server's own address. The result goes to `<data dir>/canary.json`. Run it yourself any time with `docker compose exec karaoke-studio python -m backend.tools.canary` (exit 0 passed, 1 failed). Without Docker, run the same command from cron.

`UPDATE_SELF_HEAL=0` turns all of it off.

#### The server's log

`docker compose logs karaoke-studio` shows what the running container wrote, and every update starts a new container, so last night's lines were gone by morning. The server therefore also writes its log to `<data dir>/logs/server.log`, which an update leaves alone: the app's own lines with their tracebacks and uvicorn's errors, not the line per request. A file holds 5 MB and the four before it are kept beside it (`server.log.1` is the newest of them), about 25 MB in all. `LOG_FILE=off` writes no file.

#### Phone alerts

Set `ALERT_WEBHOOK_URL` in `.env` to hear about problems on your phone. Nothing is sent while it is empty. It takes either of these:

- **ntfy** (free, no account): install the ntfy app, subscribe to a topic name only you know, and set `ALERT_WEBHOOK_URL=https://ntfy.sh/<your topic>`. Anyone who knows the topic can read it, so pick a long, random name.
- **Telegram**: make a bot with @BotFather, send it a message, read your chat id from `https://api.telegram.org/bot<token>/getUpdates`, and set `ALERT_WEBHOOK_URL=https://api.telegram.org/bot<token>/sendMessage?chat_id=<chat id>`.

Any other address gets the message as a plain-text POST. The address is never written to a log, since it can hold a bot's token. You then get one line when:

- YouTube searches, song downloads, show video copies or house music downloads fail three times in a row for different songs, and again when they work again (at most once an hour each);
- somebody's song fails for a reason that is the server's to look at (YouTube asking for a sign-in or not handing over the audio, no matching upload, a download that did not get through, the disk, the separation, audio that could not be read, anything unknown): whose song, what it is called, the step it stopped at and the step's own words, at most once an hour for each cause. A link that was a live stream, a private or removed video, a recording longer than the server downloads and a song a restart cut off send nothing;
- the library file and its backup could not be read (at once, then once a day), and when it can be read again: see [Restoring the library](#restoring-the-library);
- the disk is getting low (under `DISK_WARN_FREE_MB`, 3 GB by default, once a day), which is the one with time to act on it;
- the disk is out of room and somebody was refused a new song, upload or video, with how much is free and how much is needed, or the library could not be written to the disk (at most once in six hours each);
- the daily check fails, still fails after yt-dlp changed, or passes again;
- silence: the updater has not run for three hours (`UPDATER_QUIET_SEC`; the server says this, once a day), the daily check has not run for two days though the updater runs, the updater could not fetch from the repository twice in a row, or the server's container is there but the server has stopped reporting for five minutes (the updater says these two, once each until they are over);
- the disk has too little room to build an update, even after Docker's build cache was removed (once, until there is room);
- a commit's CI run failed, so the updater holds it back (once per commit);
- an update or a yt-dlp refresh does not build (once per commit or yt-dlp version, though every run builds it again), does not come up and goes back, or the old version does not come back either;
- somebody sends feedback from Help or a failure notice (at most one line every five minutes);
- a page reports a new kind of browser error (at most once an hour for that error).

The server and the updater watch each other, since neither can say that it has stopped itself: every run of the script writes `<data dir>/.update_report`, which the server reads, and the server rewrites its job report every few seconds, which the script reads. When the whole computer is off neither can say anything, so set `UPDATE_HEARTBEAT_URL` as well if you want to hear of that: the script asks that address after every run that ended well, and a service such as healthchecks.io alerts you when it stops being asked.

The script reads the address from `.env` itself. The server reads it when its container starts, so after adding it run `docker compose up -d` once (or wait for the next update). Then open the [Server stats](#server-stats) page and press **Send a test**: the page says whether alerts are on, and the test says whether the address takes them.

### Manual development setup

```bash
# Backend (port 8000)
python3 -m venv venv
source venv/bin/activate
pip install --extra-index-url https://download.pytorch.org/whl/cpu -c backend/constraints.txt -r backend/requirements.txt
pip install --extra-index-url https://download.pytorch.org/whl/cpu -c backend/constraints.txt -r backend/requirements-ml.txt  # optional
pip install --extra-index-url https://download.pytorch.org/whl/cpu -c backend/constraints.txt -r backend/requirements-stem-fission.txt  # optional Stem Fission
uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload

# Frontend (proxies API requests to localhost:8000)
cd frontend
npm install
npm run dev
```

## System requirements

- **OS**: Linux, macOS, or Windows (WSL2)
- **Python**: 3.11+ (3.12 recommended). On 3.10 the show stats, the server stats and the YouTube check fail
- **Node.js**: 18+
- **FFmpeg**: with `libass` (subtitle burn-in) and ideally `rubberband` (high-quality pitch shifting in renders)
- **Disk space**: about 4 GB for dependencies and model weights, plus room for your songs. New songs, uploads, renders and re-separations stop while less than `DISK_MIN_FREE_MB` (1 GB by default) is free, and an edit that cannot be saved reports an error instead of being lost. Whoever is at the screen is told "This server is out of room. Tell the person who runs it.", never to delete songs, which on a shared server are other people's; the figures go to you as an [alert](SELF_HOSTING.md#phone-alerts). Each song keeps about `MIX_CACHE_PER_SONG` key and guide mixes (6 by default; a song's current mix and any used in the last minute are never deleted, so it can hold a few more): extra ones go after each remix and re-separation, and for every song shortly after the server starts. A render deletes its scratch mix when it ends, and the server deletes what a restart left half-made (videos, mixes, re-separated stems) when it starts.
- **GPU**: optional. Best separation and neural alignment are much faster on one.

## Models and licences

Models download the first time they are needed, into persistent model folders (Docker: the `/models` volume). The one exception is the Docker image, which already holds the Demucs weights, so Fast works offline from the first song.

| Model | Used for | Size | Licence | Folder |
| :--- | :--- | :--- | :--- | :--- |
| Demucs `htdemucs` | Fast | about 80 MB | MIT | `TORCH_HOME` |
| Mel-Band RoFormer | Balanced, Best | about 0.9 GB | third-party, see the model card | `AUDIO_SEPARATOR_MODEL_DIR` |
| BS-RoFormer | Best | about 0.6 GB | third-party, see the model card | `AUDIO_SEPARATOR_MODEL_DIR` |
| Mel-Band RoFormer Karaoke | splitting lead and backing vocals, on request | see the model card | third-party, see the model card | `AUDIO_SEPARATOR_MODEL_DIR` |
| BS-RoFormer Male-Female | splitting a male and a female voice, on request | see the model card | third-party, see the model card | `AUDIO_SEPARATOR_MODEL_DIR` |
| MMS forced aligner | neural lyric alignment | about 1.2 GB | **CC-BY-NC 4.0 (non-commercial)** | `ALIGNMENT_MODEL_DIR` |
| Whisper small or base (faster-whisper) | listening to the vocals on the server's CPU, to check the lyrics (`LISTEN_ON_SERVER`) | about 480 MB or 150 MB | MIT | `LISTEN_MODEL_DIR` |
| Qwen3 4B | writing a song loop's scene from the lyrics, on the cloud GPU only | about 8 GB | Apache 2.0 | Modal volume `karaoke-models` |
| Wan 2.2 TI2V 5B | drawing a song loop, on the cloud GPU only | tens of GB | Apache 2.0 | Modal volume `karaoke-models` |
| LTX-Video 0.9.7 distilled | drawing a song loop when `SONG_LOOP_MODEL=ltx`, on the cloud GPU only | tens of GB | **LTXV Open Weights License (free under $10M yearly revenue, not open source)** | Modal volume `karaoke-models` |

- Review the model licences before any commercial use. The MMS aligner is for non-commercial use only. Set `ALIGNMENT_ENGINE=dsp` to never use it.
- The song loop models never run on your server and are never downloaded to it: they load into the Modal volume the first time a loop is made with them, which makes that first loop slow.
- To prefetch everything (for example while building an image, or for an offline server), run:

  ```bash
  python -m backend.tools.fetch_models --separation all --vocal-parts all --alignment --listening
  ```

  Then set `SEPARATION_ALLOW_DOWNLOAD=0`, `ALIGNMENT_ALLOW_DOWNLOAD=0` and `LISTEN_ALLOW_DOWNLOAD=0` so the server never downloads at run time.
- `GET /api/youtube/status` says whether YouTube song downloads and searches are failing on this server now; the home screen shows a heads-up with an upload and the demo song while downloads fail.
- `GET /api/capabilities` reports what the server can run right now and why not; the intake picker, the vocal split buttons and the re-align dialogs use it. The studio says the reason in plain words ("the software it needs is not installed"); the route gives it as the server wrote it, with the package or setting that is missing, and so does the sentence's tooltip.

## Configuration

Copy `.env.example` to `.env`; it documents the settings below with their defaults.

```bash
cp .env.example .env
```

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `8000` | Docker only: the port on the host that reaches the studio. The server inside the container, and `./run.sh`, always listen on 8000. |
| `APP_PASSWORD` | *(empty)* | Optional shared passphrase (`HttpOnly` cookie session). Leave blank for open local access. |
| `ADMIN_PASSWORD` | *(empty)* | The owner's passphrase for the [Server settings](SELF_HOSTING.md#server-settings) page, asked for on top of `APP_PASSWORD`. It is also what makes starting an update the owner's alone (`SELF_UPDATE`), and what lets you rename or delete a song somebody else made: a browser where Server settings was unlocked has the pencil and the bin on every song, everybody else on their own. Empty turns the page off: no server setting can be changed from the studio, and there is no owner to tell from a friend. |
| `REQUEST_CALLBACK_URL` | *(empty)* | Default address POSTed when a [karaoke request](api.md) finishes or fails and the caller sent no `callback_url`. Tokens for that API are made with `python -m backend.tools.api_tokens create`, not with an environment variable. |
| `SHOW_PASSWORD` | *(empty)* | A passphrase that only runs [a karaoke night](FEATURES.md#a-karaoke-night): it opens the host screen, reads the songs and plays them, and can change or delete nothing. For a venue's host, in place of `APP_PASSWORD`. While it is set it is the only passphrase that runs a show: the host screen and the phone remote ask for it even from somebody signed in to the studio, and `APP_PASSWORD` alone can no longer host a night, save its queue or steer it (it still opens the studio and reads the night). Empty: the host screen takes `APP_PASSWORD`. |
| `SESSION_SECRET` | *(empty)* | Server secret session tokens are signed with, together with the passphrase. Empty uses a random secret the server creates in `<data dir>/.session_secret` on first sign-in. Changing either signs everyone out. |
| `SELF_UPDATE` | *(off)* | `1` where a host service applies updates written to `<data dir>/.update_requested` (as on the homelab). The studio then shows an **Update now** toast when GitHub's `main` is ahead of the running build: with `ADMIN_PASSWORD` set, only in a browser that has unlocked Server settings, and the request is refused (403) from anybody else. Without it, anybody signed in is offered the update. |
| `UPDATE_DRAIN_MAX_SEC` | `2700` | How long `scripts/update_when_idle.sh` waits for running jobs before it restarts the server anyway (jobs still running then are interrupted). New jobs stay paused while it waits. A karaoke night that begins during the wait is never interrupted: the pause ends and a later run restarts. |
| `UPDATE_HEALTH_WAIT_SEC` | `180` | How long `scripts/update_when_idle.sh` waits for Docker to call the updated container healthy before it puts the old version back. `0` skips the check and never goes back. |
| `UPDATE_BUILD_MIN_FREE_MB` | `6144` | Free space (MB) `scripts/update_when_idle.sh` wants where Docker keeps its images before it builds. With less it removes Docker's unused build cache and unnamed images, then all build cache; with still less it does not build, and alerts once. `0` never looks. |
| `UPDATE_SELF_HEAL` | `1` | Between commits, `scripts/update_when_idle.sh` builds in a newer yt-dlp (daily, and while YouTube is failing) and runs the daily YouTube and lyrics check. `0` turns both off. See [Keeping it working between updates](SELF_HOSTING.md#keeping-it-working-between-updates). |
| `UPDATE_YTDLP_NIGHTLY` | `1` | While YouTube fails and yt-dlp has no newer release, the script tries yt-dlp's nightly build and keeps it only if the check then passes. `0` waits for a release. |
| `UPDATE_REFRESH_GAP_SEC` | `21600` | How long the script waits before it tries a refresh to the same yt-dlp again, after one did not build or come up, or a nightly build that did not make the check pass. |
| `UPDATE_CANARY_TIMEOUT_SEC` | `600` | How long the script lets the daily check, or the question about a newer yt-dlp, run in the container. |
| `ALERT_WEBHOOK_URL` | *(empty)* | Where alerts go: an ntfy topic (`https://ntfy.sh/<topic>`) or a Telegram bot's `sendMessage` address with its `chat_id`. Empty sends none. See [Phone alerts](SELF_HOSTING.md#phone-alerts). |
| `UPDATE_HEARTBEAT_URL` | *(empty)* | An address `scripts/update_when_idle.sh` asks (a plain GET) after every run that ended well: a dead-man's switch outside the server, such as a healthchecks.io check with a period of an hour. Its silence is what tells you when the whole computer is off. Never logged. |
| `UPDATER_QUIET_SEC` | `10800` | How long the updater may go without reporting before the server alerts you (once a day while it lasts). Only on a server where it has reported at least once. `0` never alerts. |
| `CANARY_VIDEO` | *(a 19-second video)* | The YouTube video (an id or a link) the daily check downloads. |
| `UPDATE_REQUIRE_CI` | `1` | `scripts/update_when_idle.sh` moves to a new commit only once its CI run on GitHub has passed. `0` updates without asking. |
| `UPDATE_CI_WAIT_SEC` | `900` | How long the script waits for a CI run that is still going before it leaves the update for its next call. |
| `UPDATE_CI_REPO` | *(from the origin URL)* | The `owner/name` whose CI runs the script reads, for a checkout whose origin is not the GitHub repository. |
| `UPDATE_CI_TOKEN` | *(empty)* | GitHub token the script reads the CI result with. Only a private repository needs one (read access to Actions); without it GitHub answers 404 and the update goes ahead unchecked. |
| `LOGIN_RATE_LIMIT_MAX_ATTEMPTS` / `LOGIN_RATE_LIMIT_WINDOW_SECONDS` | `5` / `60.0` | Wrong passphrases allowed per IP and window, at login or in a header or cookie on any route (each distinct value counts once per window), before HTTP `429`. A client over the limit gets `429` even with the right passphrase. A sign-in that is already made (a token that is still good) keeps working, so one person guessing does not sign out everybody else behind the same address, such as a bar's Wi-Fi. |
| `FORWARDED_TRUSTED_HOPS` | `1` | Reverse proxies in front of the app that append to `X-Forwarded-For`; the rate limit keys on the entry this many places from the end. `2` for cloudflared in front of Nginx Proxy Manager, but only if Nginx Proxy Manager gets traffic from cloudflared alone: a client that reaches it directly (on the LAN, say) can pick its own rate-limit key with a forged header, so use `1` there. `0` to ignore the header and use the socket address. |
| `FORWARDED_TRUSTED_PROXIES` | *(empty)* | The proxies whose `X-Forwarded-For` is believed, by the address their requests come from: addresses and networks, comma-separated (`192.168.1.20`, `172.30.0.10`, `fd00:5::/64`). Empty believes the header from anybody, which is safe only while nothing but the proxy can reach the app's port. Set it when the port is also open to the LAN (Docker publishes `8000` on every interface by default): a client that connects directly is then counted under its own address, and can no longer give every wrong passphrase a different one. Name each proxy by its own address, never Docker's whole range or a network's gateway: see [The proxies in front of the server](#the-proxies-in-front-of-the-server). An entry that cannot be read is left out and logged at startup; if none can be read, the header is believed from nobody. |
| `MAX_JSON_BODY_MB` | `16` | Largest request body outside the upload routes (which keep their own limits plus 1 MB); larger bodies get HTTP `413` before they are read. |
| `PAGE_CONTENT_SECURITY_POLICY` | *(built in)* | The `Content-Security-Policy` sent with the studio's pages. The built-in one runs script only from this server and YouTube's player (a show's karaoke videos), so text in a title or a lyric can never run as script. Set a policy of your own to replace it, or `off` to send none. |
| `ALLOWED_ORIGINS` | *(local dev origins)* | Comma-separated origins allowed to call the API from another site's pages (CORS), such as a frontend dev server on another port. Empty allows `localhost` and `127.0.0.1` on ports 5173, 3000 and 8000. `*` is ignored. The studio's own pages never need this. |
| `APP_VERSION` | *(from git)* | The version the studio reports. Empty uses `git describe --tags`, else the version the release wrote into `backend/config.py`. |
| `ALLOWED_HOSTS` | *(empty)* | Comma-separated host names the server answers to (`*.example.com` matches subdomains); other `Host` headers get HTTP `400`. Empty answers any host. Set it on an install without a passphrase to stop DNS rebinding, where a website points its own name at the server. `localhost`, `127.0.0.1` and `::1` always work. |
| `MAX_CONCURRENT_JOBS` | `2` | Separations, re-separations, re-alignments and renders running at once |
| `PREVIEW_AUDIO_FORMAT` | `wav` | What the studio streams: the WAV master, or `aac` for a 160 kbps `.m4a` copy (about 5 MB instead of 40 MB for a 4-minute song; each new mix takes a few seconds longer). Exports and videos always use the WAV. |
| `MIX_CACHE_PER_SONG` | `6` | Key and guide mixes kept per song (each about 40 MB for a 4-minute song, plus its `.m4a` copy); the least recently used are deleted first and the current mix is always kept. The vocals practice plays at a changed key count as mixes. Applied after each remix and re-separation, and to every song when the server starts. `0` keeps every mix. |
| `KARAOKE_DATA_DIR` | `./workspace_data` | Audio, stems, renders and `projects.json` |
| `INTAKE_RESTART` | `1` | At startup, start again the songs a restart cut off while they were being made (the way **Try again** does: a song from a link, a song from an uploaded file whose file the server kept, a song picked from an album; songs restarted twice already stay failed). `0` leaves them failed |
| `MAX_SONG_MINUTES` | `60` | The longest recording a pasted link may download, in minutes. A longer video is refused before anything is downloaded, as is a live stream; `0` lifts the length limit. Uploaded files have their own size limit. |
| `DOWNLOAD_TIMEOUT_SEC` | `900` | The longest one song's or album's download may take, in seconds, over every way it is tried. A download that is still going then (a site that sends the audio a little at a time) is stopped and the song fails with "The download was too slow", so it does not hold one of the server's job slots while other songs wait. `0` sets no deadline. |
| `YOUTUBE_DOWNLOAD_GAP_SEC` | `2` | The least time between the starts of two downloads from YouTube, in seconds, whichever part of the studio asks (a song, an album, a karaoke video's copy, house music). Every download leaves from the server's one address, and an address that asks too much too fast is asked to sign in for hours; a pasted playlist of house music is the heaviest thing a server sends. `0` sets no gap. |
| `MAX_ALBUM_MINUTES` | `120` | The longest whole-album recording a pasted link may download to pick songs from, in minutes (kept compressed; each picked song is cut out of it). A longer album is refused before anything is downloaded; `0` lifts the limit. |
| `SONG_SEARCH_SOURCES` | `deezer,itunes,suggest` | The services the song search asks, comma-separated: `deezer` and `itunes` are the music catalogs the songs come from, `suggest` is YouTube's search suggestions, used to respell a misspelled search. Each search sends the typed words to the ones listed. Deezer is also what **What should I sing?** on the home screen asks for the artwork and previews of the songs it lists and for its chart, when somebody presses it; without `deezer` those songs are listed by name only and there is no chart. `none` turns the catalog search off (and with it a show's grouping of karaoke videos by whose recording they follow): the studio then lists YouTube uploads, as it does when no catalog answers. |
| `SHOW_VIDEO_DOWNLOADS` | `1` | In a show, a YouTube karaoke video whose uploader does not allow embedding is downloaded and played from the server's copy. `0` turns that off: such videos then cannot be played, and the show has no house music, whose songs are copies too (`<data dir>/show_music`, 200 songs a room at about a megabyte a minute, outside the limit below). |
| `SHOW_VIDEO_CACHE_GB` | `3` | How many gigabytes of those copies are kept (`<data dir>/show_videos`). Past it the least recently used are removed, never the copy of a video still waiting in a night's queue, so the folder can stand over the limit during a busy night; `0` removes the limit. |
| `SONG_SEARCH_COUNTRY` | `us` | The iTunes Store whose songs are searched, as a two-letter country code (`gb`, `jp`, ...). |
| `LIBRARY_SNAPSHOT_DAYS` | `14` | Daily copies of the library (`projects.json`, gzipped) and of each file a venue's karaoke nights are kept in, in `<data dir>/snapshots`, the newest this many of each. One is made when the server starts and then once a day, only if the file changed. `0` makes none. See [Restoring the library](#restoring-the-library). |
| `BIN_KEEP_DAYS` | `7` | How many days a deleted song is kept in the bin (`<data dir>/bin`), where the owner can put it back from the [Server stats](#server-stats) page. Only finished songs are kept: one that failed or was still being made, and the demo song, are deleted at once. `0` switches the bin off, so every delete is final; what is already in it is then removed within ten minutes. See [Deleted songs](#deleted-songs). |
| `DISK_MIN_FREE_MB` | `1024` | Free space (MB) to keep on the data folder's disk. Below it the bin of deleted songs is emptied first; if that is not enough, new songs, uploads, renders and re-separations are refused with HTTP `507` ("This server is out of room. Tell the person who runs it.") and an alert goes to `ALERT_WEBHOOK_URL`, at most one in six hours; edits are never blocked. `0` turns the check off. |
| `DISK_WARN_FREE_MB` | three times `DISK_MIN_FREE_MB` | Free space (MB) below which an alert goes to `ALERT_WEBHOOK_URL` once a day, while new songs are still taken: the server looks every ten minutes. `0` sends none. |
| `CLOUDFLARE_TUNNEL_TOKEN` | *(empty)* | Cloudflare tunnel token (Docker `--profile tunnel`) |
| `LOG_LEVEL` | `INFO` | Level of the app's own log lines |
| `LOG_FILE` | *(on)* | The server also writes its log to `<data dir>/logs/server.log`, where an update leaves it (a container's own log goes with the container): 5 MB a file, the four before it kept as `server.log.1` to `server.log.4`. `off` writes no file. |

**Stem separation**

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `SEPARATION_QUALITY` | `balanced` | Default preset for new songs: `fast`, `balanced` or `best` |
| `SEPARATION_PRESETS` | `fast,balanced,best` | The presets the server offers, comma-separated. Fast is always offered, since the others fall back to it. A preset left out is not listed in the studio, is refused when asked for, is skipped as a fallback and is never the default; a song that asked for it earlier gets the best preset still offered below it. |
| `SEPARATION_ALLOW_DOWNLOAD` | `1` | Download RoFormer weights on first use |
| `AUDIO_SEPARATOR_MODEL_DIR` | `<data dir>/models/audio-separator` | Where RoFormer weights live |
| `SEPARATION_BALANCED_MODEL` / `SEPARATION_BEST_MODELS` | built-in | Override the RoFormer checkpoints |
| `SEPARATION_STEM_FISSION` | *(empty)* | Presets that use Meta Stem Fission instead of RoFormer: `balanced`, `best`, or both. Empty keeps the usual engines. With `SEPARATION_REMOTE=modal` they run on the cloud GPU (deploy `gpu/modal_app.py` again first) and this server does not need the Stem Fission package. Otherwise they run here and need `backend/requirements-stem-fission.txt` |
| `SEPARATION_STEM_FISSION_BALANCED` / `SEPARATION_STEM_FISSION_BEST` | `v1-Small` / `v1-Large` | Which Stem Fission model that preset uses |
| `SEPARATION_STEM_FISSION_QUALITY` | model default | `medium`, `high` or `highest` |
| `STEM_FISSION_MODEL_DIR` | `<data dir>/models/stem-fission` | Where Stem Fission weights live |
| `SEPARATION_LEAD_MODEL` / `SEPARATION_DUET_MODEL` | built-in | The models that split a song's vocals into lead and backing, and the lead into a male and a female voice (audio-separator model file names) |
| `SEPARATION_TIMEOUT_SEC` / `SEPARATION_STALL_SEC` | `7200` / `900` | Stop a separation that runs too long or prints nothing |
| `INSTALL_ML_EXTRAS` | Docker `1`, `run.sh` `0` | Install the RoFormer extras |
| `SEPARATION_REMOTE` | *(empty)* | `modal` runs Balanced and Best on a Modal GPU (deploy `gpu/modal_app.py` first) |
| `MODAL_TOKEN_ID` / `MODAL_TOKEN_SECRET` | *(empty)* | Modal token for the server |
| `SEPARATION_REMOTE_APP` | `karaoke-studio-gpu` | Name of the deployed Modal app. A staging server sets this to its own app, for example `karaoke-studio-staging` |
| `SEPARATION_REMOTE_VOLUME` | `karaoke-models` | Modal volume for the cloud weights (read by `modal deploy`, not by the server). Prod leaves the default. A staging deploy sets its own, for example `karaoke-models-staging`, together with `SEPARATION_REMOTE_APP` |
| `SEPARATION_REMOTE_GPUS` | `A10G,L40S,L4,T4` | GPU types for separation, first free one wins (read by `modal deploy`) |
| `SEPARATION_REMOTE_SCALEDOWN_SEC` | `30` | How long an idle separation container waits for the next song (read by `modal deploy`) |
| `SEPARATION_REMOTE_TIMEOUT_SEC` | `1800` | Longest a separation may run on the cloud GPU (read by `modal deploy`). `SEPARATION_TIMEOUT_SEC` on the server can only stop a job sooner |
| `LISTEN_MODEL` | `large-v3` | The Whisper model the cloud GPU writes a new song's words down with, right after separating it (read by `modal deploy`; weights download once, about 3 GB) |
| `SEPARATION_REMOTE_QUEUE_SEC` | `300` | Longest wait for a free GPU before falling back to Fast here |
| `SEPARATION_REMOTE_SKIP_SEC` | `300` | After the cloud GPU did not take a song (unreachable, or no GPU in time), how long the next songs skip it and use Fast here. It alerts `ALERT_WEBHOOK_URL` once. `0` asks the GPU every time |
| `SEPARATION_REMOTE_PREWARM` | `1` | Start a cloud GPU when a song's intake begins, so it is up by the time the audio has downloaded |

**Video export**

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `FFMPEG_PRESET` | `veryfast` | libx264 preset for MP4 exports (slower presets make smaller files) |
| `RENDER_TIMEOUT_SEC` / `RENDER_STALL_SEC` | `14400` / `600` | Stop a render on this server that runs too long or whose FFmpeg reports no progress (`0` switches a limit off) |
| `RENDER_REMOTE` | *(empty)* | `modal` renders exports on a Modal cloud CPU (deploy `gpu/modal_app.py` first) |
| `RENDER_REMOTE_QUEUE_SEC` | `120` | Longest wait for a cloud CPU before rendering here |
| `RENDER_REMOTE_TIMEOUT_SEC` | `3600` | Stop a cloud render that runs longer than this |
| `RENDER_REMOTE_PREWARM` | `1` | Start a cloud CPU when the Export dialog opens (at most once a minute) |
| `CLOUD_DAILY_MINUTES` | `0` | The most minutes the cloud machines may work in 24 hours, all of them together (the GPU that separates, the CPUs that render, the GPU that draws song loops); `0` is no limit. Once the last 24 hours add up to it, no new job is sent: stems are made with Fast on this server, videos render on this server, and what only the cloud does (a song loop, a vocal split) is refused with the reason; no machine is warmed up either. `ALERT_WEBHOOK_URL` gets one line a day while it lasts, and the Server stats page says where the day stands and when the cloud will be used again. It counts time, not money (a minute of a song loop's GPU costs more than a minute of a render's CPUs), it counts jobs that have ended, and a job that has started is never cut off, so a day can end one job's length over. It is a guard against a bad day, not a budget: set a spending limit in Modal's own dashboard as well. Also in Server settings |
| `RENDER_REMOTE_CPUS` | `16` | Cores for a cloud render (read by `modal deploy`) |
| `RENDER_REMOTE_SCALEDOWN_SEC` | `120` | How long an idle render container waits for the next export (read by `modal deploy`) |

**Song loops**

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `SONG_LOOP_REMOTE` | *(empty)* | `modal` lets the studio make song loops on a Modal cloud GPU (deploy `gpu/modal_app.py` first); empty, the studio has no song loop control |
| `SONG_LOOP_MODEL` | `wan22` | The video model the studio starts on: `wan22` (Best: Wan 2.2 TI2V 5B, 7 to 8 minutes a loop) or `ltx` (Fast: LTX-Video 0.9.7 distilled, about 2 minutes, but its camera tends to drift, which shows as a faint double image where the loop repeats) |
| `SONG_LOOP_MODELS` | `wan22,ltx` | The models the studio offers; name one to drop the choice (for example `wan22`, to keep to Apache 2.0 weights or to GPUs under 44 GB) |
| `SONG_LOOP_REMOTE_QUEUE_SEC` | `300` | Longest wait for a cloud GPU before the loop fails |
| `SONG_LOOP_TIMEOUT_SEC` / `SONG_LOOP_STALL_SEC` | `2400` / `300` | Stop a loop that runs too long or reports nothing |
| `SONG_LOOP_REMOTE_GPUS` | `L40S,A100-80GB` | GPU types for loops, first free one wins (read by `modal deploy`). LTX-Video needs about 44 GB of video memory; Wan 2.2 also ran on a 40 GB `A100` |
| `SONG_LOOP_REMOTE_TIMEOUT_SEC` | `2400` | The cloud function's own time limit (read by `modal deploy`) |
| `SONG_LOOP_REMOTE_SCALEDOWN_SEC` | `30` | How long an idle loop container waits for the next loop (read by `modal deploy`) |

**Lyric sync**

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `ALIGNMENT_ENGINE` | `auto` | `auto` / `ctc` use the neural aligner when available, `dsp` never does |
| `ALIGNMENT_ALLOW_DOWNLOAD` | `1` | Download the MMS model on first use |
| `ALIGNMENT_MODEL_DIR` | `<data dir>/models/mms_fa` | Where the MMS model lives |
| `ALIGNMENT_MIN_CONFIDENCE` | `0.45` | Model score from which neural word timing replaces the DSP estimate |
| `ALIGNMENT_TIMEOUT_SEC` / `ALIGNMENT_STALL_SEC` | `1800` / `600` | Stop a neural pass that runs too long or prints nothing |
| `MAX_CONCURRENT_ALIGN_JOBS` | `1` | Neural passes at once (each loads the model) |
| `ALIGN_REFINE_PLAIN` | `1` | Snap pasted, untimed lyrics to the sung phrases |
| `LYRIC_CHECK` | `1` | Compare a song's lyrics with what was heard sung, by the cloud GPU or on this server (`LISTEN_ON_SERVER`): a new song takes the listing that matches the recording, and the song's check-up (and the host screen's library) says when the lyrics look like another song's, or another version's |
| `TIMING_DEREVERB` | `off` | `auto` tries anvuew's Mel-Band de-reverb on the vocal a new song was timed on and keeps that timing only when aligner confidence rises and needs-review lines do not. The stems the singer hears stay as they were. A failure keeps the original timing. With `SEPARATION_REMOTE=modal` the dry vocal is made on the cloud GPU |
| `LISTEN_ON_SERVER` | `small` | Where the cloud GPU did not write down what is sung, listen to the vocals on this server's CPU with Whisper `small` or `base` (faster, misses more words), or `off`. Needs the ML extras (faster-whisper). One song at a time, using all cores but one; a few minutes a song on an older CPU. Also a Server settings choice |
| `LISTEN_ALLOW_DOWNLOAD` | `1` | Download the Whisper model on first use |
| `LISTEN_MODEL_DIR` | `<data dir>/models/whisper` | Where the Whisper models live |
| `LISTEN_TIMEOUT_SEC` / `LISTEN_STALL_SEC` | `1800` / `600` | Stop listening to a song that takes too long or prints nothing; the song is made without the check |
| `ALIGNMENT_SONG_PASS` | `1` | Also place every line in the whole song with the neural model, so lines far from the first estimate (and lyrics timed for another version) are found |

### The proxies in front of the server

The limit on wrong passphrases counts by the visitor's address, which a proxy passes on in `X-Forwarded-For`. `FORWARDED_TRUSTED_PROXIES` says whose header is believed. Name each proxy by the address its requests reach the server from. The server's log names it on every request line, before the request itself (`172.30.0.10:41234 - "GET /api/auth/status …"`; the lines from `127.0.0.1` are Docker's health check), so open the studio through the proxy and read:

```bash
docker compose logs --tail 50 karaoke-studio
```

- **A proxy on another machine** (Nginx Proxy Manager in a container host of its own): that machine's address.
- **The cloudflared container of `--profile tunnel`:** its address on the Compose network. Docker hands those out in the order the containers start, so give it one that stays, in a `docker-compose.override.yml` beside the compose file:

  ```yaml
  services:
    cloudflared:
      networks:
        default:
          ipv4_address: 172.30.0.10
  networks:
    default:
      ipam:
        config:
          - subnet: 172.30.0.0/24
  ```

  Then set `FORWARDED_TRUSTED_PROXIES=172.30.0.10`. Any private range that no other network on the machine uses will do. The network has to be made again for it: `docker compose --profile tunnel down`, then `docker compose --profile tunnel up -d`.
- **A proxy that is a container on the same machine:** have it join the server's network and reach the server by name (`http://karaoke-studio:8000`), so that it has an address of its own there. Through the published port it has none (see below).

Do not name Docker's whole range (`172.16.0.0/12`), a Compose network's range or its gateway (the network's first address, such as `172.18.0.1`). Docker passes three kinds of connection to a published port on through the gateway, and the server sees each as coming from it: one made to the machine's IPv6 address while the network has only IPv4 (Docker's default), one from a container on another network of the same machine, and one the machine makes to itself at `127.0.0.1`. With the gateway believed, anybody on the LAN who reaches port 8000 over IPv6 is believed too, and can give every wrong passphrase another address.

With more than one proxy, `FORWARDED_TRUSTED_HOPS` is one number for all of them. A tunnel that ends at the server and an Nginx Proxy Manager for the LAN are one hop each, which is the default. A tunnel that ends at Nginx Proxy Manager is two hops for visitors from outside and one for the LAN: keep `1` there (everybody from outside then shares one count), or point the tunnel at the server.

### Server settings

Set `ADMIN_PASSWORD` and the studio gains a **Server settings** page for the server's owner, where options are turned on or off and defaults are set while the server runs, without editing `.env` or restarting. Open it from the command palette (<kbd>Ctrl</kbd>/<kbd>⌘</kbd> <kbd>K</kbd>, "Server settings"), from the link in Help's footer, or at `/?admin=1`. It asks for the admin passphrase once per browser (the unlock lasts seven days) and then lists:

| Group | Settings | Variable it stands in for |
| :--- | :--- | :--- |
| Song loops | Make song loops · the video models offered · the default video model | `SONG_LOOP_REMOTE` · `SONG_LOOP_MODELS` · `SONG_LOOP_MODEL` |
| Stem quality | The presets offered · the default for new songs · Balanced and Best on the cloud GPU | `SEPARATION_PRESETS` · `SEPARATION_QUALITY` · `SEPARATION_REMOTE` |
| Export and cloud | Cloud rendering · a cloud machine started when Export opens · a cloud GPU started when a song starts · the most cloud time in a day | `RENDER_REMOTE` · `RENDER_REMOTE_PREWARM` · `SEPARATION_REMOTE_PREWARM` · `CLOUD_DAILY_MINUTES` |
| Limits and search | The longest song · the longest album · the song search's catalogs · lyric timing · listening to the words on this server | `MAX_SONG_MINUTES` · `MAX_ALBUM_MINUTES` · `SONG_SEARCH_SOURCES` · `ALIGNMENT_ENGINE` · `LISTEN_ON_SERVER` |

For example, to stop offering the heavy video model for song loops and make the light one the default: switch **Best** off under "Video models offered" (the default moves to **Fast**) and save.

- Nothing changes until **Save changes** is pressed. A saved change applies at once, for everyone, and is kept in `<data dir>/settings.json`, so it survives restarts and updates. It wins over the matching variable in `.env`. Closing the page, or going to Server stats, with changes that are not saved asks first.
- A setting changed on the page says what the server's own setting (its `.env` or the built-in default) is. **Reset** removes the saved value so that one applies again.
- Turning a cloud option on still needs the Modal credentials on the server; the page says when they are missing.
- Without `ADMIN_PASSWORD` the page is off and the studio does not offer it. The admin passphrase is separate from the studio's: singers who know `APP_PASSWORD` cannot change settings. Wrong guesses are rate limited like studio ones, counted apart from them.
- Scripts can read and change the same settings with `GET` and `PUT /api/admin/settings`, sending the passphrase in `X-Admin-Password` (and the studio's in `X-App-Password` when it has one). A script that renames or deletes somebody else's song sends `X-Admin-Password` as well, or names the song's maker (`user` in the `PATCH` body, `?user=` on the `DELETE`). A script that starts an update (`POST /api/system/update` with `{"action": "update"}`) sends both headers too: with `ADMIN_PASSWORD` set the studio's passphrase alone gets 403.

Everything else in the tables above is read once at start-up or belongs to the host (paths, secrets, job slots, upload limits) and stays in `.env`.

### Server stats

With `ADMIN_PASSWORD` set the owner also has a **Server stats** page, behind the same admin passphrase: open it from the command palette ("Server stats"), from the button in Server settings, or at `/?admin=stats`. It changes the bin of deleted songs, and it can dismiss a feedback note or clear the browser-error rollup. It shows:

- **Alerts**: whether the server would tell you when something breaks. With `ALERT_WEBHOOK_URL` set it says where alerts go (the host only, never the address) and **Send a test** sends one line there and says whether the address took it. Without it the page says that alerts are off and what to set. Under that is when the daily check of YouTube and the lyric lookup last ran, and what failed if it did, and when the updater last ran, with its last line. Either one going quiet is marked.
- **The library**: how many songs and how much music, how many were added in the last 7 and 30 days, how their stems were made, where they came from and who made them.
- **The last 30 days**: songs made, how long a song takes from asked for to ready, videos exported, a column for each day with the failures on top, and why songs failed, by cause, the commonest first (a hundred videos YouTube refused are one row). Under it are the songs that failed, the newest first, each with who made it, the step it failed at, the cause and the step's own words, and the songs that are ready but came out with less than was asked for: Fast stems where Balanced or Best was picked, timing without the neural aligner, or lyrics written from what was heard because none were found.
- **The cloud**: how long the Modal machines ran, by what they did. This is time on a job, which is what the bill counts; waiting for a machine to start is left out. Above it the page says which version of the cloud app last answered. The cloud app is deployed by hand (`modal deploy gpu/modal_app.py`) and the server by a push, so after an update that changed a worker the deployment is older than the server: the page then says so in red, with the command, and `ALERT_WEBHOOK_URL` gets one line about it, once for each version. Until it is deployed again the cloud jobs run the older workers; some may fail or run on this server instead. A cloud app deployed before it had a version counts as older, so the first update that brings this asks for one deploy. With a limit on cloud time in a day (`CLOUD_DAILY_MINUTES`) it also says how much of it the last 24 hours used and, once it is reached, until about when no new job is sent.
- **The disk**: what the studio's files add up to by kind (stems, downloaded audio, mixes and videos, copies of karaoke videos, ...), how much is free, and a warning when that is under `DISK_MIN_FREE_MB`.
- **Deleted songs**: the bin. Every finished song somebody deleted in the last `BIN_KEEP_DAYS` days, with who made it, who deleted it and when, how long it still has and what it takes on the disk, and **Restore**, **Delete for good** and **Empty the bin**. See [Deleted songs](#deleted-songs).
- **Shows**: what every room's shows sang in 30 nights. Each venue reads its own room's numbers from **Stats** on the host screen.
- **YouTube**: which yt-dlp is installed and how old it is, and how the searches, song downloads, copies of karaoke videos and house music fetched since the server started have ended. When one of them has failed three times in a row for different songs, the page says so in red, since when, with yt-dlp's own words (a song picked from the search or pasted as a Spotify, Apple Music, TIDAL or Deezer link counts once, however many of its uploads were tried): one song that fails looks like a bad link to whoever asked for it, and this is where the owner sees that all of them do. A yt-dlp over two months old is called old. The cure is nearly always an update (`scripts/update_when_idle.sh --force`, or a rebuild with a new `YTDLP_REFRESH`). These counts are kept in memory and start again with the server.
- **Feedback and browser errors**: notes people sent from Help or a failure notice, newest first, each with **Dismiss** once it has been dealt with; and browser errors the pages reported, counted when the same error came again, with **Clear browser errors**. Both stay on this server, in `<data dir>/feedback.json` and `client_errors.json`. They hold no nickname and no join code.

The library and the disk are read as they are when the page opens. Everything else is counted from `<data dir>/activity.jsonl`, to which the server appends a line when a song is made or fails, a video is exported, a cloud machine finishes or a singer finishes a song. Counting starts when the server first runs a version that has the page: nothing earlier is known. The file holds no audio and no lyrics (song titles and artists, the nicknames songs were made under, singers' names as typed, reasons for failures), is safe to delete (the counts start again), and is cut to its newer half past 16 MB, which is years of a busy venue. Scripts can read the same numbers with `GET /api/admin/stats`, sending the passphrase in `X-Admin-Password`.

### Deleted songs

A finished song that somebody deletes leaves the library at once, for everybody, but the server keeps it for a week (`BIN_KEEP_DAYS`): its entry, with the lyrics and the hand-fixed timing, and every file of it (the audio, the stems, the mixes, the videos) are moved to `<data dir>/bin`. The delete dialog tells whoever deletes that the person who runs the server can put the song back for that long. The **Deleted songs** section of the Server stats page lists what is kept; **Restore** puts a song back in the library exactly as it was, **Delete for good** removes one now, and **Empty the bin** removes all of them. A song is removed for good by itself once its days are over (the server looks every ten minutes).

What to know:

- Only finished songs are kept. A song that failed, was cancelled or was still being made is deleted at once, as is the demo song (it is made again in a second).
- The bin counts against the disk. When a new song, an upload, a render or a re-separation finds less than `DISK_MIN_FREE_MB` free, the server empties the bin before it refuses anything, so a deleted song is kept for up to a week and never at the price of a new one. The **Disk** section shows what the bin holds.
- Moving a song to the bin is a rename inside the data folder, so it is instant and takes no extra room. It needs the data folder to be one filesystem, which it is unless you mounted `stems/` or `output/` from another disk; there a song cannot be moved, and is deleted at once as before (the server's log says so).
- A restore is refused while a song with the same id is in the library again (somebody pasted the same link after the delete): delete that one first, or leave the old one in the bin.
- Only the owner sees and empties the bin, with the admin passphrase: it needs `ADMIN_PASSWORD`. Without one, deleted songs are still kept for the week and can be put back by hand with the server stopped: each is a folder `bin/<time>-<song id>/` holding `song.json` (the song's entry, under `song`, and where each file was) and `files/` (the files, at their paths in the data folder).
- Scripts use `GET /api/admin/bin`, `POST /api/admin/bin/{entry}/restore`, `DELETE /api/admin/bin/{entry}` and `DELETE /api/admin/bin`, sending the passphrase in `X-Admin-Password`.

### Restoring the library

The library is one file, `projects.json` in the data folder, with every song's lyrics, timing and settings; the audio, stems and videos are files beside it. `projects.json.bak` follows it within a minute, which recovers a file cut off mid-write. A song deleted by mistake within the last week is in [the bin](#deleted-songs) with its files, which is the quicker way back. For anything slower to notice (a song deleted longer ago, a library that came up empty after an update), the server keeps a copy per day in `<data dir>/snapshots` (`LIBRARY_SNAPSHOT_DAYS`), named for the day it was made: `projects-2026-11-28.json.gz` is the library as it stood when the server first looked that day. To go back to one, stop the server first (a running server writes its own copy of the library over the file):

```bash
docker compose stop karaoke-studio
cd workspace_data                      # your KARAOKE_DATA_DIR
cp projects.json projects.json.before-restore
gunzip -c snapshots/projects-2026-11-28.json.gz > projects.json
rm -f projects.json.bak
docker compose start karaoke-studio
```

Songs made after the snapshot are not in it; their files stay in the data folder, and pasting the link again makes the song anew. A song deleted after the snapshot comes back in the list without its files: delete it again or re-import it. Snapshots hold the library only, so back the data folder up as a whole for the audio. A `projects.json` the server could not read is kept beside it as `projects.json.damaged-<date>-<time>`, and the server goes on with `projects.json.bak`. When neither can be read, the server writes over neither: the library shows no songs, saving an edit or starting a song answers "This server could not read its song library, so nothing can be saved or started. Tell the person who runs it.", and you are sent an [alert](#phone-alerts) at once and once a day after. Put a snapshot back as above. The server takes a copy put back while it runs as soon as something is saved or looked up, but stopping it first is the safe order.

A venue's karaoke nights are kept the same way, in six files beside the library: `show_night.json` (the night, with the sign-up code printed on the venue's slips), `show_history.json` (what was sung), `show_music.json` (the house music and walk-up songs), `show_blocklist.json` (the do-not-play list), `show_requests.json` (the songs people asked for) and `show_video_memory.json` (the videos used, with the host's likes). Each has a `.bak` beside it, the file as it stood one change earlier, which the server reads by itself when the file is damaged or cannot be read; a damaged one is kept as `<name>.damaged-<date>-<time>`. Each also gets a copy per day in `snapshots/` (`show_history-2026-11-28.json.gz`), restored like the library's: stop the server, `gunzip -c snapshots/show_history-2026-11-28.json.gz > show_history.json`, remove `show_history.json.bak` and start the server again.

## API reference

The server hosts an interactive API reference at [`/api/docs`](http://localhost:8000/api/docs): every route with its request and response schemas, code samples, and a panel for sending test requests. The raw OpenAPI schema is at `/api/openapi.json`. Both need a session when `APP_PASSWORD` is set, so sign in to the studio first (the page uses its cookie) or enter the passphrase in the page's Authentication box.

Bots and hotkeys use the [karaoke request API](api.md): a scoped token, `POST /api/karaoke-requests`, and a poll or a signed callback.

## Tools

```bash
# Download model weights ahead of time
python -m backend.tools.fetch_models --separation all --alignment --listening

# Measure lyric sync accuracy against hand-timed words (enhanced LRC or studio JSON)
# (--review adds the review a new song gets after timing; compare the numbers with and without)
python -m backend.tools.benchmark_sync --vocals vocals.wav --truth truth.lrc --engine both

# Run a new song's review over the songs already in the library and print what it would change
# (nothing is saved without --apply, which needs the server stopped)
python -m backend.tools.review_library

# Measure stem quality (SI-SDR) per preset against reference stems
python -m backend.tools.benchmark_separation --mix song.wav --vocals ref_vocals.wav

# Compare lyric timing on Balanced, Stem Fission Small, and that vocal after de-reverb.
# Heavy steps run on Modal when SEPARATION_REMOTE=modal. Staging:
#   SEPARATION_REMOTE_APP=karaoke-studio-staging SEPARATION_REMOTE_VOLUME=karaoke-models-staging \
#     modal deploy gpu/modal_app.py
#   SEPARATION_REMOTE=modal SEPARATION_REMOTE_APP=karaoke-studio-staging \
#     python -m backend.tools.benchmark_alignment --project SONG_ID --out /tmp/align-bench
# --dereverb stem-fission|roformer|both picks the dry-vocal model (default: Stem Fission).
python -m backend.tools.benchmark_alignment --mix song.wav --lyrics lyrics.lrc --out /tmp/align-bench

# Seed a demo workspace with synthetic songs for UI work and screenshots
KARAOKE_DATA_DIR=/tmp/karaoke-demo python -m backend.tools.seed_demo

# Render stills of every look in both formats through the real export path (--clips adds short videos)
python -m backend.tools.look_frames --out /tmp/looks

# The same over an image or a looping video (an upload, or a song loop) instead of the demo cover
python -m backend.tools.look_frames --out /tmp/looks --background loop.mp4 --clips

# Make a loop for a few lyrics files with each video model, to compare them (uses your Modal account)
modal run gpu/modal_app.py::song_loop_trial --lyrics a.txt,b.txt --out /tmp/loops

# Karaoke request tokens for bots and hotkeys (the token is printed once)
python -m backend.tools.api_tokens create --name tesla
python -m backend.tools.api_tokens list
python -m backend.tools.api_tokens revoke tok_…
```
