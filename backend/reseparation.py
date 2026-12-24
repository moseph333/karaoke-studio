"""Re-separate a finished song's stems at another quality without disturbing it.

The new stems are made under STEMS_DIR/.staging/<audio_id>/<job id> and swapped in only once
complete, so a cancelled or failed run leaves the song exactly as it was (and the folders of a
run that a server restart cut off are deleted at startup). Afterwards the
vocal range is refreshed, chords are re-detected when asked (or when there are none), the
words are re-timed when asked (lines timed by hand keep their timing when the job has
``keep_manual``, and lyrics saved in the meantime are kept instead), the current master mix
is rendered again, and the mixes of the old stems are deleted (prune_mix_cache). Vocal parts
split from the old vocals (see backend.vocal_split) are deleted with them, and the job says
so in a warning: they are not split again here.

The job's state lives on the project as ``separation_job`` so the studio can poll it. The
song can be deleted, or replaced by a new intake of the same link, while the job runs, so
every write looks the project up again instead of holding on to one dict. (A project in
memory is never swapped for its copy on disk: merge_disk_projects only adds missing ones.)
"""

import logging
import os
import shutil
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from backend import job_slots
from backend.background_jobs import SEPARATION_JOB, job_active, release_cancel_event
from backend.background_jobs import conflict_reason as job_conflict
from backend.config import OUTPUT_DIR, STEMS_DIR
from backend.errors import public_error
from backend.master_audio import (
    make_master_mix,
    mark_master_stale,
    master_fields,
    prune_mix_cache,
)
from backend.project_analysis import analyze_vocals, detect_chords
from backend.project_store import (
    PROJECTS_LOCK,
    find_project,
    save_projects,
    save_projects_throttled,
)
from backend.realignment import lines_fingerprint
from backend.services import vocal_parts
from backend.services.lyric_sync import prepare_existing_lines, sync_lyrics
from backend.services.separation_presets import PRESET_LABELS
from backend.services.separator import write_provenance
from backend.services.sync_review import review

logger = logging.getLogger("karaoke_backend")

STAGING_DIRNAME = ".staging"
_SEPARATION_SHARE = 80  # the separation itself fills the first 80% of the job's progress


class ReseparationCancelled(Exception):
    """The user cancelled the job, or the song was deleted under it."""


def cancel_key(project_id: str) -> str:
    return f"{project_id}_reseparate"


def _release_unclaimed_event(active_cancellations: dict, project_id: str) -> None:
    """Drops the cancel event a route registered for a job that will never run, unless the
    song (if it still exists) has another such job running that owns it."""
    proj = find_project(project_id)
    if proj is None or not job_active(proj, SEPARATION_JOB):
        active_cancellations.pop(cancel_key(project_id), None)


def staging_dir(stems_dir: Path, audio_id: str) -> Path:
    return stems_dir / STAGING_DIRNAME / audio_id


def remove_staged_stems() -> int:
    """Deletes STEMS_DIR/.staging, the half-made stems of re-separations that a server restart
    cut off. A retry stages under a new job id, so otherwise only deleting the song would
    remove them.

    Runs at startup, before any re-separation can start, so none of them belongs to a running
    job. Returns how many job folders were removed.
    """
    import backend.main as main_mod

    root = Path(getattr(main_mod, "STEMS_DIR", STEMS_DIR)) / STAGING_DIRNAME
    if not root.is_dir():
        return 0
    jobs = [
        job for song in root.iterdir() if song.is_dir() for job in song.iterdir() if job.is_dir()
    ]
    shutil.rmtree(root, ignore_errors=True)
    if root.exists():
        logger.warning(f"Could not remove all of the staged stems in {root}")
    return sum(1 for job in jobs if not job.exists())


def job_is_active(proj: dict) -> bool:
    return job_active(proj, SEPARATION_JOB)


def conflict_reason(proj: dict) -> str | None:
    """Why another job prevents a re-separation from starting now, or None."""
    return job_conflict(proj, SEPARATION_JOB)


def settle_stale_job(proj: dict, active_cancellations: dict) -> bool:
    """Ends a job that a previous server process left queued or running. True if changed."""
    if not job_is_active(proj) or cancel_key(proj.get("id", "")) in active_cancellations:
        return False
    proj["separation_job"].update(
        status="error",
        detail="Interrupted by a server restart; the song keeps its previous stems",
        error="Interrupted by a server restart",
        eta_seconds=None,
        finished_at=int(time.time()),
    )
    return True


def create_job(
    proj: dict,
    quality: str,
    realign_lyrics: bool,
    redetect_chords: bool,
    keep_manual: bool = False,
) -> dict:
    """A queued re-separation job, put on the project. ``keep_manual``: when re-timing the
    lyrics, lines timed by hand keep their timing (see prepare_existing_lines)."""
    job = {
        "id": uuid.uuid4().hex[:12],
        "status": "queued",
        "quality": quality,
        "label": PRESET_LABELS[quality],
        "realign_lyrics": realign_lyrics,
        "redetect_chords": redetect_chords,
        "keep_manual": keep_manual,
        "progress": 0,
        "detail": "Waiting for other jobs to finish…",
        "eta_seconds": None,
        "error": None,
        "created_at": int(time.time()),
        "finished_at": None,
    }
    proj["separation_job"] = job
    return job


def _live(project_id: str, job_id: str) -> tuple[dict, dict]:
    """The project and this job as currently stored, or ReseparationCancelled if gone."""
    proj = find_project(project_id)
    job = proj.get("separation_job") if proj else None
    if not isinstance(job, dict) or job.get("id") != job_id:
        raise ReseparationCancelled()
    return proj, job


def _versioned(url: str, version: int) -> str:
    return f"{url.split('?', 1)[0]}?v={version}"


def run_reseparation(project_id: str, job_id: str) -> None:
    """Background worker for one re-separation job."""
    import backend.main as main_mod

    try:
        proj, job = _live(project_id, job_id)
    except ReseparationCancelled:
        # Gone before it started (the song was deleted): the event the route registered
        # would otherwise count as a running job until the next restart
        _release_unclaimed_event(main_mod.active_cancellations, project_id)
        return
    cancel_event = main_mod.active_cancellations.setdefault(
        cancel_key(project_id), threading.Event()
    )
    stems_dir = getattr(main_mod, "STEMS_DIR", STEMS_DIR)
    audio_id = proj.get("track_id") or proj.get("id") or project_id
    staging_root = staging_dir(stems_dir, audio_id)
    quality, label = job["quality"], job["label"]
    started = time.time()
    swapped = False

    def update(*, throttle: bool = False, **fields: Any) -> None:
        """throttle: a progress tick, which the studio reads from memory (saved at most
        once a second)."""
        # Once the new stems are in place the remaining steps are short; finish them
        if cancel_event.is_set() and not swapped:
            raise ReseparationCancelled()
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
                raise ReseparationCancelled()
        acquired = True

        audio_path = _live(project_id, job_id)[0].get("audio_path")
        if not audio_path or not os.path.isfile(audio_path):
            raise RuntimeError("The original song audio is missing, so the stems cannot be re-made")
        update(status="running", progress=1, detail=f"Starting {label}…")
        progress_floor = 1

        def on_progress(pct: float | None, detail: str, eta: int | None) -> None:
            nonlocal progress_floor
            share = min(_SEPARATION_SHARE, int((pct or 0.0) * _SEPARATION_SHARE / 100))
            progress_floor = max(progress_floor, share)
            update(progress=progress_floor, detail=detail, eta_seconds=eta, throttle=True)

        result = main_mod.separator.separate_stems(
            audio_path=audio_path,
            track_id=f"{STAGING_DIRNAME}/{audio_id}/{job_id}",
            model_name=quality,
            duration=proj.get("duration"),
            progress_callback=on_progress,
            cancel_event=cancel_event,
        )
        update(progress=_SEPARATION_SHARE, detail="Swapping in the new stems…", eta_seconds=None)
        dropped = _swap_in(project_id, job_id, result, stems_dir / audio_id, audio_id)
        swapped = True
        if dropped:
            _add_warning(
                project_id,
                job_id,
                update,
                "The vocal parts were split from the old vocals, so split them again",
            )
        _refresh_song(main_mod, project_id, job_id, update)

        with PROJECTS_LOCK:
            proj, job = _live(project_id, job_id)
            separation = result.get("separation") or {
                "preset": quality,
                "label": label,
                "requested": quality,
            }
            proj["separation"] = separation
            proj["separation_quality"] = quality
            detail = f"Stems re-made with {separation.get('label') or label}"
            job.update(
                status="done",
                progress=100,
                detail=". ".join([detail, *(job.get("warnings") or [])]),
                eta_seconds=0,
                finished_at=int(time.time()),
                elapsed_seconds=int(time.time() - started),
            )
            save_projects()
        logger.info(f"Re-separated {project_id} with {quality}")
    except Exception as exc:
        cancelled = isinstance(exc, ReseparationCancelled) or (
            cancel_event.is_set() and not swapped
        )
        if not cancelled:
            logger.error(f"Re-separation failed for {project_id}: {exc}", exc_info=True)
        _record_failure(project_id, job_id, exc, cancelled, swapped)
    finally:
        if acquired:
            main_mod.WORKER_SEMAPHORE.release()
        release_cancel_event(main_mod.active_cancellations, cancel_key(project_id), cancel_event)
        shutil.rmtree(staging_root / job_id, ignore_errors=True)
        for empty in (staging_root, staging_root.parent):
            try:
                empty.rmdir()
            except OSError:
                break


def _record_failure(
    project_id: str, job_id: str, exc: Exception, cancelled: bool, swapped: bool
) -> None:
    if swapped:
        status, detail = "error", "The new stems are in place, but updating the song failed"
    elif cancelled:
        status, detail = "cancelled", "Cancelled; the song keeps its previous stems"
    else:
        status, detail = "error", "Could not re-make the stems; the song keeps its previous stems"
    with PROJECTS_LOCK:
        try:
            _, job = _live(project_id, job_id)
        except ReseparationCancelled:
            return  # the song was deleted
        job.update(
            status=status,
            detail=detail,
            error=None if status == "cancelled" else public_error(exc),
            eta_seconds=None,
            finished_at=int(time.time()),
        )
        save_projects()


def _add_warning(project_id: str, job_id: str, update, text: str) -> None:
    """Adds a sentence to the ones the finished job shows after its result."""
    known = list(_live(project_id, job_id)[1].get("warnings") or [])
    update(warnings=[*known, text])


def _swap_in(project_id: str, job_id: str, result: dict, target_dir: Path, audio_id: str) -> bool:
    """Moves the staged stems, and their separation.json record, over the song's stems and
    points the project at them. True when vocal parts split from the old vocals went with
    them."""
    target_dir.mkdir(parents=True, exist_ok=True)
    vocals, instrumental = target_dir / "vocals.wav", target_dir / "instrumental.wav"
    # The old record goes first, so it never describes the new stems (even after a crash)
    write_provenance(target_dir, None)
    dropped = bool(vocal_parts.drop_parts(target_dir))
    os.replace(result["vocals_path"], vocals)
    os.replace(result["instrumental_path"], instrumental)
    # Dated now, not when the engine wrote them, so mixes made from the old stems are stale
    os.utime(vocals)
    os.utime(instrumental)
    write_provenance(target_dir, result.get("separation"))

    version = int(time.time() * 1000)
    with PROJECTS_LOCK:
        proj, _ = _live(project_id, job_id)
        proj["vocals_path"] = str(vocals)
        # Heard on the vocals that were just replaced (services/voice_parts)
        proj.pop("voice_parts", None)
        proj["vocals_url"] = _versioned(f"/static/stems/{audio_id}/vocals.wav", version)
        current_inst = proj.get("instrumental_path")
        # A user-supplied backing track (custom_inst.*) stays the song's instrumental
        if not current_inst or Path(current_inst).name == "instrumental.wav":
            proj["instrumental_path"] = str(instrumental)
            proj["instrumental_url"] = _versioned(
                f"/static/stems/{audio_id}/instrumental.wav", version
            )
        dropped = proj.pop("vocal_splits", None) is not None or dropped
        save_projects()
    return dropped


def _refresh_song(main_mod, project_id: str, job_id: str, update) -> None:
    """Re-derives what depends on the stems: vocal range, chords, word timing, master mix."""
    proj, job = _live(project_id, job_id)
    vocals_path = proj["vocals_path"]
    separated_inst = str(Path(vocals_path).with_name("instrumental.wav"))

    def store(**fields: Any) -> None:
        with PROJECTS_LOCK:
            _live(project_id, job_id)[0].update(fields)
            save_projects()

    update(progress=84, detail="Analyzing the new vocal stem…")
    try:
        store(vocal_range=analyze_vocals(vocals_path))
    except ReseparationCancelled:
        raise
    except Exception as exc:
        logger.warning(f"Vocal analysis after re-separation failed: {exc}")

    if job.get("redetect_chords") or not proj.get("chords"):
        update(progress=88, detail="Detecting chords from the new instrumental…")
        try:
            store(chords=detect_chords(separated_inst))
        except ReseparationCancelled:
            raise
        except Exception as exc:
            logger.warning(f"Chord detection after re-separation failed: {exc}")

    if job.get("realign_lyrics") and proj.get("lines"):
        update(progress=92, detail="Re-timing words against the new vocals…")
        try:
            current = _live(project_id, job_id)[0]
            before = lines_fingerprint(current.get("lines"))
            lines = prepare_existing_lines(
                current.get("lines") or [], keep_manual=bool(job.get("keep_manual"))
            )
            result = sync_lyrics(
                vocals_path, lines, lyric_data={"source": current.get("lyric_source")}
            )
            timed_lines, report = review(vocals_path, result.lines, result.report, add_lines=False)
            with PROJECTS_LOCK:
                current = _live(project_id, job_id)[0]
                # Lyrics saved while the words were being re-timed win over the re-timed copy
                edited = lines_fingerprint(current.get("lines")) != before
                if not edited:
                    current.update(lines=timed_lines, sync_report=report)
                    save_projects()
            if edited:
                _add_warning(
                    project_id,
                    job_id,
                    update,
                    "The lyrics were edited while re-timing, so your edits were kept",
                )
        except ReseparationCancelled:
            raise
        except Exception as exc:
            logger.warning(f"Re-timing lyrics after re-separation failed: {exc}")
            _add_warning(project_id, job_id, update, "Word timing was kept: re-timing failed")

    update(progress=96, detail="Mixing the master track…")
    proj = _live(project_id, job_id)[0]
    semitones = int(proj.get("semitones") or 0)
    guide_volume = float(proj.get("guide_volume") or 0.0)
    track_id = proj.get("track_id") or proj.get("id") or "track"
    # With the song's vocal levels, as far as they apply without the parts that just went
    master_path = make_master_mix(
        proj, semitones, guide_volume, proj.get("vocal_levels"), reuse=False
    )
    with PROJECTS_LOCK:
        current = _live(project_id, job_id)[0]
        current.update(master_fields(master_path))
        mark_master_stale(current)
        save_projects()
    # Mixes of the old stems can never be served again (guide mixes always, the others unless
    # the instrumental is a custom one), so they go now, as do mixes past the per-song limit
    prune_mix_cache(
        getattr(main_mod, "OUTPUT_DIR", OUTPUT_DIR),
        track_id,
        proj["instrumental_path"],
        vocals_path,
        keep=master_path,
    )
