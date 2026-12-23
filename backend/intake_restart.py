"""Starts again the songs a server restart cut off while they were being made.

An update, a crash or a reboot stops every intake that was running; at startup
``settle_orphaned_intake`` marks each one failed with ``INTERRUPTED_BY_RESTART`` and the time
it did so (``interrupted_at``). Before this, the person who added the song found "The server
restarted while this song was being made" and had to press Try again; now the new process
starts it again itself, the way Try again does (``POST /api/process`` with ``retry``, so the
song keeps its owner, its stem quality and any lyrics pasted for it), and the song's screen
goes on from queued.

A song made from an uploaded file starts again from the file the server kept, as its own
Try again does (``uploads.retry_uploaded_song``); one whose file is gone stays failed. A
song picked from an album is cut out of the album again, through the album's own route
(``albums.make_album_songs``), the songs of one album in one request so they are made side
by side; one whose album is no longer in the library stays failed.

Only songs this process found cut off are started, so an old failure in the library stays as
it is. A song started this way twice already (``intake_restarts``) is left failed, so a song
that itself brings the server down does not do it on every start. A disk that is too full,
or an update that is already waiting, leaves them failed with their usual message.
``INTAKE_RESTART=0`` turns this off.
"""

from __future__ import annotations

import logging
import os
from typing import Any

from fastapi import BackgroundTasks, HTTPException

from backend.background_jobs import INTERRUPTED_BY_RESTART, PROCESS_STARTED_AT_MS

logger = logging.getLogger(__name__)

MAX_RESTARTS = 2
RESTARTED_DETAIL = "Started again after the server restarted"


def enabled() -> bool:
    value = os.getenv("INTAKE_RESTART", "1").strip().lower()
    return value not in ("0", "false", "no", "off")


def _restarts(proj: dict) -> int:
    value = proj.get("intake_restarts")
    return value if isinstance(value, int) and not isinstance(value, bool) and value > 0 else 0


def cut_off_here(proj: Any) -> bool:
    """Whether ``proj`` is a song this process found cut off by the restart, and one that
    has not been started again too often already."""
    if not isinstance(proj, dict):
        return False
    if proj.get("status") != "error" or proj.get("error") != INTERRUPTED_BY_RESTART:
        return False
    interrupted_at = proj.get("interrupted_at")
    if not isinstance(interrupted_at, (int, float)) or isinstance(interrupted_at, bool):
        return False
    if interrupted_at * 1000 < PROCESS_STARTED_AT_MS - 1000:
        return False  # cut off by an earlier restart, and left failed then
    return _restarts(proj) < MAX_RESTARTS


def album_song(proj: Any) -> tuple[str, int] | None:
    """The album and the number of a song that was picked from one, else None."""
    track = proj.get("album_track") if isinstance(proj, dict) else None
    if not isinstance(track, dict):
        return None
    album_id, number = track.get("album_id"), track.get("number")
    if not isinstance(album_id, str) or not album_id:
        return None
    if not isinstance(number, int) or isinstance(number, bool) or number < 1:
        return None
    return album_id, number


def is_upload(proj: Any) -> bool:
    return isinstance(proj, dict) and str(proj.get("id", "")).startswith("local_")


def restart_input(proj: Any) -> str | None:
    """What to start ``proj`` again from (its link, else its YouTube id), or None when it is
    not a song this process found cut off, or is not started again from a link (a song
    picked from an album, a song from an uploaded file)."""
    if not cut_off_here(proj):
        return None
    if proj.get("album_track") or is_upload(proj):
        return None
    for key in ("url", "track_id"):
        value = proj.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


def restart_interrupted(bg_tasks: BackgroundTasks) -> list[str]:
    """Starts every song this process found cut off that can be started again, adding the
    pipelines to ``bg_tasks``. Returns the ids started. Never raises."""
    if not enabled():
        return []
    import backend.main as main_mod
    from backend.project_store import PROJECTS_LOCK

    with PROJECTS_LOCK:
        seen: set[int] = set()
        links: list[tuple[str, dict]] = []
        uploads: list[dict] = []
        # An album's songs, apart for each person who picked some and each quality
        albums: dict[tuple[str, str | None, str | None], list[dict]] = {}
        for proj in list(main_mod.projects.values()):
            if id(proj) in seen:
                continue  # a song stored under its id and its track_id is one dict
            seen.add(id(proj))
            if not cut_off_here(proj):
                continue
            picked = album_song(proj)
            if picked:
                key = (picked[0], proj.get("created_by") or None, _quality(proj))
                albums.setdefault(key, []).append(dict(proj))
            elif proj.get("album_track"):
                continue  # picked from an album, but which song of which is not on it
            elif is_upload(proj):
                uploads.append(dict(proj))
            else:
                source = restart_input(proj)
                if source:
                    links.append((source, dict(proj)))

    started: list[str] = []
    for source, proj in links:
        started += _start(proj, lambda p=proj, s=source: _from_link(p, s, bg_tasks))
    for proj in uploads:
        started += _start(proj, lambda p=proj: _from_upload(p, bg_tasks))
    for (album_id, _owner, _preset), songs in albums.items():
        songs.sort(key=lambda song: album_song(song)[1])
        started += _start_album_songs(album_id, songs, bg_tasks)
    return started


def _quality(proj: dict) -> str | None:
    quality = proj.get("separation_quality")
    return quality if isinstance(quality, str) else None


def _from_link(proj: dict, source: str, bg_tasks: BackgroundTasks) -> list[str]:
    from backend.routers.projects import process_track
    from backend.schemas import ProcessRequest

    request = ProcessRequest(
        url_or_id=source,
        retry=True,
        created_by=proj.get("created_by") or None,
        separation_quality=_quality(proj),
    )
    return [str(process_track(request, bg_tasks).get("project_id"))]


def _from_upload(proj: dict, bg_tasks: BackgroundTasks) -> list[str]:
    """From the file the server kept, as the song's own Try again does."""
    from backend.routers.uploads import retry_uploaded_song

    answer = retry_uploaded_song(str(proj.get("id")), bg_tasks, _quality(proj))
    return [str(answer.get("project_id"))]


def _start(proj: dict, start) -> list[str]:
    """Starts one song again and marks it as started by the restart. A song that cannot be
    started is logged and left failed."""
    name = proj.get("title") or proj.get("id")
    try:
        ids = start()
    except HTTPException as exc:
        logger.warning(f"Could not start {name} again after the restart: {exc.detail}")
        return []
    except Exception:
        logger.exception(f"Could not start {name} again after the restart")
        return []
    for project_id in ids:
        _mark_restarted(project_id, _restarts(proj) + 1)
    logger.info(f"Started {name} again: the server restarted while it was being made")
    return ids


def _start_album_songs(album_id: str, songs: list[dict], bg_tasks: BackgroundTasks) -> list[str]:
    """Cuts an album's cut-off songs out of it again, in one request: they then wait for the
    server's job slots side by side, as when they were picked."""
    from backend.routers.albums import make_album_songs
    from backend.schemas import AlbumSongPick, AlbumSongsRequest

    counts = {str(song.get("id")): _restarts(song) + 1 for song in songs}
    first = songs[0]
    try:
        request = AlbumSongsRequest(
            songs=[AlbumSongPick(number=album_song(song)[1]) for song in songs],
            created_by=first.get("created_by") or None,
            separation_quality=_quality(first),
        )
        answer = make_album_songs(album_id, request, bg_tasks)
    except HTTPException as exc:
        logger.warning(
            f"Could not start the songs of album {album_id} again after the restart: {exc.detail}"
        )
        return []
    except Exception:
        logger.exception(f"Could not start the songs of album {album_id} again after the restart")
        return []
    started = [
        str(song["project_id"])
        for song in answer.get("projects") or []
        if song.get("status") == "queued" and str(song.get("project_id")) in counts
    ]
    for project_id in started:
        _mark_restarted(project_id, counts[project_id])
    if started:
        logger.info(
            f"Started {len(started)} song(s) of album {album_id} again: the server restarted "
            "while they were being made"
        )
    return started


def _mark_restarted(project_id: str, count: int) -> None:
    import backend.main as main_mod
    from backend.project_store import PROJECTS_LOCK, save_projects

    with PROJECTS_LOCK:
        fresh = main_mod.projects.get(project_id)
        if isinstance(fresh, dict) and fresh.get("status") == "queued":
            fresh["intake_restarts"] = count
            fresh["status_detail"] = RESTARTED_DETAIL
            save_projects()
