"""Starts again the songs a server restart cut off while they were being made.

An update, a crash or a reboot stops every intake that was running; at startup
``settle_orphaned_intake`` marks each one failed with ``INTERRUPTED_BY_RESTART`` and the time
it did so (``interrupted_at``). Before this, the person who added the song found "The server
restarted while this song was being made" and had to press Try again; now the new process
starts it again itself, the way Try again does (``POST /api/process`` with ``retry``, so the
song keeps its owner, its stem quality and any lyrics pasted for it), and the song's screen
goes on from queued.

Only songs this process found cut off are started, so an old failure in the library stays as
it is. A song started this way twice already (``intake_restarts``) is left failed, so a song
that itself brings the server down does not do it on every start. Songs made from an
uploaded file are left too: the file is not kept, so it has to be sent again. Nor are songs
picked from an album, which are made again from the album's own list. A disk that is too
full, or an update that is already waiting, leaves them failed with their usual message.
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


def restart_input(proj: Any) -> str | None:
    """What to start ``proj`` again from (its link, else its YouTube id), or None when it is
    not a song this process found cut off, or cannot be started again from here."""
    if not isinstance(proj, dict):
        return None
    if proj.get("status") != "error" or proj.get("error") != INTERRUPTED_BY_RESTART:
        return None
    interrupted_at = proj.get("interrupted_at")
    if not isinstance(interrupted_at, (int, float)) or isinstance(interrupted_at, bool):
        return None
    if interrupted_at * 1000 < PROCESS_STARTED_AT_MS - 1000:
        return None  # cut off by an earlier restart, and left failed then
    if proj.get("album_track") or str(proj.get("id", "")).startswith("local_"):
        return None
    if _restarts(proj) >= MAX_RESTARTS:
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
    from backend.project_store import PROJECTS_LOCK, save_projects
    from backend.routers.projects import process_track
    from backend.schemas import ProcessRequest

    with PROJECTS_LOCK:
        seen: set[int] = set()
        found: list[tuple[str, dict]] = []
        for proj in list(main_mod.projects.values()):
            if id(proj) in seen:
                continue  # a song stored under its id and its track_id is one dict
            seen.add(id(proj))
            source = restart_input(proj)
            if source:
                found.append((source, dict(proj)))

    started: list[str] = []
    for source, proj in found:
        name = proj.get("title") or proj.get("id")
        try:
            quality = proj.get("separation_quality")
            request = ProcessRequest(
                url_or_id=source,
                retry=True,
                created_by=proj.get("created_by") or None,
                separation_quality=quality if isinstance(quality, str) else None,
            )
            answer = process_track(request, bg_tasks)
        except HTTPException as exc:
            logger.warning(f"Could not start {name} again after the restart: {exc.detail}")
            continue
        except Exception:
            logger.exception(f"Could not start {name} again after the restart")
            continue
        project_id = answer.get("project_id")
        with PROJECTS_LOCK:
            fresh = main_mod.projects.get(project_id)
            if isinstance(fresh, dict) and fresh.get("status") == "queued":
                fresh["intake_restarts"] = _restarts(proj) + 1
                fresh["status_detail"] = RESTARTED_DETAIL
                save_projects()
        started.append(str(project_id))
        logger.info(f"Started {name} again: the server restarted while it was being made")
    return started
