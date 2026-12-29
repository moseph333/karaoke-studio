"""Project management API router handling intake processing, project queries, metadata updates, lyric editing, audio mixing, cancellation, deletion, and YouTube metadata generation."""

import copy
import hashlib
import logging
import os
import subprocess
import threading
import time
import uuid
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse

from backend import demo_song, realignment, song_loop, vocal_split
from backend.album_pipeline import ALBUM_STATUS
from backend.background_jobs import (
    BUSY_PIPELINE_STATES,
    RENDER_ACTIVE_STATES,
    SEPARATION_JOB,
    job_active,
    run_job,
    settle_orphaned_intake,
    settle_orphaned_render,
)
from backend.config import DOWNLOADS_DIR, OUTPUT_DIR, STEMS_DIR
from backend.http_delivery import kept_file_response
from backend.master_audio import (  # noqa: F401 (the cache helpers are imported from here too)
    MIX_CACHE_MARKER,
    MIX_CACHE_VERSION,
    make_master_mix,
    mark_master_stale,
    master_fields,
    mix_cache_epoch,
    mix_filename,
    mix_version,
    prune_mix_cache,
    reusable_mix_path,
)
from backend.project_analysis import (
    StemMissing,
    ensure_chords,
    ensure_vocal_range,
    estimated_key,
    refresh_youtube_package,
    youtube_package,
)
from backend.project_store import (
    PROJECTS_LOCK,
    cleanup_project_disk_artifacts,
    ensure_free_space,
    find_project,
    get_project_or_404,
    merge_disk_projects,
    restore_on_failed_save,
    save_projects,
)
from backend.reseparation import cancel_key as reseparation_cancel_key
from backend.reseparation import settle_stale_job
from backend.schemas import (
    FAVORITES_MAX,
    TEXT_LIMITS,
    ChordsUpdateRequest,
    FavoriteRequest,
    KeyRecommendationRequest,
    KeyRecommendationResponse,
    LyricsReviewedRequest,
    LyricsUpdateRequest,
    MixRequest,
    ProcessRequest,
    ProjectChordsResponse,
    ProjectMetadataUpdate,
    RealignLyricsRequest,
    RenderRequest,
    VocalRangeData,
)
from backend.services import (
    intake_lyrics,
    remote_render,
    show_hold,
    song_bin,
    song_owner,
    uploaded_backgrounds,
    web_images,
)
from backend.services.edit_revision import (
    CHORDS_REV,
    LYRICS_REV,
    MIX_SEQ,
    bump,
    current,
    refuse_if_stale,
)
from backend.services.lyric_choice import was_heard, written_by_ear
from backend.services.lyric_sync import prepare_existing_lines, sync_lyrics
from backend.services.lyrics import (
    SEARCH_SILENT_DETAIL,
    SITES_SILENT_DETAIL,
    note_unanswered,
    noting_silence,
)
from backend.services.lyrics_review import lyrics_fingerprint, lyrics_reviewed
from backend.services.media_links import parse_media_link
from backend.services.separator import adopt_provenance
from backend.services.stage_looks import is_known_look_id, resolve_look
from backend.services.video_renderer import artwork_still, render_still
from backend.services.voice_parts import detect_voice_parts
from backend.services.waveform import (
    DEFAULT_BINS,
    MAX_BINS,
    MIN_BINS,
    WaveformUnavailable,
    compute_peaks,
)
from backend.update_drain import ensure_not_draining

logger = logging.getLogger("karaoke_backend")

router = APIRouter(tags=["projects"])

# A small cover's address stays the same while its picture can change (a song downloaded
# again), so a browser keeps one for a day and then asks whether it is still the one
COVER_CACHE = "private, max-age=86400"

# What the studio polls once a second while a job runs: the progress of the pipeline, a
# render and the background jobs, without the lyrics, chords and analysis of the full
# project. Every key is always present (None when unset), so a cleared field is visible.
STATUS_FIELDS = (
    "id",
    "status",
    "progress",
    "status_detail",
    "heartbeat",
    "elapsed_seconds",
    "eta_seconds",
    "error",
    "title",
    "artist",
    "thumbnail_url",
    "separation",
    "separation_quality",
    "render_status",
    "render_progress",
    "render_detail",
    "render_heartbeat",
    "render_elapsed_seconds",
    "render_eta_seconds",
    "render_error",
    "video_url",
    "separation_job",
    "sync_job",
    "vocal_split_job",
    "vocal_splits",
    "song_loop_job",
    "song_loop",
)


def _settle_stale_fields(proj: dict, active_cancellations: dict) -> bool:
    """Ends every job on the song that a previous server process left running (the intake, a
    render, a re-separation, a background re-alignment, a vocal split, a song loop), which
    would otherwise poll forever.
    True if any changed. Call with PROJECTS_LOCK held."""
    # Every settler runs, none short-circuits the others
    settled = [
        settle_orphaned_intake(proj, active_cancellations),
        settle_orphaned_render(proj, active_cancellations),
        settle_stale_job(proj, active_cancellations),
        realignment.settle_stale_job(proj, active_cancellations),
        vocal_split.settle_stale_job(proj, active_cancellations),
        song_loop.settle_stale_job(proj, active_cancellations),
    ]
    return any(settled)


def _settle_stale_jobs(proj: dict) -> None:
    """Ends the jobs a previous server process left running on one song, and saves if any."""
    import backend.main as main_mod

    if _settle_stale_fields(proj, main_mod.active_cancellations):
        save_projects()


def settle_all_stale_jobs() -> int:
    """Ends the jobs a previous server process left running on every song and saves once.
    Returns how many songs changed. Runs at startup (main.lifespan) and on every library read."""
    import backend.main as main_mod

    settled = 0
    with PROJECTS_LOCK:
        # A song stored under its id and its track_id is one dict: the second visit finds
        # nothing left to settle
        for proj in list(main_mod.projects.values()):
            if isinstance(proj, dict) and _settle_stale_fields(proj, main_mod.active_cancellations):
                settled += 1
        if settled:
            save_projects()
    return settled


def queue_song_from_link(
    req: ProcessRequest,
    bg_tasks: BackgroundTasks,
    *,
    created_via: str | None = None,
) -> dict:
    """Queue the normal intake for a song link. Used by the studio and by karaoke requests."""
    import backend.main as main_mod

    merge_disk_projects(main_mod.projects)

    # The song's track id: a YouTube video id, or one made from another site's link (the
    # validator has already refused links that are not one song)
    link = parse_media_link(req.url_or_id)
    video_id = link.track_id if link else main_mod.downloader.extract_video_id(req.url_or_id)
    # Checked and queued in one locked step: two requests for the same song at once (a double
    # click, two singers pasting the same link) both passed the check before either had
    # registered its run, and two pipelines then worked on the same files
    with PROJECTS_LOCK:
        if video_id:
            for p_id, p in list(main_mod.projects.items()):
                if p.get("id") == video_id or p.get("track_id") == video_id or p_id == video_id:
                    if p.get("status") in ("ready", ALBUM_STATUS):
                        # A ready song opens; an album opens its list of songs to pick from
                        logger.info(f"Returning {p.get('status')} project {p_id} for {video_id}")
                        return {"project_id": p.get("id", p_id), "status": p.get("status")}
                    elif p.get("status") in BUSY_PIPELINE_STATES:
                        # Verify task is genuinely running in memory, not a stale session artifact
                        is_active = (p_id in main_mod.active_cancellations) or (
                            video_id in main_mod.active_cancellations
                        )
                        if is_active:
                            logger.info(
                                f"Project {p_id} for {video_id} already in progress ({p.get('status')})"
                            )
                            return {"project_id": p.get("id", p_id), "status": p.get("status")}
                        logger.warning(
                            f"Project {p_id} was left in state '{p.get('status')}' from a previous server session. Resuming pipeline."
                        )

        # A song that is already ready or running costs no disk; a new intake downloads and
        # separates it
        ensure_free_space()
        ensure_not_draining()
        project_id = video_id if video_id else str(uuid.uuid4())[:8]
        previous = main_mod.projects.get(project_id)
        if isinstance(previous, dict) and isinstance(previous.get("separation"), dict):
            # A retry replaces the song, and with it the record of how its stems were made. Stems
            # from before records were kept beside them would then count as Fast and be made again
            stems_dir = getattr(main_mod, "STEMS_DIR", STEMS_DIR)
            audio_id = previous.get("track_id") or previous.get("id") or project_id
            adopt_provenance(stems_dir / audio_id, previous["separation"])
        proj_data = {
            "id": project_id,
            "status": "queued",
            "progress": 0,
            "lines": [],
            "semitones": 0,
            "guide_volume": 0.0,
            "created_by": req.created_by or "Friend",
            "created_at": int(time.time()),
        }
        if created_via:
            proj_data["created_via"] = created_via
        if video_id:
            proj_data["track_id"] = video_id
        if link:
            # Kept from the start, so a song whose download failed can be tried again by its link
            proj_data["url"] = link.url
        if req.separation_quality:
            proj_data["separation_quality"] = req.separation_quality
        # A song picked from the search is named from the start: the waiting screen, the
        # library row and a failure all say which song it is. The download's own details
        # replace these once it has them
        for key, value in (("title", req.title), ("artist", req.artist)):
            if value and value.strip():
                proj_data[key] = value.strip()
        # A song started again (Try again, or by the server after a restart) keeps what was
        # known of it: its name on the screens meanwhile, and the details a download reused
        # from disk may not be able to read again
        if isinstance(previous, dict):
            for key in ("title", "artist", "raw_title", "duration"):
                if key not in proj_data and previous.get(key):
                    proj_data[key] = previous[key]
        if isinstance(previous, dict) and previous.get("album_whole"):
            # An album being made as one song is tried again as one song
            proj_data["album_whole"] = True
        # Lyrics pasted with the link stay on the song until it has its lines. A song started
        # again gets the ones pasted for it the first time, unless this request brings its own
        lyrics = intake_lyrics.pasted(req.custom_lyrics)
        if lyrics is None and req.retry:
            lyrics = intake_lyrics.kept(previous)
        intake_lyrics.keep(proj_data, lyrics)
        cancel_event = threading.Event()
        main_mod.active_cancellations[project_id] = cancel_event
        if video_id and video_id != project_id:
            main_mod.active_cancellations[video_id] = cancel_event
        main_mod.projects[project_id] = proj_data
        save_projects()
    bg_tasks.add_task(
        run_job, main_mod.run_pipeline, project_id, req.url_or_id, lyrics or req.custom_lyrics
    )
    return {"project_id": project_id, "status": "queued"}


@router.post("/api/process")
def process_track(req: ProcessRequest, bg_tasks: BackgroundTasks):
    return queue_song_from_link(req, bg_tasks)


# What a library card shows. GET /api/projects?summary=1 returns only these (plus
# "summary": true), without each song's lines, word timings and chords.
SUMMARY_FIELDS = (
    "id",
    "track_id",
    "status",
    "progress",
    "title",
    "artist",
    "duration",
    "thumbnail_url",
    "created_by",
    "created_at",
    "favorited_by",
)


def lyrics_flag(proj: dict) -> str | None:
    """What the lyric check found wrong with a song's lyrics, for the host screen:
    ``other_song`` (doubt), ``other_version`` (lyric_version), or None. Lyrics written down
    from what was heard are what is sung, whatever the check said, and so are lyrics somebody
    marked as right (lyrics_review) until their words change."""
    if proj.get("lyric_source") == "heard" or lyrics_reviewed(proj):
        return None
    report = proj.get("sync_report")
    check = report.get("lyrics_check") if isinstance(report, dict) else None
    if not isinstance(check, dict):
        return None
    if check.get("doubt"):
        return "other_song"
    if check.get("other_version"):
        return "other_version"
    return None


def _project_summary(proj: dict) -> dict:
    summary = {field: proj[field] for field in SUMMARY_FIELDS if field in proj}
    flag = lyrics_flag(proj)
    if flag:
        summary["lyrics_flag"] = flag
    if proj.get("created_via"):
        summary["created_via"] = proj["created_via"]
    summary["summary"] = True
    return summary


@router.post("/api/demo-song", summary="Open the demo song, making it first if needed")
def open_demo_song():
    """The studio's demo song: a minute of synthesised music with word-timed lyrics, made on
    the spot (about a second, no download and no model), so there is a song to try before a
    first real one has been separated. One per server, made by "Karaoke Studio"; when it is
    already in the library that one is answered, whatever has been done to it since.

    Answers `{project_id, status, created}`. 507 when the disk is too full to make it."""
    project, created = demo_song.make_demo_song()
    return {"project_id": project["id"], "status": project.get("status"), "created": created}


@router.get("/api/projects")
def list_projects(
    scope: str | None = "all",
    user: str | None = None,
    summary: bool = Query(
        False,
        description=(
            "Return only what a library card shows (title, artist, artwork, status, creator) "
            'and mark each entry "summary": true. Fetch a song in full with '
            "GET /api/project/{id}."
        ),
    ),
):
    import backend.main as main_mod

    merge_disk_projects(main_mod.projects)

    # Snapshots, taken under the lock: workers update the stored projects while a response is
    # serialised, and a key added meanwhile failed it ("dictionary changed size")
    with PROJECTS_LOCK:
        settle_all_stale_jobs()
        snapshot = _project_summary if summary else copy.deepcopy
        return {
            pid: snapshot(p)
            for pid, p in main_mod.projects.items()
            if not (scope == "my" and user) or p.get("created_by") == user
        }


@router.get("/api/project/{project_id}")
def get_project(project_id: str):
    proj = get_project_or_404(project_id)
    with PROJECTS_LOCK:
        _settle_stale_jobs(proj)
        data = copy.deepcopy(proj)
    data["lyrics_rev"] = current(data, LYRICS_REV)
    data["chords_rev"] = current(data, CHORDS_REV)
    vocals = data.get("vocals_path")
    data["heard_lyrics"] = bool(vocals) and was_heard(vocals)
    return data


@router.get("/api/project/{project_id}/status")
def get_project_status(project_id: str):
    """The project's progress fields (STATUS_FIELDS), polled while a job runs."""
    proj = get_project_or_404(project_id)
    with PROJECTS_LOCK:
        _settle_stale_jobs(proj)
        return {field: copy.deepcopy(proj.get(field)) for field in STATUS_FIELDS}


@router.get(
    "/api/project/{project_id}/vocal-range",
    response_model=VocalRangeData,
    summary="Get project vocal range analysis with on-demand auto-backfill",
)
def get_vocal_range(project_id: str):
    """Returns the project's vocal range analysis, analysing its vocal stem first (without
    re-separating) if it has none yet."""
    try:
        return ensure_vocal_range(project_id)
    except StemMissing as exc:
        logger.warning(f"Vocal range analysis rejected for {project_id}: {exc}")
        raise HTTPException(
            status_code=400,
            detail="Cannot analyze vocal range: isolated vocal stem missing or not ready",
        ) from exc
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Vocal range analysis failed for {project_id}: {e}", exc_info=True)
        raise HTTPException(
            status_code=500, detail="Failed to analyze vocal range. See the server log for details."
        ) from e


@router.post(
    "/api/project/{project_id}/vocal-range",
    response_model=VocalRangeData,
    summary="Force re-analysis of project vocal range",
)
def reanalyze_vocal_range(project_id: str):
    """Forces re-analysis of the project's vocal stem and refreshes cached metadata."""
    try:
        return ensure_vocal_range(project_id, force=True)
    except StemMissing as exc:
        logger.warning(f"Forced vocal range re-analysis rejected for {project_id}: {exc}")
        raise HTTPException(
            status_code=400,
            detail="Cannot analyze vocal range: isolated vocal stem missing or not ready",
        ) from exc
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Vocal range re-analysis failed for {project_id}: {e}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail="Failed to re-analyze vocal range. See the server log for details.",
        ) from e


@router.post(
    "/api/project/{project_id}/recommend-key",
    response_model=KeyRecommendationResponse,
    summary="Recommend optimal pitch transposition for a target singer voice profile",
)
def recommend_key(project_id: str, req: KeyRecommendationRequest):
    """Recommends an integer semitone transposition within [-12, +12] that optimizes
    the song's vocal peaks and median range into the singer's target voice range.
    """
    import backend.main as main_mod

    try:
        vocal_range = ensure_vocal_range(project_id)
    except StemMissing as exc:
        raise HTTPException(
            status_code=400,
            detail="Cannot recommend key: vocal range analysis unavailable and vocal stem missing",
        ) from exc
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Vocal range analysis failed for {project_id}: {e}", exc_info=True)
        raise HTTPException(
            status_code=500, detail="Failed to analyze vocal range. See the server log for details."
        ) from e

    # Safe handling for unvoiced or silent audio
    if not vocal_range.get("is_voiced") or not vocal_range.get("lowest_note"):
        return {
            "recommended_semitones": 0,
            "projected_key": vocal_range.get("estimated_key", "Unknown"),
            "projected_low_note": None,
            "projected_high_note": None,
            "cost": 0.0,
            "is_in_range": True,
            "target_preset": req.target_voice_preset,
            "original_key": vocal_range.get("estimated_key", "Unknown"),
        }

    try:
        recommendation = main_mod.vocal_analyzer.recommend_key(
            song_vocal_range=vocal_range,
            target_voice_preset=req.target_voice_preset,
            custom_low_note=req.custom_low_note,
            custom_high_note=req.custom_high_note,
        )
        return recommendation
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Key recommendation failed for {project_id}: {e}", exc_info=True)
        raise HTTPException(
            status_code=500, detail="Failed to recommend key. See the server log for details."
        ) from e


def _detected_chords(project_id: str, force: bool = False) -> list[dict]:
    """ensure_chords for the chord routes: no usable audio is a 400, a failure a 500."""
    try:
        return ensure_chords(project_id, force=force)
    except StemMissing as exc:
        logger.warning(f"Chord detection rejected for project {project_id}: {exc}")
        raise HTTPException(
            status_code=400,
            detail="Cannot detect chords: instrumental stem missing or not ready",
        ) from exc
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Chord detection failed for {project_id}: {e}", exc_info=True)
        raise HTTPException(
            status_code=500, detail="Failed to detect chords. See the server log for details."
        ) from e


@router.get(
    "/api/project/{project_id}/chords",
    response_model=ProjectChordsResponse,
    summary="Get project harmonic chord progression with on-demand auto-backfill",
)
def get_project_chords(project_id: str, semitones: int = 0):
    """Returns the project's chord progression, detecting it from the instrumental (without
    re-separating) if it has none yet. Optionally transposed by `semitones`."""
    from backend.services.chord_detector import shown_key, write_chord

    if not (-12 <= semitones <= 12):
        raise HTTPException(
            status_code=422,
            detail=f"semitones must be in range [-12, 12], got {semitones}",
        )

    proj = get_project_or_404(project_id)
    chords = _detected_chords(project_id)
    key = estimated_key(proj)
    if semitones != 0:
        # As the stage, the video and the sheet write them. Unmoved, the chords come as
        # they are stored: that is what an edit sends back
        sounds_in = shown_key(key, semitones)
        chords = [
            {**c, "chord": write_chord(c["chord"], semitones, sounds_in)}
            if isinstance(c.get("chord"), str)
            else dict(c)
            for c in chords
        ]
    return ProjectChordsResponse(
        project_id=proj.get("id", project_id),
        chords=chords,
        estimated_key=key,
        detected=True,
        chords_rev=current(proj, CHORDS_REV),
    )


@router.post(
    "/api/project/{project_id}/chords",
    summary="Update project chord progression segments atomically with strict validation",
)
def update_project_chords_endpoint(project_id: str, req: ChordsUpdateRequest):
    """Atomically updates a project's chord progression segments.

    Enforces strict interval monotonicity: start < end for each chord,
    and end_i <= start_{i+1} across all consecutive segments. Non-overlapping
    intervals are strictly enforced; violations reject with HTTP 422.
    Persists atomically to projects.json under PROJECTS_LOCK.
    """
    proj = find_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    serialized_chords = [chord.model_dump() for chord in req.chords]

    with PROJECTS_LOCK:
        target_proj = get_project_or_404(project_id)
        refuse_if_stale(
            target_proj,
            CHORDS_REV,
            req.rev,
            "These chords were saved somewhere else. Reload the song to see them.",
        )
        with restore_on_failed_save(target_proj, ("chords", CHORDS_REV)):
            target_proj["chords"] = serialized_chords
            bump(target_proj, CHORDS_REV)
            save_projects(strict=True)

    return {
        "status": "ok",
        "project_id": target_proj.get("id", project_id),
        "chords_count": len(serialized_chords),
        "chords": target_proj["chords"],
        "chords_rev": current(target_proj, CHORDS_REV),
    }


@router.post(
    "/api/project/{project_id}/chords/detect",
    response_model=ProjectChordsResponse,
    summary="Force re-detection of project harmonic chord progression",
)
def force_redetect_chords(project_id: str):
    """Forces re-detection of the project's harmonic chord progression from the instrumental
    stem, overwriting any stored progression."""
    proj = get_project_or_404(project_id)
    if proj.get("status") in BUSY_PIPELINE_STATES:
        raise HTTPException(
            status_code=400,
            detail="Cannot detect chords: project processing is not complete",
        )

    chords = _detected_chords(project_id, force=True)
    return ProjectChordsResponse(
        project_id=proj.get("id", project_id),
        chords=chords,
        estimated_key=estimated_key(get_project_or_404(project_id)),
        detected=True,
    )


@router.patch("/api/project/{project_id}")
@router.post("/api/project/{project_id}/metadata")
def update_project_metadata(project_id: str, req: ProjectMetadataUpdate, request: Request):
    """Updates a project's title, artist, singer part names and/or the key set by hand.

    Persists changes atomically to projects.json under PROJECTS_LOCK and
    refreshes the embedded YouTube metadata package if present.

    A new title or artist is taken only from the nickname that made the song (`user`) or
    from the server's owner (403 otherwise); part names and the key are anybody's to set.
    """
    proj = find_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    if req.title is None and req.artist is None and req.part_names is None and req.key is None:
        raise HTTPException(
            status_code=400,
            detail="At least one of 'title', 'artist', 'part_names' or 'key' must be provided",
        )

    new_title = req.title.strip() if req.title is not None else None
    new_artist = req.artist.strip() if req.artist is not None else None

    if req.title is not None and not new_title:
        raise HTTPException(status_code=400, detail="Title cannot be empty")
    if req.artist is not None and not new_artist:
        raise HTTPException(status_code=400, detail="Artist cannot be empty")

    # A song's name is its maker's. A request that sends the title and artist as they are
    # (the studio's dialog sends both along with the part names) renames nothing
    renames = (new_title is not None and new_title != (proj.get("title") or "")) or (
        new_artist is not None and new_artist != (proj.get("artist") or "")
    )
    if renames:
        song_owner.require(proj, req.user, request, "rename")

    with PROJECTS_LOCK:
        # Looked up again under the lock, in case the song was deleted meanwhile
        proj = get_project_or_404(project_id)
        kept = ("title", "artist", "youtube_package", "part_names", "chosen_key")
        with restore_on_failed_save(proj, kept):
            if new_title is not None:
                proj["title"] = new_title
            if new_artist is not None:
                proj["artist"] = new_artist
            if req.part_names is not None:
                names = {**(proj.get("part_names") or {}), **req.part_names}
                names = {role: name for role, name in names.items() if name}
                if names:
                    proj["part_names"] = names
                else:
                    proj.pop("part_names", None)
            if req.key:
                proj["chosen_key"] = req.key
            elif req.key is not None:
                # Taken back: the key is read from the chords again
                proj.pop("chosen_key", None)

            refresh_youtube_package(proj)
            save_projects(strict=True)
        # A snapshot: jobs keep updating the stored project while the response is serialised
        return copy.deepcopy(proj)


@router.put(
    "/api/project/{project_id}/favorite",
    summary="Keep a song among someone's favourites, or drop it",
)
def set_project_favorite(project_id: str, req: FavoriteRequest):
    """Adds the nickname to the song's `favorited_by`, or takes it off. Favourites are kept
    under a nickname, like the songs somebody made (`created_by`): whoever uses that
    nickname, on any device, has the same ones. A nickname is told apart whatever its
    capitals, and is listed as it was first given.

    Answers `{project_id, favorite, favorited_by}`. 409 when the song's list is full."""
    with PROJECTS_LOCK:
        proj = get_project_or_404(project_id)
        names = [str(name) for name in proj.get("favorited_by") or []]
        key = req.user.casefold()
        kept = [name for name in names if name.casefold() != key]
        if not req.favorite:
            names = kept
        elif len(kept) == len(names):
            if len(names) >= FAVORITES_MAX:
                raise HTTPException(
                    status_code=409,
                    detail=f"This song is already a favourite of {FAVORITES_MAX} people.",
                )
            names.append(req.user)
        with restore_on_failed_save(proj, ("favorited_by",)):
            if names:
                proj["favorited_by"] = names
            else:
                proj.pop("favorited_by", None)
            save_projects(strict=True)
        return {
            "project_id": proj.get("id", project_id),
            "favorite": req.favorite,
            "favorited_by": names,
        }


@router.put(
    "/api/project/{project_id}/lyrics-reviewed",
    summary="Mark a song's lyrics as right, or take the mark off",
)
def set_lyrics_reviewed(project_id: str, req: LyricsReviewedRequest):
    """When the lyric check doubts a song's lyrics (another song's, or another version's)
    and somebody has listened and found them right: keeps a fingerprint of the saved lines'
    words as `lyrics_reviewed`, and the check's warning (the studio's check-up, the host
    screen's note) stays off until the words change. Re-timing leaves the mark; other words,
    a retyped, added or deleted line bring the warning back. `reviewed: false` takes the
    mark off.

    Answers `{project_id, lyrics_reviewed}`: the fingerprint, or null."""
    with PROJECTS_LOCK:
        proj = get_project_or_404(project_id)
        with restore_on_failed_save(proj, ("lyrics_reviewed",)):
            if req.reviewed:
                proj["lyrics_reviewed"] = lyrics_fingerprint(proj.get("lines"))
            else:
                proj.pop("lyrics_reviewed", None)
            save_projects(strict=True)
        return {
            "project_id": proj.get("id", project_id),
            "lyrics_reviewed": proj.get("lyrics_reviewed"),
        }


@router.post("/api/project/{project_id}/lyrics")
def update_lyrics(project_id: str, req: LyricsUpdateRequest):
    with PROJECTS_LOCK:
        proj = get_project_or_404(project_id)
        # A failed save answers an error and puts the old lines back in memory, so a reload
        # shows what projects.json holds instead of an edit the next restart would lose
        refuse_if_stale(
            proj,
            LYRICS_REV,
            req.rev,
            "These lyrics were saved somewhere else. Reload the song to see them.",
        )
        with restore_on_failed_save(
            proj, ("lines", "duration", "youtube_package", "master_stale", LYRICS_REV)
        ):
            proj["lines"] = [line.model_dump() for line in req.lines]
            bump(proj, LYRICS_REV)
            # A mix whose vocals follow the lines was made for the lines as they were
            mark_master_stale(proj)

            # Recalculate duration if lines expand beyond existing duration
            if req.lines:
                max_end = max(line.end_time for line in req.lines)
                # A stored duration can be None: yt-dlp does not know every video's length
                if max_end > (proj.get("duration") or 0.0):
                    proj["duration"] = max_end

            # The YouTube kit's chapters follow the lyrics
            refresh_youtube_package(proj)
            save_projects(strict=True)
        stale = bool(proj.get("master_stale"))
        rev = current(proj, LYRICS_REV)
    return {
        "status": "ok",
        "lines_count": len(req.lines),
        "master_stale": stale,
        "lyrics_rev": rev,
    }


@router.get("/api/project/{project_id}/lyrics/heard")
def get_heard_lyrics(project_id: str):
    """The words written down from what was heard sung, for a listing that is the wrong
    song or version. `available` is false when there is no transcript or too little was heard."""
    proj = get_project_or_404(project_id)
    vocals = proj.get("vocals_path")
    data = written_by_ear(vocals) if vocals else None
    if not data:
        return {"available": False, "lines": [], "lrc": "", "plain_lyrics": ""}
    return {
        "available": True,
        "lines": data["lines"],
        "lrc": data["lrc"],
        "plain_lyrics": data["plain_lyrics"],
    }


@router.get("/api/project/{project_id}/lyrics/candidates")
def get_lyric_candidates(
    project_id: str,
    track_name: str | None = None,
    artist_name: str | None = None,
):
    import backend.main as main_mod

    proj = find_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")

    query_title = (
        track_name if track_name is not None and track_name.strip() else proj.get("title", "")
    )
    query_artist = (
        artist_name if artist_name is not None and artist_name.strip() else proj.get("artist", "")
    )

    with noting_silence() as silent:
        found = main_mod.lyrics_service.search_lyrics(
            query_title, query_artist, proj.get("duration")
        )
    if not found and silent:
        # Not "no lyrics are listed for this": the site that lists them did not answer
        raise HTTPException(status_code=503, detail=SEARCH_SILENT_DETAIL)
    in_use = proj.get("lyric_source_id")
    return [{**cand, "in_use": in_use is not None and cand.get("id") == in_use} for cand in found]


@router.get("/api/project/{project_id}/voice-parts")
def get_voice_parts(project_id: str):
    """Which part sings each line, judged by voice on the vocal stem (voice_parts): the
    studio's "By voice" duet assignment. Nothing is saved; the studio applies it as an
    edit. With one voice, or voices too alike, ``detected`` is false and no parts come."""
    proj = find_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    vocals_path = proj.get("vocals_path")
    if not vocals_path or not os.path.isfile(vocals_path) or os.path.getsize(vocals_path) == 0:
        raise HTTPException(status_code=400, detail="The vocal stem is missing or not ready")
    lines = [line for line in proj.get("lines") or [] if isinstance(line, dict)]
    found = detect_voice_parts(vocals_path, lines)
    parts = (
        [
            {"id": line.get("id"), "singer": found.parts.get(i, "singer1")}
            for i, line in enumerate(lines)
        ]
        if found.detected
        else []
    )
    return {**found.report(), "parts": parts}


# What an in-request re-alignment writes on a song (store_aligned_lines and the route)
REALIGNED_FIELDS = (
    "lines",
    "voice_parts",
    "duration",
    "youtube_package",
    "lyric_timing",
    "lyric_source",
    "lyric_source_id",
    "is_synced",
    "sync_report",
)


@router.post("/api/project/{project_id}/realign-lyrics")
def realign_lyrics(
    project_id: str, req: RealignLyricsRequest, bg_tasks: BackgroundTasks, response: Response
):
    """Realigns project lyrics acoustically using existing vocal stem.

    Takes custom lyrics (LRC or plain text), an LRCLIB re-fetch, or the studio's current
    ``lines`` to re-time, and aligns the words against the existing isolated vocal stem
    without re-running separation. Answered within the request by the fast DSP aligner, or
    with ``background: true`` queued as a job (202, ``sync_job`` on the project) that runs
    the server's configured aligner, neural when available.
    """
    import backend.main as main_mod

    proj = find_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    pid = proj.get("id", project_id)

    vocals_path = proj.get("vocals_path")
    if not vocals_path or not os.path.isfile(vocals_path) or os.path.getsize(vocals_path) == 0:
        logger.warning(
            f"Lyric realignment rejected for {project_id}: vocals stem missing or empty ({vocals_path})"
        )
        raise HTTPException(
            status_code=400,
            detail="Cannot realign lyrics: isolated vocal stem missing or not ready",
        )

    has_custom = bool(req.custom_lyrics and req.custom_lyrics.strip())
    if not req.fetch_lrclib and not has_custom and not req.lines:
        raise HTTPException(
            status_code=400,
            detail="Must provide either custom_lyrics or fetch_lrclib=True",
        )

    with PROJECTS_LOCK:
        settled = [
            realignment.settle_stale_job(proj, main_mod.active_cancellations),
            vocal_split.settle_stale_job(proj, main_mod.active_cancellations),
        ]
        if any(settled):
            save_projects()
        if req.background:
            reason = realignment.conflict_reason(proj)
        elif realignment.job_is_active(proj) or job_active(proj, SEPARATION_JOB):
            # Either job would overwrite this result when it finishes
            reason = realignment.conflict_reason(proj)
        else:
            reason = None
    if reason:
        raise HTTPException(status_code=409, detail=reason)
    if req.background:
        # Answered within the request otherwise, so only the queued job waits for an update
        ensure_not_draining()

    try:
        if req.fetch_lrclib:
            mode = "lrclib"
            lyric_data = main_mod.lyrics_service.fetch_lyrics(
                proj.get("title", "Karaoke Track"),
                proj.get("artist", "Artist"),
                proj.get("duration"),
            )
        elif has_custom:
            mode = "custom"
            lyric_data = main_mod.lyrics_service.process_custom_lyrics(req.custom_lyrics or "")
            # Lyrics applied from the studio's list of LRCLIB versions say which one they are
            lyric_data["source_id"] = req.lyric_source_id
        else:
            mode = "lines"
            lines = prepare_existing_lines(
                [line.model_dump() for line in req.lines or []], keep_manual=req.keep_manual
            )
            lyric_data = {"lines": lines, "source": proj.get("lyric_source")}

        lines_to_align = lyric_data.get("lines") or []
        if not lines_to_align and lyric_data.get("unanswered"):
            # Not "no lyrics": the sites that would know did not answer
            raise HTTPException(status_code=503, detail=SITES_SILENT_DETAIL)
        if not lines_to_align:
            raise HTTPException(
                status_code=400,
                detail="No lyric lines found in provided input or LRCLIB response",
            )

        if req.background:
            with PROJECTS_LOCK:
                proj = find_project(pid)
                if not proj:
                    raise HTTPException(status_code=404, detail="Project not found")
                reason = realignment.conflict_reason(proj)
                if reason:
                    raise HTTPException(status_code=409, detail=reason)
                job = realignment.create_job(proj, mode)
                main_mod.active_cancellations[realignment.cancel_key(pid)] = threading.Event()
                save_projects()
            bg_tasks.add_task(
                run_job,
                realignment.run_realignment,
                pid,
                job["id"],
                lines_to_align,
                lyric_data,
                mode,
            )
            response.status_code = 202
            return {"status": "queued", "job": job}

        # Answered within the request, so the fast DSP aligner
        result = sync_lyrics(vocals_path, lines_to_align, lyric_data=lyric_data, engine="dsp")
        aligned_lines = result.lines

        with PROJECTS_LOCK:
            # Aligning took a while and the project dict may have been reloaded meanwhile
            proj = find_project(pid)
            if not proj:
                raise HTTPException(status_code=404, detail="Project not found")
            # The response reports the new lines as saved: a failed write answers 507 (or
            # 500) and puts the old ones back, so a reload never shows an unsaved timing
            with restore_on_failed_save(proj, (*REALIGNED_FIELDS, LYRICS_REV)):
                realignment.store_aligned_lines(proj, aligned_lines)
                if mode == "lines":
                    if proj.get("lyric_timing") in (None, "none"):
                        proj["lyric_timing"] = result.lyric_timing
                else:
                    proj["lyric_source"] = lyric_data.get("source", "custom")
                    proj["lyric_source_id"] = lyric_data.get("source_id")
                    proj["is_synced"] = lyric_data.get("synced", True)
                    proj["lyric_timing"] = result.lyric_timing
                    note_unanswered(proj, lyric_data)
                proj["sync_report"] = result.report
                save_projects(strict=True)

        return {
            "status": "ok",
            "lines": aligned_lines,
            "source": proj.get("lyric_source"),
            "is_synced": proj.get("is_synced"),
            "sync_report": result.report,
            "lyric_timing": proj.get("lyric_timing", result.lyric_timing),
            "lyrics_rev": current(proj, LYRICS_REV),
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Lyric realignment failed for {project_id}: {e}", exc_info=True)
        raise HTTPException(
            status_code=500, detail="Failed to realign lyrics. See the server log for details."
        ) from e


@router.post("/api/project/{project_id}/mix")
def mix_audio(project_id: str, req: MixRequest):
    import backend.main as main_mod

    proj = get_project_or_404(project_id)
    inst_path = proj.get("instrumental_path")
    if not inst_path or not os.path.isfile(inst_path) or os.path.getsize(inst_path) == 0:
        logger.warning(
            f"Pre-flight mix rejected for project {project_id}: instrumental stem missing or empty ({inst_path})"
        )
        raise HTTPException(status_code=400, detail="Instrumental stem not ready yet")

    track_id = proj.get("track_id") or proj.get("id") or "track"
    vocal_levels = req.vocal_levels.stored() if req.vocal_levels else {}

    # Claim this request's place before the mix runs, so a later request that finishes
    # first is not overwritten by this one
    with PROJECTS_LOCK:
        proj = get_project_or_404(project_id)
        seq = bump(proj, MIX_SEQ)

    # Key / guide changes revisit the same few combinations: a render that is still newer
    # than its stems is reused instead of re-running FFmpeg
    output_dir = getattr(main_mod, "OUTPUT_DIR", OUTPUT_DIR)
    master_path = make_master_mix(proj, req.semitones, req.guide_volume, vocal_levels)

    # Outside the lock: making the streamed copy can run an AAC encode
    fields = master_fields(master_path)
    with PROJECTS_LOCK:
        # Looked up again: a song deleted during the mix gets a 404, not a write to a dict
        # that is no longer stored
        proj = get_project_or_404(project_id)
        if current(proj, MIX_SEQ) != seq:
            return {
                "status": "ok",
                "master_audio_url": proj.get("master_audio_url"),
                "superseded": True,
            }
        with restore_on_failed_save(
            proj,
            (
                "master_audio_path",
                "master_audio_url",
                "semitones",
                "guide_volume",
                "vocal_levels",
                "master_stale",
                MIX_SEQ,
            ),
        ):
            proj.update(fields)
            proj["semitones"] = req.semitones
            proj["guide_volume"] = req.guide_volume
            if vocal_levels:
                proj["vocal_levels"] = vocal_levels
            else:
                proj.pop("vocal_levels", None)
            # Lines saved while this mix was being made may have moved under it
            mark_master_stale(proj)
            save_projects(strict=True)

    # Only once the new master is saved, and outside the lock: keeps the song's most recently
    # used mixes and deletes the rest (never raises)
    prune_mix_cache(output_dir, track_id, inst_path, proj.get("vocals_path"), keep=master_path)
    return {"status": "ok", "master_audio_url": fields["master_audio_url"]}


@router.get("/api/project/{project_id}/waveform")
def get_project_waveform(
    project_id: str,
    bins: int = Query(DEFAULT_BINS, ge=MIN_BINS, le=MAX_BINS, description="Number of peaks"),
):
    """Loudness overview of the audio the studio plays (normalized 0-1 peaks).

    Prefers the current master mix, then the instrumental stem, then the original upload;
    results are cached until the file changes.
    """
    proj = get_project_or_404(project_id)
    candidates = (
        ("master", proj.get("master_audio_path")),
        ("instrumental", proj.get("instrumental_path")),
        ("original", proj.get("audio_path")),
    )
    for source, path in candidates:
        if not path or not os.path.isfile(path):
            continue
        try:
            peaks, duration = compute_peaks(path, bins)
        except WaveformUnavailable as exc:
            logger.info(f"Waveform source {source} unusable for {project_id}: {exc}")
            continue
        return {
            "project_id": project_id,
            "source": source,
            "bins": len(peaks),
            "duration": duration,
            "peaks": peaks,
        }
    raise HTTPException(
        status_code=409, detail="Waveform is not available until the audio is ready"
    )


@router.get("/api/project/{project_id}/backdrop")
def get_project_backdrop(
    request: Request,
    project_id: str,
    aspect: Literal["16:9", "9:16"] = Query("16:9", description="Video format"),
    drift: bool = Query(False, description="The larger still the drifting style pans across"),
    look: str | None = Query(None, description="Stage look id: the art as that look treats it"),
):
    """The song's cover art exactly as video exports draw it (filled and treated the look's
    way; blurred and darkened without a look), so the stage preview shows the same image
    instead of imitating it. An unknown look is answered with 400.

    Rendered once per thumbnail and size into the output folder, under the project's prefix so
    deleting the project removes it, and kept and sent as WebP (a PNG only where Pillow cannot
    write one). A browser asks every time whether its copy is still the one and is told so
    without the picture being sent again.
    """
    import backend.main as main_mod

    proj = get_project_or_404(project_id)
    thumbnail = proj.get("thumbnail_path")
    if not thumbnail or not os.path.isfile(thumbnail):
        raise HTTPException(status_code=404, detail="This song has no cover art")
    if look is not None and not is_known_look_id(look):
        raise HTTPException(status_code=400, detail=f"Unknown look '{look}'")
    look_id = resolve_look(look)[0]["id"] if look else None
    width, height = (1080, 1920) if aspect == "9:16" else (1920, 1080)
    width, height, chain = artwork_still(width, height, drift=drift, look_id=look_id)

    source = Path(thumbnail)
    info = source.stat()
    key = f"{chain}|{source.resolve()}|{info.st_mtime_ns}|{info.st_size}"
    digest = hashlib.sha256(key.encode()).hexdigest()[:12]
    # Each look keeps its own still, so asking for one look's never deletes another's
    kind = f"backdrop-{look_id}" if look_id else "backdrop"
    prefix = f"{Path(str(proj.get('id') or project_id)).name}_{kind}_{width}x{height}_"
    output_dir = Path(getattr(main_mod, "OUTPUT_DIR", OUTPUT_DIR))
    still = output_dir / f"{prefix}{digest}.png"
    target = still.with_suffix(".webp")
    if not target.is_file() and not still.is_file():
        scratch = output_dir / f"{prefix}{uuid.uuid4().hex[:8]}.tmp.png"
        try:
            render_still(source, chain, scratch)
            os.replace(scratch, still)
        except (RuntimeError, OSError, subprocess.SubprocessError) as exc:
            scratch.unlink(missing_ok=True)
            logger.warning(f"Could not prepare the backdrop for {project_id}: {exc}")
            raise HTTPException(status_code=500, detail="Could not prepare the cover art") from exc
        # Stills made for an earlier thumbnail are never served again. Another request's
        # unfinished scratch file is left alone, and so is this still's own WebP: a request
        # beside this one may have made it meanwhile and be sending it now, and deleting it
        # under that response cut the picture off (the browser's ERR_CONTENT_LENGTH_MISMATCH)
        for stale in output_dir.glob(f"{prefix}*"):
            if stale not in (still, target) and ".tmp." not in stale.name:
                stale.unlink(missing_ok=True)
    if not target.is_file():
        # FFmpeg writes the still as a PNG of the whole frame; the browser is sent a WebP a
        # tenth of that size. A PNG found here alone is one this just made, or one kept by a
        # version that served it as it was
        try:
            web_images.as_webp(still, target)
        except web_images.ImageUnavailable as exc:
            # Unless a request beside this one has just made it and taken the PNG away
            if not target.is_file():
                logger.warning(f"Serving the backdrop of {project_id} as PNG: {exc}")
                return FileResponse(
                    still, media_type="image/png", headers={"Cache-Control": "no-cache"}
                )
    # Only the WebP is kept, also when a request beside this one made it while this one's
    # PNG was being drawn
    still.unlink(missing_ok=True)
    return kept_file_response(request, target, "image/webp", "no-cache")


def _cover_picture(proj: dict) -> Path | None:
    """The file of a song's cover art: its `thumbnail_path`, else the file its address
    (`thumbnail_url`) names in the downloads folder. The lists drew a cover from the address
    alone before the small covers, so a song that records only that (or whose recorded path
    is from before the data folder moved) must keep its picture."""
    import backend.main as main_mod

    recorded = proj.get("thumbnail_path")
    if recorded and os.path.isfile(recorded):
        return Path(recorded)
    address = str(proj.get("thumbnail_url") or "")
    if address.startswith("/static/downloads/"):
        downloads = Path(getattr(main_mod, "DOWNLOADS_DIR", DOWNLOADS_DIR))
        named = downloads / Path(address).name
        if named.is_file():
            return named
    return None


@router.get("/api/project/{project_id}/cover")
def get_project_cover(
    request: Request,
    project_id: str,
    size: Literal["96", "192"] = Query("96", description="Side of the square, in pixels"),
):
    """The song's cover art as a small square, for lists and headers: the middle of the
    picture at 96 or 192 px, a few kB where the downloaded picture is around a hundred.

    Made once per picture and size into the output folder, under the project's prefix so
    deleting the project removes it. A picture Pillow cannot read is sent as it is.
    """
    import backend.main as main_mod

    proj = get_project_or_404(project_id)
    source = _cover_picture(proj)
    if source is None:
        raise HTTPException(status_code=404, detail="This song has no cover art")
    info = source.stat()
    key = f"{web_images.COVER_QUALITY}|{source.resolve()}|{info.st_mtime_ns}|{info.st_size}"
    digest = hashlib.sha256(key.encode()).hexdigest()[:12]
    prefix = f"{Path(str(proj.get('id') or project_id)).name}_cover_{size}_"
    output_dir = Path(getattr(main_mod, "OUTPUT_DIR", OUTPUT_DIR))
    target = output_dir / f"{prefix}{digest}.webp"
    if not target.is_file():
        try:
            web_images.square_cover(source, int(size), target)
        except web_images.ImageUnavailable as exc:
            logger.warning(f"Serving the cover of {project_id} as downloaded: {exc}")
            return FileResponse(source, headers={"Cache-Control": COVER_CACHE})
        for stale in output_dir.glob(f"{prefix}*"):
            if stale != target and ".tmp." not in stale.name:
                stale.unlink(missing_ok=True)
    return kept_file_response(request, target, "image/webp", COVER_CACHE)


def queue_video_render(project_id: str, req: RenderRequest) -> None:
    """Mark a song's video as queued, the same way POST /render does.

    Raises HTTPException 409 when a render is already running, 400 when the stems are
    not ready, and the usual 507/503 when the disk or an update drain refuses new work.
    """
    import backend.main as main_mod

    render_key = f"{project_id}_render"
    # Checked and queued in one locked step: two requests at once (a double click, another
    # tab) both passed the check before either registered its render, and ran two FFmpeg
    # encodes into the same files
    with PROJECTS_LOCK:
        proj = get_project_or_404(project_id)
        # run_video_render removes this event when it ends; a set one is a cancelled render
        # still stopping, which the new render replaces and waits for
        running = main_mod.active_cancellations.get(render_key)
        if running is not None and not running.is_set():
            raise HTTPException(
                status_code=409, detail="A video is already rendering for this song"
            )
        inst_path = proj.get("instrumental_path")
        if not inst_path or not os.path.isfile(inst_path) or os.path.getsize(inst_path) == 0:
            logger.warning(
                f"Pre-flight render rejected for project {project_id}: instrumental stem missing or empty ({inst_path})"
            )
            raise HTTPException(
                status_code=400,
                detail="Cannot render video: instrumental stem not ready",
            )
        # Before the event is registered: a refused render must not leave one behind, or
        # every later render would answer 409
        ensure_free_space()
        ensure_not_draining()
        logger.info(
            f"Queuing video render for project {project_id} (aspect_ratio={req.aspect_ratio}, semitones={req.semitones})"
        )
        # The event exists whenever "queued" can be seen. Always a new one: the set event
        # of a cancelled render would cancel this render before it started
        main_mod.active_cancellations[render_key] = threading.Event()
        proj["render_status"] = "queued"
        proj["render_progress"] = 5
        proj["render_detail"] = "Queueing render job..."
        proj["render_eta_seconds"] = 45
        proj["render_heartbeat"] = int(time.time() * 1000)
        save_projects()
        # Held from here, not from when the render reaches FFmpeg: the studio may let go
        # of the upload while the render waits behind other jobs
        uploaded_backgrounds.hold(req.custom_bg_id)


@router.post("/api/project/{project_id}/render")
def render_video(project_id: str, req: RenderRequest, bg_tasks: BackgroundTasks):
    queue_video_render(project_id, req)
    bg_tasks.add_task(run_job, run_render_job, project_id, req)

    return {"status": "queued"}


def run_render_job(project_id: str, req: RenderRequest) -> None:
    """The render a request queued, ending the hold that request took on its uploaded
    background however the render ends."""
    import backend.main as main_mod

    try:
        main_mod.run_video_render(project_id, req)
    finally:
        uploaded_backgrounds.release(req.custom_bg_id)


@router.post("/api/render/warmup", status_code=202)
def warm_up_render(bg_tasks: BackgroundTasks):
    """Start a cloud CPU while the export options are chosen (RENDER_REMOTE=modal and
    RENDER_REMOTE_PREWARM on). The Export dialog calls this when it opens; the work happens
    after the response, and nothing happens when exports render here."""
    cloud = remote_render.prewarm_enabled() and remote_render.enabled()
    if cloud:
        bg_tasks.add_task(remote_render.warm_up)
    return {"status": "warming" if cloud else "local"}


@router.post("/api/project/{project_id}/cancel")
def cancel_project(project_id: str):
    """Cancels the song's intake if one is running. Only the cancel events a running job
    registered are set, and the status changes only while the intake is busy: a cancel that
    arrives once the song is ready (a race, or a second tab) leaves it ready, and leaves no
    set event behind for a later job to trip over. cancelled says whether anything was."""
    import backend.main as main_mod

    # The signal goes out at once; the status is written under the lock
    _signal_cancel(main_mod.active_cancellations, project_id)
    with PROJECTS_LOCK:
        proj = find_project(project_id)
        busy = bool(proj) and proj.get("status") in BUSY_PIPELINE_STATES
        if proj:
            for key in (proj.get("id"), proj.get("track_id")):
                if key and key != project_id:
                    _signal_cancel(main_mod.active_cancellations, key)
        if busy:
            proj["status"] = "cancelled"
            proj["status_detail"] = "Processing cancelled by user"
            proj["progress"] = 0
            save_projects()
    return {"status": "ok", "cancelled": busy}


@router.post("/api/project/{project_id}/cancel-render")
def cancel_render(project_id: str):
    """Cancels the song's render if one is queued or running, on the same terms as
    cancel_project: a render that already finished keeps its result, and the next render
    does not start out cancelled."""
    import backend.main as main_mod

    # The signal goes out at once; the status is written under the lock
    _signal_cancel(main_mod.active_cancellations, f"{project_id}_render")
    with PROJECTS_LOCK:
        proj = find_project(project_id)
        busy = bool(proj) and proj.get("render_status") in RENDER_ACTIVE_STATES
        if proj:
            for key in (proj.get("id"), proj.get("track_id")):
                if key and key != project_id:
                    _signal_cancel(main_mod.active_cancellations, f"{key}_render")
        if busy:
            proj["render_status"] = "idle"
            proj["render_detail"] = "Rendering cancelled by user"
            proj["render_progress"] = 0
            save_projects()
    return {"status": "ok", "cancelled": busy}


def _signal_cancel(active_cancellations: dict, key: str) -> None:
    """Sets the cancel event a job registered under key, if there is one. Never creates one:
    an event made here would outlive the job it was meant for and cancel the next."""
    event = active_cancellations.get(key)
    if event is not None:
        event.set()


# What a delete answers when even its retried save fails: unlike an edit, half of it happened
DELETE_SAVE_FAILED_DETAIL = (
    "The song's files were removed, but the library could not be updated because the "
    "server's disk is full. Tell the person who runs this server."
)


def _remove_stored_song(projs: dict, pid: str, tid: str | None) -> None:
    """Removes a song from the store, under its id and any alias. Call with PROJECTS_LOCK
    held."""
    keys_to_remove = {
        k
        for k, v in projs.items()
        if k == pid
        or (isinstance(v, dict) and v.get("id") == pid)
        or (tid and k == tid and isinstance(v, dict) and v.get("id") == pid)
    }
    for k in keys_to_remove:
        projs.pop(k, None)


@router.delete("/api/project/{project_id}")
def delete_project(
    project_id: str,
    request: Request,
    user: str | None = Query(
        default=None,
        max_length=TEXT_LIMITS["singer"],
        description="The nickname the request comes from. A song is deleted only by the "
        "nickname that made it, or by the server's owner (403 otherwise)",
    ),
):
    import backend.main as main_mod

    proj = find_project(project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Project not found")
    song_owner.require(proj, user, request, "delete")
    # A show that is on is about to sing it, or is singing it now
    held = show_hold.reason(proj, show_hold.DELETE)
    if held:
        raise HTTPException(status_code=409, detail=held)

    pid = proj.get("id", project_id)
    tid = proj.get("track_id")

    # 1. Signal cancellation for any active background jobs
    cancel_keys = {
        pid,
        f"{pid}_render",
        reseparation_cancel_key(pid),
        realignment.cancel_key(pid),
        vocal_split.cancel_key(pid),
        song_loop.cancel_key(pid),
    }
    if tid:
        cancel_keys.add(tid)
        cancel_keys.add(f"{tid}_render")

    for key in cancel_keys:
        event = main_mod.active_cancellations.get(key)
        if event is not None:
            event.set()

    # 2. Atomic state removal from projects and disk store under PROJECTS_LOCK
    with PROJECTS_LOCK:
        _remove_stored_song(main_mod.projects, pid, tid)
        saved = save_projects()

    # 3. The song's files: a finished song is kept in the bin for a week, where the owner can
    # bring it back (services/song_bin); anything else, and a song that could not be moved
    # there, is removed from the disk
    # (not when the library could not be saved: that is a full disk, and only removing the
    # files makes the room the retry below needs)
    binned = song_bin.put(proj, song_owner.who(user, request)) if saved else None
    if not binned:
        cleanup_project_disk_artifacts(pid, tid, proj)

    if not saved:
        # projects.json still lists the song (usually a full disk, which the cleanup has just
        # made room on). A reload from disk during the cleanup may have brought it back into
        # memory, so it is removed again before the retry; a second failure answers 507.
        with PROJECTS_LOCK:
            _remove_stored_song(main_mod.projects, pid, tid)
            try:
                save_projects(strict=True)
            except HTTPException as e:
                if e.status_code != 507:
                    raise
                # The edit message ("it was not saved") would be wrong: the files are gone
                raise HTTPException(status_code=507, detail=DELETE_SAVE_FAILED_DETAIL) from e

    logger.info(
        f"Deleted song {pid} ({proj.get('artist') or '?'} - {proj.get('title') or '?'}), "
        f"made by {song_owner.maker(proj)}, for {song_owner.who(user, request)}"
        + (f"; kept in the bin as {binned}" if binned else "")
    )
    return {
        "status": "deleted",
        "project_id": pid,
        "message": f"Project {project_id} deleted successfully",
        # How many days the owner can still bring it back; 0 when it is gone for good
        "kept_days": song_bin.keep_days() if binned else 0,
    }


@router.get("/api/project/{project_id}/youtube-package")
def get_youtube_package(project_id: str):
    return youtube_package(get_project_or_404(project_id))
