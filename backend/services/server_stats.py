"""The owner's numbers: what this server holds, what it has made and what that took.

The Server stats page (``GET /api/admin/stats``) is for whoever runs the server. It answers
four questions the studio otherwise leaves to the logs:

- **What is in the library** (read from the library as it is now): how many songs, how much
  music, how they were made, where they came from and who made them.
- **What the server has been doing** (read from ``services/activity_log``): songs made and
  songs that failed, day by day, why they failed (by cause, ``services/failure_causes``),
  whose they were and at which step, which ready songs fell back to Fast stems, basic
  timing or lyrics written by ear, how long a song takes, videos exported.
  ``job_ended`` writes these down, called by ``background_jobs.run_job`` when a job ends,
  and sends the owner a line when a song failed for a reason that is the server's to look
  at (``services/alerts``), at most one per cause an hour.
- **What the cloud ran** (``cloud_job``, called by ``services/modal_jobs``): how long the
  cloud GPU and the cloud render machines worked, which is what a cloud bill counts.
- **Where the disk went**: the data folder by what is in it, and what is free.

It also carries the shows of every room (``services/show_stats``), which a venue sees for
its own room from the host screen, and whether YouTube still answers this server
(``services/youtube_health``): which yt-dlp is installed, how old it is, and how the
searches and downloads since the server started have ended.

Days are the asker's: the page says how far its clock is from UTC (``tz_minutes``).
"""

from __future__ import annotations

import datetime
import logging
import os
import shutil
import statistics
import threading
import time
from pathlib import Path
from typing import Any

from backend import config
from backend.background_jobs import BUSY_PIPELINE_STATES, PROCESS_STARTED_AT_MS
from backend.services import (
    activity_log,
    alerts,
    client_reports,
    cloud_app,
    cloud_ceiling,
    failure_causes,
    owner_watch,
    show_stats,
    youtube_health,
)
from backend.services.media_links import SITES, link_site
from backend.services.separation_presets import PRESET_IDS

logger = logging.getLogger("karaoke_backend")

# How many days the day-by-day list goes back, today included
DAYS_LISTED = 30
TOP = 10
# The data folder is measured at most this often: it is a walk over every file
DISK_FRESH_SEC = 60.0

# One alert per cause of failed songs in this long
FAILED_SONG_ALERT_EVERY_SEC = 3600.0

# The jobs run_job starts, by the function's name: what is written down for each
_INTAKES = {"run_pipeline": "link", "run_local_pipeline": "upload"}
_RENDER = "run_render_job"
_OTHER_JOBS = {
    "run_reseparation": ("stems", "separation_job"),
    "run_realignment": ("lyrics", "sync_job"),
    "run_vocal_split": ("vocal split", "vocal_split_job"),
    "run_song_loop": ("song loop", "song_loop_job"),
}

# The data folder's own folders and files, as the page names them; anything else is "Other"
_FOLDERS = (
    ("stems", "Stems"),
    ("downloads", "Downloaded audio"),
    ("output", "Mixes and videos"),
    ("show_videos", "Copies of karaoke videos"),
    ("alignment_cache", "Lyric timing cache"),
    ("backgrounds", "Uploaded backgrounds"),
    ("snapshots", "Library snapshots"),
    ("bin", "Deleted songs (the bin)"),
)


# --- Writing down what jobs did ---------------------------------------------------------------


def job_ended(name: str, args: tuple[Any, ...], seconds: float) -> None:
    """A background job ended: writes down what it was and how it went, read from the song
    it worked on. Never raises."""
    try:
        _job_ended(name, args, seconds)
    except Exception:
        logger.debug(f"Could not write down how the job {name} ended", exc_info=True)


def _job_ended(name: str, args: tuple[Any, ...], seconds: float) -> None:
    from backend.project_store import PROJECTS_LOCK, find_project

    if not args or not isinstance(args[0], str):
        return
    project_id = args[0]
    if name not in _INTAKES and name != _RENDER and name not in _OTHER_JOBS:
        return
    with PROJECTS_LOCK:
        found = find_project(project_id)
        proj = dict(found) if found else {}
    if name in _INTAKES:
        status = proj.get("status")
        if status == "album" or status in BUSY_PIPELINE_STATES:
            # An album rests until its songs are picked; a busy song belongs to a newer job
            return
        outcome = {"ready": "ready", "error": "failed"}.get(str(status), "cancelled")
        separation = proj.get("separation") if isinstance(proj.get("separation"), dict) else {}
        failed = outcome == "failed"
        activity_log.record(
            "song",
            id=project_id,
            outcome=outcome,
            sec=seconds,
            via="album" if proj.get("album_track") else _INTAKES[name],
            # Whose song it was and what it is called, so a failure names somebody to tell
            title=proj.get("title"),
            artist=proj.get("artist"),
            by=_maker(proj),
            preset=separation.get("preset") if outcome == "ready" else None,
            length=proj.get("duration") if outcome == "ready" else None,
            reason=proj.get("error") if failed else None,
            step=proj.get("failed_step") if failed else None,
            cause=failure_causes.classify(proj.get("error")) if failed else None,
            # A song that is ready but came out with less than was asked for
            **(_fallbacks(proj) if outcome == "ready" else {}),
        )
        if failed:
            _tell_owner_a_song_failed(proj)
    elif name == _RENDER:
        status = proj.get("render_status")
        outcome = {"completed": "done", "error": "failed"}.get(str(status), "cancelled")
        activity_log.record(
            "render",
            id=project_id,
            outcome=outcome,
            sec=seconds,
            reason=proj.get("render_error") if outcome == "failed" else None,
        )
    else:
        what, field = _OTHER_JOBS[name]
        job = proj.get(field) if isinstance(proj.get(field), dict) else {}
        outcome = {"done": "done", "error": "failed"}.get(str(job.get("status")), "cancelled")
        activity_log.record("job", id=project_id, what=what, outcome=outcome, sec=seconds)


def failed_song_line(proj: dict[str, Any]) -> str:
    """The one line the owner is sent for a failed song: whose it was, what it is called,
    where it stopped, the cause and the step's own words."""
    cause = failure_causes.cause(failure_causes.classify(proj.get("error")))
    title = " ".join(str(proj.get("title") or "").split())
    step = failure_causes.step_words(proj.get("failed_step"))
    error = " ".join(str(proj.get("error") or "").split())
    line = f"{_maker(proj)}'s song"
    if title:
        line += f" “{title}”"
    line += f" failed while {step}." if step else " failed."
    line += f" {cause.words}."
    return f"{line} {error}" if error else line


def _tell_owner_a_song_failed(proj: dict[str, Any]) -> None:
    """Sends the owner a line about a failed song, at most one per cause in
    FAILED_SONG_ALERT_EVERY_SEC: twenty songs that fail for one reason are one problem. A
    refusal the person at the screen caused (a live stream, a private video, a recording
    too long) and a song the restart cut off send none (``failure_causes``)."""
    cause = failure_causes.cause(failure_causes.classify(proj.get("error")))
    if not cause.tells_owner:
        return
    alerts.send(
        failed_song_line(proj),
        key=f"song-failed-{cause.id}",
        every_sec=FAILED_SONG_ALERT_EVERY_SEC,
    )


def _maker(proj: dict[str, Any]) -> str:
    return " ".join(str(proj.get("created_by") or "").split()) or "Friend"


# What a ready song can have come out with less of, by the event field that says so
FALLBACKS = ("fast_stems", "basic_timing", "by_ear")


def _fallbacks(proj: dict[str, Any]) -> dict[str, bool]:
    """The ways a ready song fell short of what was asked for, each present only when true:
    ``fast_stems`` (Balanced or Best was asked for and Fast ran), ``basic_timing`` (the
    neural timing could not run, so the lines were timed by the sound's loudness alone) and
    ``by_ear`` (no lyrics were found, so they were written from what was heard)."""
    found: dict[str, bool] = {}
    separation = proj.get("separation") if isinstance(proj.get("separation"), dict) else {}
    wanted, ran = separation.get("requested"), separation.get("preset")
    if ran == "fast" and wanted in PRESET_IDS and wanted != "fast":
        found["fast_stems"] = True
    report = proj.get("sync_report") if isinstance(proj.get("sync_report"), dict) else {}
    if report.get("engine") == "dsp" and report.get("fallback_reason"):
        found["basic_timing"] = True
    if proj.get("lyric_source") == "heard":
        found["by_ear"] = True
    return found


def cloud_job(what: str, seconds: float, ok: bool) -> None:
    """A cloud machine ran one of the deployed functions (``separate``, ``render``,
    ``song_loop``) for this long, from when it started the job to when it let go of it.
    Never raises."""
    activity_log.record("cloud", what=what, sec=seconds, ok=bool(ok))
    cloud_ceiling.ran(seconds)


# --- The library ------------------------------------------------------------------------------


def _number(value: Any) -> float:
    return float(value) if isinstance(value, int | float) and not isinstance(value, bool) else 0.0


def _ranked(counts: dict[str, int], name: str) -> list[dict[str, Any]]:
    rows = sorted(counts.items(), key=lambda item: (-item[1], item[0].casefold()))
    return [{name: key, "songs": count} for key, count in rows]


def _library(now: float) -> dict[str, Any]:
    import backend.main as main_mod
    from backend.project_store import PROJECTS_LOCK

    with PROJECTS_LOCK:
        songs = [dict(proj) for proj in main_mod.projects.values() if isinstance(proj, dict)]
    site_names = {site["id"]: site["name"] for site in SITES}
    ready = [proj for proj in songs if proj.get("status") == "ready"]
    presets: dict[str, int] = {}
    sites: dict[str, int] = {}
    makers: dict[str, int] = {}
    for proj in ready:
        separation = proj.get("separation") if isinstance(proj.get("separation"), dict) else {}
        preset = separation.get("preset")
        preset = preset if preset in PRESET_IDS else "other"
        presets[preset] = presets.get(preset, 0) + 1
        site = link_site(proj.get("url"))
        where = site_names.get(site or "", "") or (
            "An album" if proj.get("album_track") else "An uploaded file"
        )
        sites[where] = sites.get(where, 0) + 1
        maker = _maker(proj)
        makers[maker] = makers.get(maker, 0) + 1

    def added_within(days: int) -> int:
        since = now - days * 86400
        return sum(1 for proj in ready if _number(proj.get("created_at")) >= since)

    return {
        "songs": len(ready),
        "making": sum(1 for proj in songs if proj.get("status") in BUSY_PIPELINE_STATES),
        "failed": sum(1 for proj in songs if proj.get("status") == "error"),
        "albums": sum(1 for proj in songs if proj.get("status") == "album"),
        "music_seconds": round(sum(_number(proj.get("duration")) for proj in ready)),
        "added_7_days": added_within(7),
        "added_30_days": added_within(30),
        "with_video": sum(1 for proj in ready if proj.get("video_url")),
        "favourites": sum(1 for proj in ready if proj.get("favorited_by")),
        "by_preset": [
            {"preset": preset, "songs": presets[preset]}
            for preset in (*PRESET_IDS, "other")
            if presets.get(preset)
        ],
        "by_source": _ranked(sites, "source"),
        "makers": _ranked(makers, "name")[:TOP],
        "maker_count": len(makers),
    }


# --- What the server has been doing --------------------------------------------------------


def _day_of(when: float, tz_minutes: int) -> datetime.date:
    return datetime.datetime.fromtimestamp(when + tz_minutes * 60, datetime.UTC).date()


def _counts(events: list[dict[str, Any]]) -> dict[str, Any]:
    """What a stretch of events adds up to."""
    made = [e for e in events if e["k"] == "song" and e.get("outcome") == "ready"]
    took = [_number(e.get("sec")) for e in made if _number(e.get("sec")) > 0]
    other: dict[str, int] = {}
    for event in events:
        if event["k"] == "job" and event.get("outcome") == "done":
            what = str(event.get("what") or "")
            other[what] = other.get(what, 0) + 1
    return {
        "songs": len(made),
        "songs_failed": sum(1 for e in events if e["k"] == "song" and e.get("outcome") == "failed"),
        "songs_cancelled": sum(
            1 for e in events if e["k"] == "song" and e.get("outcome") == "cancelled"
        ),
        "music_seconds": round(sum(_number(e.get("length")) for e in made)),
        # The middle one: a song that waited an hour behind others does not move it
        "song_seconds": round(statistics.median(took)) if took else None,
        "videos": sum(1 for e in events if e["k"] == "render" and e.get("outcome") == "done"),
        "videos_failed": sum(
            1 for e in events if e["k"] == "render" and e.get("outcome") == "failed"
        ),
        "other_jobs": [{"what": what, "done": count} for what, count in sorted(other.items())],
    }


def _cause_of(event: dict[str, Any]) -> failure_causes.Cause:
    """Why a failed song failed. An event from before causes were kept is read by its text."""
    known = event.get("cause")
    return failure_causes.cause(
        known if isinstance(known, str) else failure_causes.classify(event.get("reason"))
    )


def _failures(events: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Why songs failed, by cause, the commonest first, each with when it last did. A
    hundred videos YouTube refused are one row, not a hundred error texts."""
    causes: dict[str, dict[str, Any]] = {}
    for event in events:
        if event["k"] != "song" or event.get("outcome") != "failed":
            continue
        cause = _cause_of(event)
        row = causes.setdefault(
            cause.id, {"cause": cause.id, "reason": cause.words, "count": 0, "last": 0}
        )
        row["count"] += 1
        row["last"] = max(row["last"], event["t"])
    return sorted(causes.values(), key=lambda row: (-row["count"], -row["last"]))[:TOP]


def _text(event: dict[str, Any], name: str) -> str:
    value = event.get(name)
    return value if isinstance(value, str) else ""


def _failed_songs(events: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The songs that failed, the newest first: whose, what it was called, the step it
    failed at, the cause and the step's own words. A song its maker deleted afterwards is
    still here: the event was written when it failed."""
    failed = [e for e in events if e["k"] == "song" and e.get("outcome") == "failed"]
    rows = []
    for event in sorted(failed, key=lambda event: -event["t"])[:TOP]:
        cause = _cause_of(event)
        rows.append(
            {
                "at": event["t"],
                "title": _text(event, "title"),
                "artist": _text(event, "artist"),
                "by": _text(event, "by"),
                "step": failure_causes.step_words(event.get("step")),
                "cause": cause.id,
                "reason": cause.words,
                "error": _text(event, "reason"),
            }
        )
    return rows


def _fell_back(events: list[dict[str, Any]]) -> dict[str, Any]:
    """The ready songs that came out with less than was asked for: how many of each kind,
    and the newest of them by name."""
    short = [
        e
        for e in events
        if e["k"] == "song"
        and e.get("outcome") == "ready"
        and any(e.get(kind) is True for kind in FALLBACKS)
    ]
    return {
        **{kind: sum(1 for e in short if e.get(kind) is True) for kind in FALLBACKS},
        "songs": [
            {
                "at": event["t"],
                "title": _text(event, "title"),
                "artist": _text(event, "artist"),
                "by": _text(event, "by"),
                **{kind: event.get(kind) is True for kind in FALLBACKS},
            }
            for event in sorted(short, key=lambda event: -event["t"])[:TOP]
        ],
    }


def _cloud(events: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """How long each deployed function ran, the longest first."""
    runs: dict[str, dict[str, Any]] = {}
    for event in events:
        if event["k"] != "cloud":
            continue
        what = str(event.get("what") or "")
        row = runs.setdefault(what, {"what": what, "runs": 0, "seconds": 0.0})
        row["runs"] += 1
        row["seconds"] += _number(event.get("sec"))
    rows = sorted(runs.values(), key=lambda row: (-row["seconds"], row["what"]))
    return [{**row, "seconds": round(row["seconds"])} for row in rows]


def _activity(now: float, tz_minutes: int) -> dict[str, Any]:
    events = activity_log.events(("song", "render", "job", "cloud"))
    today = _day_of(now, tz_minutes)
    first_day = today - datetime.timedelta(days=DAYS_LISTED - 1)
    days = {
        first_day + datetime.timedelta(days=n): {"songs": 0, "failed": 0, "videos": 0}
        for n in range(DAYS_LISTED)
    }
    recent = []
    for event in events:
        day = days.get(_day_of(event["t"], tz_minutes))
        if day is None:
            continue
        recent.append(event)
        if event["k"] == "song" and event.get("outcome") == "ready":
            day["songs"] += 1
        elif event["k"] == "song" and event.get("outcome") == "failed":
            day["failed"] += 1
        elif event["k"] == "render" and event.get("outcome") == "done":
            day["videos"] += 1
    return {
        "since": events[0]["t"] if events else None,
        "days": [{"day": day.isoformat(), **counts} for day, counts in days.items()],
        "last_30_days": _counts(recent),
        "all": _counts(events),
        "failures": _failures(recent),
        "failed_songs": _failed_songs(recent),
        "fell_back": _fell_back(recent),
        "cloud_last_30_days": _cloud(recent),
        "cloud_all": _cloud(events),
    }


# --- The disk ---------------------------------------------------------------------------------

_disk_lock = threading.Lock()
# What was last measured, by data folder (tests give every case one of its own)
_measured: dict[str, tuple[float, dict[str, Any]]] = {}


def _size_of(path: Path) -> tuple[int, int]:
    """The bytes and the number of files under a path (a file's own for a file). A file that
    goes away while it is counted, or cannot be read, counts as nothing."""
    try:
        if not path.is_dir():
            return path.stat().st_size, 1
    except OSError:
        return 0, 0
    total = files = 0
    stack = [path]
    while stack:
        try:
            with os.scandir(stack.pop()) as entries:
                for entry in entries:
                    try:
                        if entry.is_dir(follow_symlinks=False):
                            stack.append(Path(entry.path))
                        elif entry.is_file(follow_symlinks=False):
                            total += entry.stat(follow_symlinks=False).st_size
                            files += 1
                    except OSError:
                        continue
        except OSError:
            continue
    return total, files


def _disk(now: float) -> dict[str, Any]:
    data_dir = Path(config.DATA_DIR)
    key = str(data_dir)
    with _disk_lock:
        kept = _measured.get(key)
        if kept and now - kept[0] < DISK_FRESH_SEC:
            return kept[1]
        labels = dict(_FOLDERS)
        sizes: dict[str, tuple[int, int]] = {}
        other = [0, 0]
        try:
            children = sorted(data_dir.iterdir())
        except OSError:
            children = []
        for child in children:
            size, files = _size_of(child)
            if child.name in labels:
                sizes[child.name] = (size, files)
            else:
                other[0] += size
                other[1] += files
        folders = [
            {"id": name, "name": label, "bytes": sizes[name][0], "files": sizes[name][1]}
            for name, label in _FOLDERS
            if name in sizes
        ]
        if other[1]:
            folders.append(
                {"id": "other", "name": "Everything else", "bytes": other[0], "files": other[1]}
            )
        folders.sort(key=lambda folder: -folder["bytes"])
        try:
            usage = shutil.disk_usage(data_dir)
            total, free = usage.total, usage.free
        except OSError:
            total = free = None
        disk = {
            "used_by_studio": sum(folder["bytes"] for folder in folders),
            "folders": folders,
            "disk_total": total,
            "disk_free": free,
            # Below this much free, the server takes no new songs (DISK_MIN_FREE_MB)
            "min_free": max(0, int(config.DISK_MIN_FREE_MB)) * 1024 * 1024,
            "measured_at": int(now),
        }
        _measured[key] = (now, disk)
        return disk


def forget_disk() -> None:
    """Forgets what was measured (tests measure a folder they have just changed)."""
    with _disk_lock:
        _measured.clear()


# --- The page ---------------------------------------------------------------------------------


def summary(tz_minutes: int = 0, now: float | None = None) -> dict[str, Any]:
    """Everything the Server stats page shows: ``server`` (the version and since when it has
    been running), ``library``, ``activity`` (day by day for DAYS_LISTED days, the last 30
    days and everything counted, why songs failed and whose they were, which ready songs
    came out with less than was asked for, what the cloud ran), ``disk``,
    ``shows`` (every room's, over 30 nights, with the rooms themselves), ``youtube``
    (see ``youtube_health.summary``), ``watch`` (whether alerts are on and when the daily
    check last ran: ``owner_watch.summary``) ``cloud_app`` (the version of the cloud
    app this server expects beside the one that last answered: ``cloud_app.state``) and
    ``cloud_limit`` (the daily ceiling on cloud time and how much of it the last 24 hours
    used: ``cloud_ceiling.state``)."""
    now = time.time() if now is None else now
    tz_minutes = max(-show_stats.TZ_MAX_MINUTES, min(show_stats.TZ_MAX_MINUTES, int(tz_minutes)))
    return {
        "server": {
            "version": config.APP_VERSION,
            "started_at": PROCESS_STARTED_AT_MS // 1000,
            "now": int(now),
        },
        "library": _library(now),
        "activity": _activity(now, tz_minutes),
        "disk": _disk(now),
        "shows": {
            **show_stats.summary(None, days=30, tz_minutes=tz_minutes, now=now),
            "rooms": show_stats.rooms(),
        },
        "youtube": youtube_health.summary(now),
        "watch": owner_watch.summary(),
        "cloud_app": cloud_app.state(),
        "cloud_limit": cloud_ceiling.state(now),
        "reports": client_reports.summary(),
    }
