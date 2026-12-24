"""Re-time a song's lyrics in the background with the best available aligner.

POST /api/project/{id}/realign-lyrics with ``background: true`` works out the lyrics at once
(new text, an LRCLIB fetch, or the studio's current lines) and queues this job. It runs the
server's configured aligner, the neural one when available, while the song stays usable, and
keeps its state on the project as ``sync_job`` so the studio can poll it. The result replaces
the song's lines only if nobody saved other lines in the meantime.

The song can be deleted, or replaced by a new intake of the same link, while the job runs,
so every write looks the project up again instead of holding on to one dict. (A project in
memory is never swapped for its copy on disk: merge_disk_projects only adds missing ones.)
"""

import hashlib
import json
import logging
import os
import threading
import time
import uuid
from typing import Any

from backend import job_slots
from backend.background_jobs import SYNC_JOB, job_active, release_cancel_event
from backend.background_jobs import conflict_reason as job_conflict
from backend.errors import public_error
from backend.master_audio import mark_master_stale
from backend.project_analysis import refresh_youtube_package
from backend.project_store import (
    PROJECTS_LOCK,
    find_project,
    save_projects,
    save_projects_throttled,
)
from backend.services import local_listening, lyric_choice
from backend.services.edit_revision import LYRICS_REV, bump
from backend.services.lyric_sync import AlignmentCancelled, sync_lyrics
from backend.services.lyrics import note_unanswered
from backend.services.sync_review import review

logger = logging.getLogger("karaoke_backend")


class RealignmentCancelled(Exception):
    """The user cancelled the job, or the song was deleted under it."""


def cancel_key(project_id: str) -> str:
    return f"{project_id}_sync"


def _release_unclaimed_event(active_cancellations: dict, project_id: str) -> None:
    """Drops the cancel event a route registered for a job that will never run, unless the
    song (if it still exists) has another such job running that owns it."""
    proj = find_project(project_id)
    if proj is None or not job_active(proj, SYNC_JOB):
        active_cancellations.pop(cancel_key(project_id), None)


def job_is_active(proj: dict) -> bool:
    return job_active(proj, SYNC_JOB)


def conflict_reason(proj: dict) -> str | None:
    """Why another job prevents a background re-alignment from starting now, or None."""
    return job_conflict(proj, SYNC_JOB)


def lines_fingerprint(lines: Any) -> str:
    """A short digest of a song's lines, to notice edits saved while a job ran."""
    payload = json.dumps(lines or [], sort_keys=True, default=str).encode("utf-8")
    return hashlib.blake2b(payload, digest_size=8).hexdigest()


def settle_stale_job(proj: dict, active_cancellations: dict) -> bool:
    """Ends a job that a previous server process left queued or running. True if changed."""
    if not job_is_active(proj) or cancel_key(proj.get("id", "")) in active_cancellations:
        return False
    proj[SYNC_JOB].update(
        status="error",
        detail="Interrupted by a server restart; the lyrics keep their previous timing",
        error="Interrupted by a server restart",
        finished_at=int(time.time()),
    )
    return True


def create_job(proj: dict, mode: str) -> dict:
    job = {
        "id": uuid.uuid4().hex[:12],
        "status": "queued",
        "mode": mode,
        "progress": 0,
        "detail": "Waiting for other jobs to finish…",
        "error": None,
        "created_at": int(time.time()),
        "finished_at": None,
        "lines_fingerprint": lines_fingerprint(proj.get("lines")),
    }
    proj[SYNC_JOB] = job
    return job


def store_aligned_lines(proj: dict, lines: list[dict]) -> None:
    """Puts newly timed lines on a song, stretching its duration to fit them and refreshing
    its YouTube chapters. Call with PROJECTS_LOCK held."""
    proj["lines"] = lines
    bump(proj, LYRICS_REV)
    # A mix whose vocals follow the lines was made for the lines as they were
    mark_master_stale(proj)
    # So was what the song's vocals sounded like, one voice or two (voice_parts): the
    # check-up's offer is dropped, and Duet parts, By Voice, listens afresh when asked
    proj.pop("voice_parts", None)
    if lines:
        max_end = max((float(line.get("end_time", 0.0)) for line in lines), default=0.0)
        # A stored duration can be None: yt-dlp does not know every video's length
        if max_end > (proj.get("duration") or 0.0):
            proj["duration"] = max_end
    refresh_youtube_package(proj)


def _live(project_id: str, job_id: str) -> tuple[dict, dict]:
    """The project and this job as currently stored, or RealignmentCancelled if gone."""
    proj = find_project(project_id)
    job = proj.get(SYNC_JOB) if proj else None
    if not isinstance(job, dict) or job.get("id") != job_id:
        raise RealignmentCancelled()
    return proj, job


def _listen(vocals_path: str, update, cancel_event: threading.Event) -> None:
    """Has this server write down what is sung first (local_listening), when nobody has yet
    and the owner lets it, so the re-timed lyrics are checked against the singing: a song
    made before the server listened. Best effort, like the intake's."""
    ready, _ = local_listening.status()
    if not ready or lyric_choice.was_heard(vocals_path):
        return
    update(detail="Listening to the words that are sung…")

    def on_progress(pct: float | None, detail: str) -> None:
        update(detail=detail or "Listening to the words that are sung…", throttle=True)

    try:
        local_listening.ensure(vocals_path, on_progress, cancel_event)
    except local_listening.ListeningCancelled as exc:
        raise RealignmentCancelled() from exc


def run_realignment(
    project_id: str, job_id: str, lines: list[dict], lyric_data: dict, mode: str
) -> None:
    """Background worker for one re-alignment job."""
    import backend.main as main_mod

    try:
        _live(project_id, job_id)
    except RealignmentCancelled:
        # Gone before it started (the song was deleted): the event the route registered
        # would otherwise count as a running job until the next restart
        _release_unclaimed_event(main_mod.active_cancellations, project_id)
        return
    cancel_event = main_mod.active_cancellations.setdefault(
        cancel_key(project_id), threading.Event()
    )
    started = time.time()
    progress_floor = 1

    def update(*, throttle: bool = False, **fields: Any) -> None:
        """throttle: a progress tick, which the studio reads from memory (saved at most
        once a second)."""
        if cancel_event.is_set():
            raise RealignmentCancelled()
        with PROJECTS_LOCK:
            _, current = _live(project_id, job_id)
            current.update(fields, heartbeat=int(time.time() * 1000))
            if throttle:
                save_projects_throttled()
            else:
                save_projects()

    acquired = False
    try:
        while not job_slots.acquire(main_mod.WORKER_SEMAPHORE, 0.25):
            if cancel_event.is_set():
                raise RealignmentCancelled()
        acquired = True

        vocals_path = _live(project_id, job_id)[0].get("vocals_path")
        if not vocals_path or not os.path.isfile(vocals_path):
            raise RuntimeError(
                "The isolated vocal stem is missing, so the lyrics cannot be re-aligned"
            )
        update(status="running", progress=progress_floor, detail="Aligning lyrics…")
        _listen(vocals_path, update, cancel_event)

        def on_progress(pct: float | None, detail: str) -> None:
            nonlocal progress_floor
            if pct is not None:
                progress_floor = max(progress_floor, min(99, int(pct)))
            update(progress=progress_floor, detail=detail, throttle=True)

        result = sync_lyrics(
            vocals_path,
            lines,
            lyric_data=lyric_data,
            progress=on_progress,
            cancel_event=cancel_event,
        )
        # New lyrics get the lines they leave out; the song's own lines, timed again, do not
        timed_lines, report = review(
            vocals_path,
            result.lines,
            result.report,
            add_lines=mode != "lines",
            cancel_event=cancel_event,
        )

        with PROJECTS_LOCK:
            proj, job = _live(project_id, job_id)
            if cancel_event.is_set():
                raise RealignmentCancelled()
            finished = {
                "finished_at": int(time.time()),
                "elapsed_seconds": int(time.time() - started),
            }
            if lines_fingerprint(proj.get("lines")) != job.get("lines_fingerprint"):
                job.update(
                    status="error",
                    progress=100,
                    detail="The lyrics were edited while re-aligning, so your edits were kept",
                    error="The lyrics changed while they were being re-aligned",
                    **finished,
                )
                save_projects()
                return
            store_aligned_lines(proj, timed_lines)
            if mode == "lines":
                # Same lyrics, new timing: where they came from has not changed
                if proj.get("lyric_timing") in (None, "none"):
                    proj["lyric_timing"] = result.lyric_timing
            else:
                proj["lyric_source"] = lyric_data.get("source", "custom")
                proj["lyric_source_id"] = lyric_data.get("source_id")
                proj["is_synced"] = lyric_data.get("synced", True)
                proj["lyric_timing"] = result.lyric_timing
                # The song has lyrics now: the sites that once did not answer are no news
                note_unanswered(proj, lyric_data)
            proj["sync_report"] = report
            engine = report.get("engine")
            label = "the neural aligner" if engine == "ctc" else "the fast aligner"
            job.update(
                status="done",
                progress=100,
                detail=f"Lyrics re-aligned with {label}",
                engine=engine,
                fallback_reason=result.report.get("fallback_reason"),
                **finished,
            )
            save_projects()
        logger.info(f"Re-aligned the lyrics of {project_id} ({engine})")
    except Exception as exc:
        cancelled = isinstance(exc, (RealignmentCancelled, AlignmentCancelled))
        cancelled = cancelled or cancel_event.is_set()
        if not cancelled:
            logger.error(f"Lyric re-alignment failed for {project_id}: {exc}", exc_info=True)
        _record_failure(project_id, job_id, exc, cancelled)
    finally:
        if acquired:
            main_mod.WORKER_SEMAPHORE.release()
        release_cancel_event(main_mod.active_cancellations, cancel_key(project_id), cancel_event)


def _record_failure(project_id: str, job_id: str, exc: Exception, cancelled: bool) -> None:
    if cancelled:
        status, detail = "cancelled", "Cancelled; the lyrics keep their previous timing"
    else:
        status, detail = "error", "Could not re-align the lyrics; they keep their previous timing"
    with PROJECTS_LOCK:
        try:
            _, job = _live(project_id, job_id)
        except RealignmentCancelled:
            return  # the song was deleted
        job.update(
            status=status,
            detail=detail,
            error=None if cancelled else public_error(exc),
            finished_at=int(time.time()),
        )
        save_projects()
