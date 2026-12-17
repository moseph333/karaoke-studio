"""Export API router providing instant standalone .lrc/.ass subtitle and audio stem downloads."""

import logging
import os
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Response
from fastapi.responses import FileResponse

from backend.background_jobs import BUSY_PIPELINE_STATES
from backend.export_utils import build_content_disposition
from backend.project_analysis import chords_for_export, estimated_key
from backend.project_store import get_project_or_404
from backend.schemas import SheetResponse
from backend.services import sheet, vocal_parts
from backend.services.ass_generator import card_names, export_title
from backend.services.lyrics import LyricsService
from backend.services.stage_looks import LOOKS, is_known_look_id

logger = logging.getLogger("karaoke_backend")

router = APIRouter(tags=["exports"])


def format_timestamp(seconds: float) -> str:
    """Formats seconds into an [mm:ss.xx] timestamp tag, with the LRC export's formatter (a
    separate copy here printed 59.996 s as [00:60.00] instead of [01:00.00])."""
    return LyricsService.format_lrc_timestamp(seconds)


@router.get("/api/project/{project_id}/export/lrc")
def export_project_lrc(project_id: str):
    """Export project lyric lines as standard UTF-8 .lrc subtitle file."""
    import backend.main as main_mod

    proj = get_project_or_404(project_id)

    lines = proj.get("lines")
    if not lines or not isinstance(lines, list):
        raise HTTPException(status_code=400, detail="Project has no lyric lines to export")

    title = proj.get("title", "")
    artist = proj.get("artist", "")
    lrc_content = main_mod.lyrics_service.generate_lrc(lines, title=title, artist=artist)

    if not main_mod.lyrics_service.is_lrc(lrc_content):
        raise HTTPException(status_code=400, detail="Project has no lyric lines to export")

    headers = {
        "Content-Disposition": build_content_disposition(
            title=title,
            artist=artist,
            ext="lrc",
            fallback=proj.get("track_id") or proj.get("id") or "karaoke",
        )
    }

    return Response(
        content=lrc_content,
        media_type="text/plain; charset=utf-8",
        headers=headers,
    )


@router.get("/api/project/{project_id}/export/ass")
def export_project_ass(
    project_id: str,
    aspect_ratio: str = Query("16:9", description="Canvas aspect ratio: strictly '16:9' or '9:16'"),
    theme_id: str | None = Query(None, description="Stage look id"),
    primary_color: str | None = Query(
        None, description="Optional primary (sung) ASS or CSS hex color override"
    ),
    secondary_color: str | None = Query(
        None, description="Optional secondary (unsung) ASS or CSS hex color override"
    ),
    font_size_scale: float = Query(
        1.0, ge=0.5, le=3.0, description="Font size scale factor (0.5 to 3.0)"
    ),
    include_countdown: bool = Query(
        True, description="Include instrumental gap countdown cues in generated .ass script"
    ),
    include_chords: bool = Query(
        False, description="Include transposed chord progression cues in generated .ass script"
    ),
    semitones: int = Query(
        0,
        ge=-12,
        le=12,
        description="Pitch shift in semitones for chord transposition (-12 to +12)",
    ),
    sync_mode: str = Query(
        "word",
        description="Lyric synchronization mode: 'word' or 'line'",
    ),
    singer2_color: str | None = Query(
        None, description="Optional Singer 2 sung color (CSS hex or ASS) for duet lines"
    ),
    both_color: str | None = Query(
        None, description="Optional sung color (CSS hex or ASS) for lines sung by both singers"
    ),
):
    """Export synchronized Advanced SubStation Alpha (.ass) subtitles for a project.

    Supports aspect ratios ('16:9' or '9:16'), visual theme presets, progressive \\kf tags,
    line-by-line illumination mode, font size scaling, direct color overrides,
    and optional transposed chords on Layer 2.
    Does NOT require prior video rendering.
    """
    import backend.main as main_mod

    proj = get_project_or_404(project_id)

    # 1. Validate sync_mode
    clean_sync_mode = str(sync_mode or "word").strip().lower()
    if clean_sync_mode not in ("word", "line"):
        raise HTTPException(
            status_code=400,
            detail="Invalid sync_mode. Must be 'word' or 'line'",
        )

    # 2. Validate aspect_ratio
    if aspect_ratio not in ("16:9", "9:16"):
        raise HTTPException(
            status_code=400,
            detail="Invalid aspect ratio. Must be '16:9' or '9:16'",
        )

    # 3. Validate theme_id if provided: a look's id, or the id of a preset a look replaced
    # (a tab opened before the looks still sends those)
    if theme_id is not None and not is_known_look_id(theme_id):
        raise HTTPException(
            status_code=400,
            detail=f"Invalid theme_id '{theme_id}'. Must be one of: {list(LOOKS)}",
        )

    # 4. Pre-flight check: Active processing without lyrics cannot export
    if proj.get("status") in BUSY_PIPELINE_STATES and not proj.get("lines"):
        raise HTTPException(
            status_code=400,
            detail="Project lyrics are not ready for export",
        )

    lines = proj.get("lines")
    chords = chords_for_export(project_id, include_chords)

    if (not lines or not isinstance(lines, list)) and (not include_chords or not chords):
        raise HTTPException(status_code=400, detail="Project has no lyric lines to export")

    title = proj.get("title", "").strip()
    artist = proj.get("artist", "").strip()
    track_title = export_title(proj)
    card_title, card_artist = card_names(proj)

    # Empty colours count as not chosen: the stage look's (or the default) applies. The
    # duet colours come from the stage look panel.
    ass_content = main_mod.video_renderer.generate_ass_content(
        lines=lines or [],
        aspect_ratio=aspect_ratio,
        theme_id=theme_id,
        primary_color=primary_color or None,
        secondary_color=secondary_color or None,
        singer2_color=singer2_color or None,
        both_color=both_color or None,
        title=track_title,
        font_size_scale=font_size_scale,
        include_countdown=include_countdown,
        chords=chords,
        include_chords=include_chords,
        semitones=semitones,
        key=estimated_key(proj),
        sync_mode=clean_sync_mode,
        song_duration=proj.get("duration"),
        card_title=card_title,
        card_artist=card_artist,
        part_names=proj.get("part_names"),
        # A file to use elsewhere: everything that is text, without the progress line
        frame="subtitles",
    )

    headers = {
        "Content-Disposition": build_content_disposition(
            title=title,
            artist=artist,
            ext="ass",
            fallback=proj.get("track_id") or proj.get("id") or "karaoke",
        )
    }

    return Response(
        content=ass_content,
        media_type="text/x-ssa; charset=utf-8",
        headers=headers,
    )


def _sheet_of(project_id: str, semitones: int | None, capo: int, chords: str) -> dict[str, Any]:
    """The sheet model of a song, as the sheet page and the text download both take it.
    `semitones` defaults to the key set in Audio mix. Chords are the stored ones, else
    detected now; when they cannot be had (no audio, a detection that fails) the sheet has
    the lyrics alone. A song with neither lyrics nor chords has no sheet (400)."""
    proj = get_project_or_404(project_id)
    wanted = chords != "none"
    song_chords = chords_for_export(project_id, wanted) if wanted else (proj.get("chords") or [])
    lines = proj.get("lines")
    if (not lines or not isinstance(lines, list)) and not song_chords:
        raise HTTPException(status_code=400, detail="This song has no lyrics or chords yet")
    own = proj.get("semitones")
    song_semitones = own if isinstance(own, int) and -12 <= own <= 12 else 0
    model = sheet.build(
        proj,
        chords=song_chords,
        semitones=song_semitones if semitones is None else semitones,
        capo=capo,
        mode=chords,
    )
    model["song_semitones"] = song_semitones
    return model


_SEMITONES = Query(
    None,
    ge=-12,
    le=12,
    description="How far the sheet is moved from the song's own key, in semitones "
    "(default: the key set in Audio mix)",
)
_CAPO = Query(0, ge=0, le=sheet.CAPO_MAX, description="The fret a guitar's capo is on")
_CHORDS = Query(
    "plain",
    pattern="^(plain|full|none)$",
    description="plain: the detector's sevenths taken off; full: as stored; none: lyrics only",
)


@router.get(
    "/api/project/{project_id}/sheet",
    response_model=SheetResponse,
    summary="A song's chord and lyric sheet: sections, lines, each chord over its word",
)
def get_project_sheet(
    project_id: str,
    semitones: int | None = _SEMITONES,
    capo: int = _CAPO,
    chords: str = _CHORDS,
):
    """The sheet the sheet page draws (`/?sheet=<id>`): the song's lines in stanzas, each
    word with the chords that start on it, the breaks with the chords played through
    them, the key the sheet is written in and a capo that would give open shapes."""
    return _sheet_of(project_id, semitones, capo, chords)


@router.get("/api/project/{project_id}/export/chord-sheet")
def export_project_chord_sheet(
    project_id: str,
    semitones: int | None = _SEMITONES,
    capo: int = _CAPO,
    chords: str = _CHORDS,
):
    """The same sheet as a plain-text download: no time tags and no markup, chords over
    their words in a typeface whose letters are all one width."""
    model = _sheet_of(project_id, semitones, capo, chords)
    proj = get_project_or_404(project_id)
    title = str(proj.get("title") or "").strip() or "Track"
    kind = "Lyrics" if chords == "none" else "Chords"
    named = title if kind.lower().rstrip("s") in title.lower() else f"{title} ({kind})"
    headers = {
        "Content-Disposition": build_content_disposition(
            title=named,
            artist=str(proj.get("artist") or "").strip(),
            ext="txt",
            fallback=f"{project_id}_{kind.lower()}",
        )
    }
    return Response(
        content=sheet.as_text(model), media_type="text/plain; charset=utf-8", headers=headers
    )


def _get_audio_media_type(ext: str) -> str:
    ext_lower = ext.lower()
    if ext_lower == "wav":
        return "audio/wav"
    if ext_lower == "mp3":
        return "audio/mpeg"
    if ext_lower == "flac":
        return "audio/flac"
    if ext_lower in ("m4a", "aac"):
        return "audio/mp4"
    if ext_lower == "ogg":
        return "audio/ogg"
    return f"audio/{ext_lower}"


# Stem types of the vocal parts a song can be split into: the part and its file name suffix
_PART_STEMS = {
    "lead_vocals": ("lead", " (Lead Vocals)"),
    "backing_vocals": ("backing", " (Backing Vocals)"),
    "male_vocals": ("male", " (Male Vocals)"),
    "female_vocals": ("female", " (Female Vocals)"),
}


@router.get("/api/project/{project_id}/export/audio/{stem_type}")
def export_project_audio_stem(
    project_id: str,
    stem_type: str,
):
    """Export an audio stem (instrumental, vocals, master mix, or a vocal part the song has
    been split into) with RFC 6266 attachment header."""
    proj = get_project_or_404(project_id)

    if proj.get("status") not in ("ready",):
        raise HTTPException(status_code=400, detail="Project audio is not ready for export")

    if stem_type == "instrumental":
        file_path = proj.get("instrumental_path")
        suffix = " (Instrumental)"
    elif stem_type == "vocals":
        file_path = proj.get("vocals_path")
        suffix = " (Vocals)"
    elif stem_type == "master":
        file_path = proj.get("master_audio_path")
        suffix = " (Master Mix)"
    elif stem_type in _PART_STEMS:
        part, suffix = _PART_STEMS[stem_type]
        vocals_path = proj.get("vocals_path")
        parts = vocal_parts.current_parts(Path(vocals_path).parent) if vocals_path else {}
        file_path = str(parts[part]) if part in parts else None
    else:
        allowed = ", ".join(
            f"'{name}'" for name in ("instrumental", "vocals", "master", *_PART_STEMS)
        )
        raise HTTPException(
            status_code=400,
            detail=f"Invalid stem type '{stem_type}'. Allowed: {allowed}",
        )

    if not file_path or not os.path.isfile(file_path) or os.path.getsize(file_path) == 0:
        raise HTTPException(
            status_code=400,
            detail=f"Audio file for {stem_type} not found on disk",
        )

    ext = Path(file_path).suffix.lstrip(".").lower() or "wav"
    media_type = _get_audio_media_type(ext)
    raw_title = proj.get("title") or "Track"
    title = f"{raw_title}{suffix}".strip()
    artist = proj.get("artist", "")

    headers = {
        "Content-Disposition": build_content_disposition(
            title=title,
            artist=artist,
            ext=ext,
            fallback=f"{project_id}_{stem_type}",
        )
    }

    return FileResponse(
        path=file_path,
        media_type=media_type,
        headers=headers,
    )
