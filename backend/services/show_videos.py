"""Karaoke videos for a show: whether YouTube lets one play in its embedded player, and a
copy kept on the server for the ones it does not.

A show (the host screen, ``/?show=1``) plays a YouTube karaoke video on the stage window
through YouTube's embedded player. Some uploaders turn embedding off, and such a video only
plays on youtube.com. ``embeddable`` asks YouTube's oEmbed endpoint, which answers 200 for a
video that can be embedded and 401 for one that cannot, so the host screen knows before the
singer is on stage. For the ones that cannot, ``run_fetch`` downloads the video with yt-dlp
as an MP4 a browser plays (H.264 and AAC where YouTube has them, 720p at most) into
``<data dir>/show_videos/<video id>.mp4``, and the stage plays that file instead.

Whether a copy exists is read from the file, never from memory: the in-memory jobs only say
what is being fetched now and what failed last. Copies are kept up to SHOW_VIDEO_CACHE_GB
(3 by default, 0 lifts the limit), the least recently used going first, and never the copy
of a video somebody is still to sing to (``show_night.queued_videos``); SHOW_VIDEO_DOWNLOADS
off (``0``) turns the fallback off, and blocked videos are then simply not playable.

``stage`` puts the two together for a search's results: whether a video would play at once,
needs a copy first, or cannot play here at all.
"""

import json
import logging
import os
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import Any

import yt_dlp

from backend import config, server_settings
from backend.services import youtube_health, youtube_pace
from backend.services.downloader import (
    YOUTUBE_CLIENT_PROFILES,
    refuse_unsuitable,
    use_youtube_clients,
)
from backend.services.media_links import UnusableLink

logger = logging.getLogger("karaoke_backend")

VIDEOS_DIR_NAME = "show_videos"
DEFAULT_CACHE_GB = 3.0
MAX_HEIGHT = 720
# What a job's cancel event is registered under, so a host update waits for a running fetch
CANCEL_SUFFIX = "_show_video"
OEMBED_URL = (
    "https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3D{}"
)
OEMBED_TIMEOUT_SEC = 6.0
# A video's embedding rarely changes; an answer that could not be had is asked again soon
EMBED_KNOWN_TTL_SEC = 3600.0
EMBED_UNKNOWN_TTL_SEC = 60.0
EMBED_CACHE_ENTRIES = 512
FAILED_KEPT = 256
# How long one failed fetch counts against a video in a search (``stage``). A download that
# failed once is often a hiccup; marked "cannot play here" for as long as the server runs,
# a popular video was lost to the host's list and to every guest for days
FAILED_COUNTS_SEC = 10 * 60.0
# A download that has sent nothing for this long is dropped by yt-dlp, which then tries the
# next client; one still running after FETCH_MAX_SEC is cut. A copy is a few minutes of
# 720p and takes about a minute: a download past these is hung or crawling, and the singer
# it is for is better served by "Pick another video" than by a bar that never fills
SOCKET_TIMEOUT_SEC = 20
FETCH_MAX_SEC = 300.0
FETCH_SLOW_DETAIL = (
    "That video took too long to download. Try again, or pick another upload of the song."
)
# H.264 with AAC where YouTube has them (every browser plays that), else the best picture up
# to the height limit, else whatever there is
VIDEO_FORMAT = (
    f"bv*[vcodec^=avc1][height<={MAX_HEIGHT}]+ba[acodec^=mp4a]/"
    f"bv*[height<={MAX_HEIGHT}]+ba/b[height<={MAX_HEIGHT}]/b"
)
# The song downloader's YouTube clients, yt-dlp's own choice first (it is offered the
# separate picture and sound streams, so 720p; the fixed clients after it give 360p)
CLIENT_PROFILES = YOUTUBE_CLIENT_PROFILES
FETCH_FAILED_DETAIL = "That video could not be downloaded. Pick another upload of the song."

_lock = threading.RLock()
# video id -> {"status": "fetching" | "failed", "progress": 0..100, "error": str | None}
_jobs: dict[str, dict[str, Any]] = {}
# One fetch at a time: each is a download and an FFmpeg remux. The ones waiting for their
# turn (only jobs that are really waiting: a fetch that was claimed and never ran must not
# hold the line up), and the one whose turn it is. Whose turn comes next is decided when a
# turn ends (``_next_up``), not when the fetch was asked for
_turns = threading.Condition()
_line: list[str] = []
# Holds the one video being fetched now, or nothing
_at_work: list[str] = []
# video id -> (asked at, what YouTube said: see listing)
_embeddable: dict[str, tuple[float, dict[str, Any]]] = {}


def downloads_enabled() -> bool:
    """SHOW_VIDEO_DOWNLOADS: on unless set to 0, false, off or no."""
    value = (server_settings.env("SHOW_VIDEO_DOWNLOADS", "1") or "").strip().lower()
    return value not in ("0", "false", "off", "no")


def cache_limit_bytes() -> int:
    """SHOW_VIDEO_CACHE_GB in bytes; 0 means no limit."""
    raw = server_settings.env("SHOW_VIDEO_CACHE_GB", str(DEFAULT_CACHE_GB))
    try:
        gigabytes = float((raw or "").strip())
    except ValueError:
        gigabytes = DEFAULT_CACHE_GB
    return max(0, int(gigabytes * 1024**3))


def capability() -> dict[str, Any]:
    """What the host screen needs to know about this server."""
    return {"video_downloads": downloads_enabled()}


def videos_dir() -> Path:
    """The folder of kept copies, read on each call (tests give every test its own data folder)."""
    path = Path(config.DATA_DIR) / VIDEOS_DIR_NAME
    path.mkdir(parents=True, exist_ok=True)
    return path


def video_file(video_id: str) -> Path:
    return videos_dir() / f"{video_id}.mp4"


def has_copy(video_id: str) -> bool:
    try:
        return video_file(video_id).stat().st_size > 0
    except OSError:
        return False


def touch(video_id: str) -> None:
    """Marks a copy as just used, so it is the last one the size limit removes."""
    try:
        os.utime(video_file(video_id))
    except OSError:
        pass


def _oembed(video_id: str) -> tuple[int | None, dict[str, Any]]:
    """YouTube's oEmbed answer for the video: its HTTP status (None when it cannot be asked)
    and, for a video that can be embedded, what it says of it (``title``, ``author_name``)."""
    request = urllib.request.Request(
        OEMBED_URL.format(video_id), headers={"User-Agent": "Mozilla/5.0"}
    )
    try:
        with urllib.request.urlopen(request, timeout=OEMBED_TIMEOUT_SEC) as response:
            code = int(response.status)
            try:
                data = json.loads(response.read().decode("utf-8", "replace"))
            except ValueError:
                data = {}
            return code, data if isinstance(data, dict) else {}
    except urllib.error.HTTPError as exc:
        return int(exc.code), {}
    except (OSError, ValueError) as exc:
        logger.info(f"Could not ask YouTube whether {video_id} can be embedded: {exc}")
        return None, {}


def _text(value: Any) -> str | None:
    text = value.strip() if isinstance(value, str) else ""
    return text[:300] or None


def listing(video_id: str) -> dict[str, Any]:
    """What YouTube says of the video: ``embeddable`` (True, False when the uploader turned
    embedding off, None when YouTube could not be asked or does not know the video), and its
    ``title`` and ``channel`` when it gave them (it gives neither for a video it will not
    embed). Remembered: an hour for an answer, a minute for none."""
    now = time.monotonic()
    with _lock:
        cached = _embeddable.get(video_id)
        if cached:
            asked_at, answer = cached
            known = answer["embeddable"] is not None
            if now - asked_at < (EMBED_KNOWN_TTL_SEC if known else EMBED_UNKNOWN_TTL_SEC):
                return dict(answer)
    code, data = _oembed(video_id)
    answer = {
        "embeddable": True if code == 200 else False if code in (401, 403) else None,
        "title": _text(data.get("title")),
        "channel": _text(data.get("author_name")),
    }
    with _lock:
        if len(_embeddable) >= EMBED_CACHE_ENTRIES:
            _embeddable.pop(next(iter(_embeddable)))
        _embeddable[video_id] = (now, answer)
    return dict(answer)


def embeddable(video_id: str) -> bool | None:
    """Whether YouTube's embedded player will play the video (see ``listing``)."""
    return listing(video_id)["embeddable"]


def channel_said(video_id: str) -> str:
    """The video's channel as YouTube named it when it was last asked about the video, or
    "". Nothing is asked here: it only reads what ``listing`` remembered, and YouTube names
    no channel for a video it will not embed."""
    with _lock:
        cached = _embeddable.get(video_id)
    return (cached[1].get("channel") or "") if cached else ""


def stage(video_id: str) -> str | None:
    """How the video would reach the stage, for a search to say before it is picked:
    ``"embed"`` (YouTube's player plays it), ``"copied"`` (it does not, and the server has a
    copy), ``"copy"`` (it does not, and a copy has to be fetched first), ``"never"`` (it does
    not, and this server keeps no copies or could not fetch this one within the last
    ``FAILED_COUNTS_SEC``), None when YouTube could not be asked. A video with a copy is not
    asked about."""
    if has_copy(video_id):
        return "copied"
    embeds = embeddable(video_id)
    if embeds is None:
        return None
    if embeds:
        return "embed"
    if not downloads_enabled():
        return "never"
    with _lock:
        job = _jobs.get(video_id) or {}
        failed = (
            job.get("status") == "failed"
            and time.time() - float(job.get("at") or 0.0) < FAILED_COUNTS_SEC
        )
    return "never" if failed else "copy"


def known_unplayable(video_id: str) -> bool:
    """Whether the video is known not to play here (``stage`` would say ``"never"``), from
    what is remembered alone: nothing is asked of YouTube, so it can be asked while a guest
    signs up. A video nothing is remembered of is not known to be unplayable."""
    if has_copy(video_id):
        return False
    with _lock:
        cached = _embeddable.get(video_id)
    if not cached or cached[1].get("embeddable") is not False:
        return False
    return stage(video_id) == "never"


def file_url(video_id: str) -> str:
    return f"/api/show/videos/{video_id}/file"


def status(video_id: str, *, check_embed: bool = True) -> dict[str, Any]:
    """What the host screen shows for a queued video: whether it can be embedded, where its
    copy stands (``none``, ``fetching``, ``ready`` or ``failed``), and what this studio
    remembers of it (``here``, see ``show_video_memory.known``; None when that is nothing)."""
    with _lock:
        job = dict(_jobs.get(video_id) or {})
    ready = has_copy(video_id)
    if ready:
        state, progress, error = "ready", 100, None
    elif job:
        state, progress, error = job["status"], job.get("progress", 0), job.get("error")
    else:
        state, progress, error = "none", 0, None
    said = listing(video_id) if check_embed else {}
    # At call time, like the night's module in ``evict``
    from backend.services import show_video_memory

    return {
        "video_id": video_id,
        "embeddable": said.get("embeddable"),
        "title": said.get("title"),
        "channel": said.get("channel"),
        "status": state,
        "progress": progress,
        "url": file_url(video_id) if ready else None,
        "error": error,
        "downloads": downloads_enabled(),
        # YouTube has refused copy after copy (``youtube_health``): the host screen says so
        # once, in place of "pick another upload" for each singer in turn
        "copies_failing": youtube_health.is_failing("video"),
        "here": show_video_memory.known([video_id]).get(video_id),
    }


def claim_fetch(video_id: str) -> bool:
    """Marks the video as being fetched. False when it has a copy or a fetch already runs, so
    two requests for one video start one download."""
    with _lock:
        if has_copy(video_id):
            return False
        if (_jobs.get(video_id) or {}).get("status") == "fetching":
            return False
        _jobs[video_id] = {"status": "fetching", "progress": 0, "error": None}
        return True


class TookTooLong(Exception):
    """A download was still running after FETCH_MAX_SEC."""


def _next_up() -> str | None:
    """The waiting fetch whose turn is next: the video a singer needs soonest (the one on
    stage, then the line as it stands, ``show_night.videos_by_need``), else the one asked
    for first, such as a host's preview. Call with ``_turns`` held."""
    if not _line:
        return None
    try:
        # At call time: the night's module reaches the library, which this one must not need
        from backend.services import show_night

        needed = show_night.videos_by_need()
    except Exception:
        logger.exception("Could not read which show videos are needed first")
        needed = []
    return next((video for video in needed if video in _line), _line[0])


def _take_turn(video_id: str) -> None:
    """Waits until it is this fetch's turn."""
    with _turns:
        if video_id not in _line:
            _line.append(video_id)
        while _at_work or _next_up() != video_id:
            # Woken when a turn ends; the timeout only covers a line that changed meanwhile
            _turns.wait(timeout=5.0)
        _line.remove(video_id)
        _at_work.append(video_id)


def _end_turn(video_id: str) -> None:
    with _turns:
        if video_id in _line:
            _line.remove(video_id)
        if video_id in _at_work:
            _at_work.remove(video_id)
        _turns.notify_all()


def _set_progress(video_id: str, percent: float) -> None:
    with _lock:
        job = _jobs.get(video_id)
        if job and job.get("status") == "fetching":
            job["progress"] = max(job.get("progress", 0), min(99, int(percent)))


def _remove_partials(video_id: str) -> None:
    for leftover in videos_dir().glob(f"{video_id}.fetch.*"):
        leftover.unlink(missing_ok=True)


def download_video(video_id: str, on_progress: Callable[[float], None]) -> Path:
    """Downloads the video as an MP4 and returns the finished file, which the caller moves
    into place. Raises UnusableLink for a live stream or a recording over the length limit,
    RuntimeError when no YouTube client could download it."""
    folder = videos_dir()
    target = folder / f"{video_id}.fetch.mp4"
    began = time.monotonic()

    def hook(event: dict[str, Any]) -> None:
        if time.monotonic() - began > FETCH_MAX_SEC:
            raise TookTooLong(video_id)
        total = event.get("total_bytes") or event.get("total_bytes_estimate")
        if event.get("status") == "downloading" and total:
            on_progress(100.0 * float(event.get("downloaded_bytes") or 0) / float(total))

    options: dict[str, Any] = {
        "format": VIDEO_FORMAT,
        "merge_output_format": "mp4",
        "outtmpl": str(folder / f"{video_id}.fetch.%(ext)s"),
        "postprocessors": [{"key": "FFmpegVideoRemuxer", "preferedformat": "mp4"}],
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        # Checked on the metadata, before anything downloads
        "match_filter": refuse_unsuitable,
        "progress_hooks": [hook],
        # A connection that goes quiet is given up on, and not tried ten times over
        "socket_timeout": SOCKET_TIMEOUT_SEC,
        "retries": 2,
        "fragment_retries": 2,
    }
    errors: list[str] = []
    youtube_pace.wait_turn()
    for clients in CLIENT_PROFILES:
        use_youtube_clients(options, clients)
        try:
            with yt_dlp.YoutubeDL(options) as ydl:
                ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=True)
        except (UnusableLink, TookTooLong):
            _remove_partials(video_id)
            raise
        except Exception as exc:
            if time.monotonic() - began > FETCH_MAX_SEC:
                # Out of time between clients too: the next one would start from nothing
                _remove_partials(video_id)
                raise TookTooLong(video_id) from exc
            errors.append(f"{clients or 'default clients'}: {exc}")
            _remove_partials(video_id)
            if youtube_pace.refused(exc):
                # The address is turned away, not this client: the others meet the same
                youtube_pace.note_refused()
                break
            continue
        if target.is_file() and target.stat().st_size > 0:
            youtube_health.worked("video")
            youtube_pace.note_worked()
            return target
        errors.append(f"{clients or 'default clients'}: no MP4 was written")
        _remove_partials(video_id)
    youtube_health.failed("video", video_id, "; ".join(errors))
    raise RuntimeError(f"Could not download {video_id}: {'; '.join(errors)}")


def evict(keep: str | None = None) -> list[str]:
    """Removes the least recently used copies until the folder is within its size limit.
    ``keep`` (the copy just fetched) is never removed, nor is the copy of a video somebody
    is still to sing to: a host who watches a few videos before picking one fetches copies
    too, and those must not push out the ones a night is waiting for. The folder stays over
    its limit rather than lose one of those. Returns the video ids removed."""
    limit = cache_limit_bytes()
    if limit <= 0:
        return []
    # At call time: the night's module reaches the library, which this one must not need
    from backend.services import show_night

    held = show_night.queued_videos()
    files = []
    for path in videos_dir().glob("*.mp4"):
        if path.name.endswith(".fetch.mp4"):
            continue
        try:
            stat = path.stat()
        except OSError:
            continue
        files.append((stat.st_mtime, stat.st_size, path))
    total = sum(size for _, size, _ in files)
    removed: list[str] = []
    for _, size, path in sorted(files, key=lambda item: item[0]):
        if total <= limit:
            break
        if path.stem == keep or path.stem in held:
            continue
        path.unlink(missing_ok=True)
        total -= size
        removed.append(path.stem)
    if removed:
        logger.info(f"Removed {len(removed)} show video(s) to stay within the size limit")
    return removed


def _note_failed(video_id: str, error: str) -> None:
    """Remembers why a fetch failed, for the host screen to show. Only the newest
    FAILED_KEPT are kept: a failure is remembered until the video is fetched again, and
    most never are."""
    with _lock:
        _jobs.pop(video_id, None)
        failed = [vid for vid, job in _jobs.items() if job.get("status") == "failed"]
        for oldest in failed[: max(0, len(failed) - FAILED_KEPT + 1)]:
            del _jobs[oldest]
        _jobs[video_id] = {"status": "failed", "progress": 0, "error": error, "at": time.time()}


def run_fetch(video_id: str) -> None:
    """The background job behind ``POST /api/show/videos/{id}/fetch``: downloads the video,
    moves it into place and trims the folder. The route claimed the fetch and registered its
    cancel event; this releases both."""
    import backend.main as main_mod
    from backend.background_jobs import release_cancel_event

    key = f"{video_id}{CANCEL_SUFFIX}"
    event = main_mod.active_cancellations.get(key)
    try:
        _take_turn(video_id)
        if not has_copy(video_id):
            finished = download_video(video_id, lambda pct: _set_progress(video_id, pct))
            os.replace(finished, video_file(video_id))
            evict(keep=video_id)
        with _lock:
            _jobs.pop(video_id, None)
    except UnusableLink as exc:
        _note_failed(video_id, str(exc))
    except TookTooLong:
        logger.warning(f"Fetching show video {video_id} was cut after {FETCH_MAX_SEC:.0f} s")
        youtube_health.failed("video", video_id, "the download took too long")
        _note_failed(video_id, FETCH_SLOW_DETAIL)
    except Exception:
        logger.exception(f"Fetching show video {video_id} failed")
        _note_failed(video_id, FETCH_FAILED_DETAIL)
    finally:
        _end_turn(video_id)
        _remove_partials(video_id)
        if event is not None:
            release_cancel_event(main_mod.active_cancellations, key, event)


def reset() -> None:
    """Forgets jobs and embed answers (between tests)."""
    with _lock:
        _jobs.clear()
        _embeddable.clear()
    with _turns:
        _line.clear()
        _at_work.clear()
        _turns.notify_all()
