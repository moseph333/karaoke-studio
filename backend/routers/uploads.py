"""Media upload API router handling custom audio track intake, custom instrumental replacement, and image/video background uploads."""

import logging
import re
import threading
import time
import uuid
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, UploadFile
from starlette.concurrency import run_in_threadpool

from backend.background_jobs import BUSY_PIPELINE_STATES, run_job
from backend.config import BACKGROUNDS_DIR, DOWNLOADS_DIR, STEMS_DIR
from backend.project_store import (
    PROJECTS_LOCK,
    ensure_free_space,
    get_project_or_404,
    restore_on_failed_save,
    save_projects,
)
from backend.schemas import TEXT_LIMITS, UploadRetryRequest, parse_separation_quality
from backend.services import intake_lyrics, uploaded_backgrounds
from backend.services.separator import adopt_provenance
from backend.update_drain import ensure_not_draining
from backend.upload_utils import (
    ALLOWED_AUDIO_EXTS,
    ALLOWED_BACKGROUND_EXTS,
    MAX_BACKGROUND_UPLOAD_BYTES,
    MAX_IMAGE_BACKGROUND_UPLOAD_BYTES,
    MAX_INSTRUMENTAL_UPLOAD_BYTES,
    MAX_TRACK_UPLOAD_BYTES,
    read_header,
    sanitize_upload_filename,
    save_upload_file_bounded,
    validate_audio_header,
    validate_background_header,
)

logger = logging.getLogger("karaoke_backend")

router = APIRouter(tags=["uploads"])

# What a song id looks like: a YouTube video id, "local_…" for an upload, "<site>-<id>" for
# another site's song. Letters, digits, "-" and "_" only, so it is safe as a folder name
PROJECT_ID_RE = re.compile(r"[A-Za-z0-9_-]{1,64}")

# These handlers are async (they stream the upload), so their file and store work runs in
# the threadpool: on the event loop it would hold up every other request


@router.post("/api/upload-instrumental")
async def upload_instrumental(project_id: str = Form(...), file: UploadFile = File(...)):
    import backend.main as main_mod

    # The id as the song has it: cleaning it like a file name cut the "-" or "_" a YouTube
    # id can start or end with, and the song was then not found. Anything that is not an
    # id is no song (and never becomes part of a path)
    if not PROJECT_ID_RE.fullmatch(project_id):
        raise HTTPException(status_code=404, detail="Project not found")
    # 404 and 409 answer before the free-space guard; _store_instrumental checks the song
    # again once the file is in, since it can change while the upload streams
    proj = await run_in_threadpool(_refuse_busy_song, project_id)
    # The folder is named after the stored song, whichever of its ids the request used
    stored_id = proj.get("id")
    safe_proj_id = (
        stored_id
        if isinstance(stored_id, str) and PROJECT_ID_RE.fullmatch(stored_id)
        else project_id
    )

    raw_ext = Path(file.filename or "custom.wav").suffix.lower()
    if raw_ext not in ALLOWED_AUDIO_EXTS:
        logger.warning(f"Rejected instrumental upload with unsupported extension: {raw_ext}")
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported audio format '{raw_ext}'. Allowed extensions: {', '.join(sorted(ALLOWED_AUDIO_EXTS))}",
        )
    await run_in_threadpool(ensure_free_space)

    stems_dir = getattr(main_mod, "STEMS_DIR", STEMS_DIR)
    max_bytes = getattr(main_mod, "MAX_INSTRUMENTAL_UPLOAD_BYTES", MAX_INSTRUMENTAL_UPLOAD_BYTES)
    target_path = stems_dir / safe_proj_id / f"custom_inst{raw_ext}"
    # Staged next to the target and checked before it replaces anything: a rejected upload
    # must not destroy the backing track the song uses now
    staged = target_path.with_name(f"custom_inst.upload-{uuid.uuid4().hex[:8]}{raw_ext}")
    try:
        bytes_written = await save_upload_file_bounded(file, staged, max_bytes, min_bytes=1)

        header = await run_in_threadpool(read_header, staged)
        if not validate_audio_header(header, raw_ext):
            logger.warning(
                f"Rejected instrumental upload with invalid magic bytes for extension {raw_ext}"
            )
            raise HTTPException(
                status_code=400,
                detail=f"File content does not match audio format '{raw_ext}' (invalid magic bytes)",
            )

        url = await run_in_threadpool(_store_instrumental, safe_proj_id, staged, target_path)
    finally:
        staged.unlink(missing_ok=True)

    logger.info(f"Saved instrumental audio for project {safe_proj_id} ({bytes_written} bytes)")
    return {"status": "ok", "instrumental_url": url}


def _refuse_busy_song(project_id: str) -> dict:
    """The song a backing track is uploaded for: 404 when it is unknown, 409 while its intake
    runs, since the intake sets the stems it made when it ends and would replace the upload.
    Takes PROJECTS_LOCK, which is re-entrant, so a caller may already hold it."""
    with PROJECTS_LOCK:
        proj = get_project_or_404(project_id)
        if proj.get("status") in BUSY_PIPELINE_STATES:
            raise HTTPException(status_code=409, detail="This song is still being processed")
        return proj


def _store_instrumental(project_id: str, staged: Path, target: Path) -> str:
    """Moves a checked upload over the song's custom backing track and stores it, all under
    the lock. Returns the backing track's url."""
    with PROJECTS_LOCK:
        proj = _refuse_busy_song(project_id)
        # A file already at the target (usually the backing track an earlier upload made) is
        # set aside, not overwritten, until projects.json has the new one: when that save
        # fails, the disk goes back to what the restored fields describe
        previous = target.with_name(f"{target.stem}.prev{target.suffix}")
        had_previous = target.exists()
        if had_previous:
            target.replace(previous)
        try:
            staged.replace(target)
            with restore_on_failed_save(proj, ("instrumental_path", "instrumental_url")):
                proj["instrumental_path"] = str(target)
                proj["instrumental_url"] = f"/static/stems/{project_id}/{target.name}"
                save_projects(strict=True)
        except BaseException:
            try:
                if had_previous:
                    previous.replace(target)
                else:
                    target.unlink(missing_ok=True)
            except OSError as e:
                logger.error(f"Could not restore the backing track of {project_id}: {e}")
            raise
        if had_previous:
            previous.unlink(missing_ok=True)
        return proj["instrumental_url"]


@router.post("/api/upload-background")
async def upload_background(file: UploadFile = File(...)):
    import backend.main as main_mod

    raw_ext = Path(file.filename or "bg.jpg").suffix.lower()
    if raw_ext not in ALLOWED_BACKGROUND_EXTS:
        logger.warning(f"Rejected background upload with unsupported extension: {raw_ext}")
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported image format '{raw_ext}'. Allowed extensions: {', '.join(sorted(ALLOWED_BACKGROUND_EXTS))}",
        )
    await run_in_threadpool(ensure_free_space)

    safe_name = sanitize_upload_filename(file.filename, default_stem="bg.jpg")
    bg_id = f"{uuid.uuid4().hex[:8]}_{safe_name}"
    bg_dir = getattr(main_mod, "BACKGROUNDS_DIR", BACKGROUNDS_DIR)
    target_path = bg_dir / bg_id

    max_bg_bytes = getattr(main_mod, "MAX_BACKGROUND_UPLOAD_BYTES", MAX_BACKGROUND_UPLOAD_BYTES)
    max_img_bytes = getattr(
        main_mod, "MAX_IMAGE_BACKGROUND_UPLOAD_BYTES", MAX_IMAGE_BACKGROUND_UPLOAD_BYTES
    )

    upload_limit = (
        max_bg_bytes if raw_ext in {".mp4", ".webm"} else min(max_bg_bytes, max_img_bytes)
    )

    # 1. Stream write to disk with byte ceiling (returns 413 for oversized, 400 for empty)
    bytes_written = await save_upload_file_bounded(file, target_path, upload_limit, min_bytes=1)

    # 2. Inspect header of written file for magic bytes
    header = await run_in_threadpool(read_header, target_path)

    if not validate_background_header(header, raw_ext):
        target_path.unlink(missing_ok=True)
        logger.warning(
            f"Rejected background upload with invalid magic bytes for extension {raw_ext}"
        )
        raise HTTPException(
            status_code=400,
            detail=f"File content does not match image format '{raw_ext}' (invalid magic bytes)",
        )

    logger.info(f"Saved background media {bg_id} ({bytes_written} bytes)")
    return {"status": "ok", "bg_id": bg_id, "bg_url": f"/static/backgrounds/{bg_id}"}


@router.delete(
    "/api/background/{bg_id}",
    summary="Delete an uploaded stage background",
)
def delete_background(bg_id: str):
    """Deletes an uploaded background the studio has replaced or removed. Its id is kept
    only by the browser that uploaded it, so nothing else can say the file is unused.

    `deleted` is false when the file was already gone, or when a video that was asked for
    with it is still queued or rendering: the file is then deleted when that render ends."""
    # Anything that is not an upload's id names no file (and never becomes part of a path)
    if not uploaded_backgrounds.is_id(bg_id):
        raise HTTPException(status_code=404, detail="Background not found")
    return {"status": "ok", "deleted": uploaded_backgrounds.remove(bg_id)}


@router.post("/api/upload-track")
@router.post("/api/upload-audio")
async def upload_audio_track(
    file: UploadFile = File(...),
    # The same limits as a link intake (ProcessRequest) and a rename (ProjectMetadataUpdate):
    # without them a megabyte of text in any field went into projects.json
    title: str | None = Form(default=None, max_length=TEXT_LIMITS["title"]),
    artist: str | None = Form(default=None, max_length=TEXT_LIMITS["artist"]),
    created_by: str | None = Form(default=None, max_length=TEXT_LIMITS["singer"]),
    custom_lyrics: str | None = Form(default=None, max_length=TEXT_LIMITS["lyrics"]),
    separation_quality: str | None = Form(default=None),
    bg_tasks: BackgroundTasks = BackgroundTasks(),
):
    import backend.main as main_mod

    try:
        quality = parse_separation_quality(separation_quality, optional=True)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    raw_ext = Path(file.filename or "").suffix.lower()
    if raw_ext not in ALLOWED_AUDIO_EXTS:
        logger.warning(f"Rejected track upload with unsupported extension: {raw_ext}")
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported audio format '{raw_ext}'. Allowed extensions: {', '.join(sorted(ALLOWED_AUDIO_EXTS))}",
        )
    await run_in_threadpool(ensure_free_space)
    ensure_not_draining()

    project_id = f"local_{uuid.uuid4().hex[:8]}"
    clean_stem = Path(
        sanitize_upload_filename(file.filename, default_stem=f"Track {project_id}")
    ).stem
    # The title also finds the lyrics, so it comes from the name as uploaded ("Don't Ask Me",
    # accents and all) rather than the sanitized file name ("Don_t_Ask_Me"); like a typed
    # title it is only text, never a path
    named = Path(Path(file.filename or "").name).stem.replace("_", " ")
    named = re.sub(r"\s+", " ", "".join(ch for ch in named if ch.isprintable())).strip()
    clean_stem = named[:200] or clean_stem
    track_title = (title or "").strip() or clean_stem
    track_artist = (artist or "").strip() or "Unknown Artist"
    creator = (created_by or "").strip() or "Friend"

    downloads_dir = getattr(main_mod, "DOWNLOADS_DIR", DOWNLOADS_DIR)
    max_track_bytes = getattr(main_mod, "MAX_TRACK_UPLOAD_BYTES", MAX_TRACK_UPLOAD_BYTES)
    target_upload_path = downloads_dir / f"{project_id}{raw_ext}"
    bytes_written = await save_upload_file_bounded(
        file, target_upload_path, max_track_bytes, min_bytes=1
    )

    header_sample = await run_in_threadpool(read_header, target_upload_path)

    if not validate_audio_header(header_sample, raw_ext):
        target_upload_path.unlink(missing_ok=True)
        logger.warning(f"Rejected track upload with invalid magic bytes for extension {raw_ext}")
        raise HTTPException(
            status_code=400,
            detail=f"File content does not match audio format '{raw_ext}' (invalid magic bytes)",
        )

    logger.info(f"Accepted local audio track upload {project_id} ({bytes_written} bytes)")

    proj_data = {
        "id": project_id,
        "track_id": project_id,
        "title": track_title,
        "artist": track_artist,
        "status": "queued",
        "progress": 0,
        "lines": [],
        "semitones": 0,
        "guide_volume": 0.0,
        "created_by": creator,
        "created_at": int(time.time()),
        "audio_url": f"/static/downloads/{project_id}.wav",
    }
    if quality:
        proj_data["separation_quality"] = quality
    # Kept until the song has its lines: an upload that turns out to be an album can still
    # be made as one song with them
    intake_lyrics.keep(proj_data, custom_lyrics)

    await run_in_threadpool(_register_upload, project_id, proj_data)

    bg_tasks.add_task(
        run_job,
        main_mod.run_local_pipeline,
        project_id,
        str(target_upload_path),
        track_title,
        track_artist,
        custom_lyrics,
    )
    return {"project_id": project_id, "status": "queued"}


def is_uploaded_song(proj: object) -> bool:
    """A song made from an uploaded file, and not one picked from an uploaded album (those
    are cut out of the album again)."""
    return (
        isinstance(proj, dict)
        and str(proj.get("id", "")).startswith("local_")
        and not proj.get("album_track")
        and not isinstance(proj.get("album"), dict)
    )


def kept_upload(project_id: str) -> Path | None:
    """The audio the server still has of an uploaded song: the WAV its pipeline made of the
    upload, else the upload as it was sent (a song stopped before it was converted)."""
    import backend.main as main_mod

    downloads_dir = getattr(main_mod, "DOWNLOADS_DIR", DOWNLOADS_DIR)
    names = [f"{project_id}.wav", *(f"{project_id}{ext}" for ext in sorted(ALLOWED_AUDIO_EXTS))]
    for name in names:
        path = downloads_dir / name
        try:
            if path.is_file() and path.stat().st_size > 0:
                return path
        except OSError:
            continue
    return None


UPLOAD_GONE = "The server no longer has this song's file. Upload it again."


def retry_uploaded_song(
    project_id: str, bg_tasks: BackgroundTasks, separation_quality: str | None = None
) -> dict:
    """Queues a failed or cancelled uploaded song again from the file the server kept, with
    its title, artist, owner and pasted lyrics. Raises HTTPException: 404 for no such song,
    409 for a song that is not an upload, is being made or is ready, or whose file is gone,
    507 and 503 like every route that starts new work."""
    import backend.main as main_mod

    if not PROJECT_ID_RE.fullmatch(project_id):
        raise HTTPException(status_code=404, detail="Project not found")
    proj = get_project_or_404(project_id)
    if not is_uploaded_song(proj):
        raise HTTPException(status_code=409, detail="This song did not come from an uploaded file.")
    if proj.get("status") not in ("error", "cancelled"):
        raise HTTPException(
            status_code=409,
            detail="This song is being made or is ready; there is nothing to retry.",
        )
    source = kept_upload(project_id)
    if source is None:
        raise HTTPException(status_code=409, detail=UPLOAD_GONE)
    ensure_free_space()
    ensure_not_draining()
    with PROJECTS_LOCK:
        previous = get_project_or_404(project_id)
        # Two presses at once: the first has queued it
        if previous.get("status") not in ("error", "cancelled"):
            return {"project_id": project_id, "status": previous.get("status")}
        if isinstance(previous.get("separation"), dict):
            # As a link's retry does: stems whose record is on the song alone keep it
            stems_dir = getattr(main_mod, "STEMS_DIR", STEMS_DIR)
            adopt_provenance(stems_dir / project_id, previous["separation"])
        title = previous.get("title") or f"Track {project_id}"
        artist = previous.get("artist") or "Unknown Artist"
        proj_data = {
            "id": project_id,
            "track_id": project_id,
            "title": title,
            "artist": artist,
            "status": "queued",
            "progress": 0,
            "lines": [],
            "semitones": 0,
            "guide_volume": 0.0,
            "created_by": previous.get("created_by") or "Friend",
            "created_at": previous.get("created_at") or int(time.time()),
            "audio_url": f"/static/downloads/{project_id}.wav",
        }
        quality = separation_quality or previous.get("separation_quality")
        if quality:
            proj_data["separation_quality"] = quality
        for key in ("duration", "album_whole", "intake_restarts"):
            if previous.get(key):
                proj_data[key] = previous[key]
        lyrics = intake_lyrics.kept(previous)
        intake_lyrics.keep(proj_data, lyrics)
        main_mod.active_cancellations[project_id] = threading.Event()
        main_mod.projects[project_id] = proj_data
        save_projects()
    bg_tasks.add_task(
        run_job, main_mod.run_local_pipeline, project_id, str(source), title, artist, lyrics
    )
    return {"project_id": project_id, "status": "queued"}


@router.post(
    "/api/project/{project_id}/retry-upload",
    summary="Start a failed uploaded song again from the file the server kept",
)
def retry_upload(project_id: str, bg_tasks: BackgroundTasks, req: UploadRetryRequest | None = None):
    """The upload is kept on the server once it is converted, so a song that failed later
    (the separation, a restart) does not have to be sent again. Answers 409 when the file is
    gone or the song is not a failed upload."""
    return retry_uploaded_song(project_id, bg_tasks, req.separation_quality if req else None)


def _register_upload(project_id: str, proj_data: dict) -> None:
    """Adds an uploaded song to the store under the lock: a save or a project list running
    meanwhile iterates the store."""
    import backend.main as main_mod

    with PROJECTS_LOCK:
        main_mod.active_cancellations.setdefault(project_id, threading.Event())
        main_mod.projects[project_id] = proj_data
        save_projects()
