"""What a song's stems tell the studio, decided in one place: when its chords and vocal range
are detected and stored, which key it is in, and what its YouTube kit says.

The chord and vocal-range routes, the exports, the render and the intake pipelines all
call these. Detection runs outside PROJECTS_LOCK (it takes seconds); the result is stored
under it. A backfill keeps whatever another request stored meanwhile (the first writer
wins), so it never overwrites a concurrent backfill or the user's own chord edits; a
forced re-detection overwrites, unless it was given the value it replaces (`replacing`)
and the stored one has changed since, which keeps an edit made while it ran.

One analysis of each kind runs per song at a time (`_analysis_lock`). The intake pipelines
start theirs on a thread and open the studio without waiting for it, so a backfill the
studio asks for meanwhile waits for that run and returns its result instead of detecting
the same thing again.
"""

import logging
import os
import threading
from typing import Any

from backend.project_store import PROJECTS_LOCK, get_project_or_404, save_projects
from backend.services import melody, song_key
from backend.services.edit_revision import CHORDS_REV, bump
from backend.services.vocal_mix import any_vocal_kept

logger = logging.getLogger("karaoke_backend")


_UNSET = object()
_ANALYSIS_LOCKS: dict[tuple[str, str], threading.Lock] = {}
_ANALYSIS_LOCKS_GUARD = threading.Lock()


# One melody is worked out at a time across the server: the analyzer reads the whole stem
# into memory, and several long songs at once would not fit a small host
_MELODY_SLOT = threading.BoundedSemaphore(1)


def _analysis_lock(kind: str, project_id: str) -> threading.Lock:
    """The lock one song's analysis of one kind ("chords", "vocal_range", "melody") runs
    under."""
    with _ANALYSIS_LOCKS_GUARD:
        return _ANALYSIS_LOCKS.setdefault((kind, project_id), threading.Lock())


class StemMissing(Exception):
    """The audio an analysis needs is missing or empty."""


def usable_file(path: str | None) -> bool:
    return bool(path) and os.path.isfile(path) and os.path.getsize(path) > 0


def chord_source(proj: dict) -> str | None:
    """The audio chords are detected from: the instrumental, else the original track."""
    for field in ("instrumental_path", "audio_path"):
        if usable_file(proj.get(field)):
            return proj[field]
    return None


def estimated_key(proj: dict) -> str | None:
    """The song's key, as a player writes it: the one somebody chose, else the one its
    chords are in, else the vocal melody's guess (see ``services/song_key``)."""
    key = song_key.song_key(proj)
    return key["name"] if key else None


def detect_chords(audio_path: str) -> list[dict[str, Any]]:
    """The chord progression of a file, from the app's detector (tests replace it)."""
    import backend.main as main_mod

    detector = getattr(main_mod, "chord_detector", None)
    if detector is None:
        from backend.services.chord_detector import ChordDetector

        detector = ChordDetector()
    chords = detector.detect_chords(audio_path)
    if all(isinstance(chord, dict) for chord in chords):
        return chords
    return [chord.to_dict() if hasattr(chord, "to_dict") else dict(chord) for chord in chords]


def analyze_vocals(vocals_path: str) -> dict[str, Any]:
    """The vocal range and key of a vocal stem, from the app's analyser (tests replace it)."""
    import backend.main as main_mod

    return main_mod.vocal_analyzer.analyze_vocals(vocals_path)


def ensure_chords(
    project_id: str,
    *,
    force: bool = False,
    source: str | None = None,
    replacing: Any = _UNSET,
) -> list[dict[str, Any]]:
    """The song's chord progression: the stored one, else detected from `source` (default
    chord_source) and stored. With `force`, detected and stored again, unless `replacing`
    is given and the stored progression no longer equals it. Raises StemMissing when there
    is no usable audio."""
    with _analysis_lock("chords", project_id):
        proj = get_project_or_404(project_id)
        if not force and proj.get("chords") is not None:
            return proj["chords"]
        source = source or chord_source(proj)
        if not usable_file(source):
            raise StemMissing("instrumental stem missing or not ready")
        detected = detect_chords(source)
        with PROJECTS_LOCK:
            proj = get_project_or_404(project_id)
            current = proj.get("chords")
            edited = replacing is not _UNSET and current != replacing
            if (force and not edited) or current is None:
                proj["chords"] = detected
                bump(proj, CHORDS_REV)
                save_projects()
            return proj["chords"]


def chords_for_export(project_id: str, wanted: bool) -> list[dict[str, Any]]:
    """The chords an export or render passes on: the stored ones, else (when `wanted`)
    detected now. Without audio, or when detection fails, the export goes ahead without."""
    stored = get_project_or_404(project_id).get("chords")
    if stored is not None or not wanted:
        return stored if stored is not None else []
    try:
        return ensure_chords(project_id)
    except Exception as exc:
        logger.warning(f"Exporting {project_id} without chords: {exc}")
        return []


def ensure_vocal_range(
    project_id: str, *, force: bool = False, source: str | None = None
) -> dict[str, Any]:
    """The song's vocal range and key: the stored analysis, else analysed from `source`
    (default its vocal stem) and stored. With `force`, analysed and stored again. Raises
    StemMissing when there is no usable vocal stem."""
    # Before the lock: a lock is kept per id asked for, and an unknown id is not a song
    get_project_or_404(project_id)
    with _analysis_lock("vocal_range", project_id):
        proj = get_project_or_404(project_id)
        if not force and proj.get("vocal_range"):
            return proj["vocal_range"]
        source = source or proj.get("vocals_path")
        if not usable_file(source):
            raise StemMissing("isolated vocal stem missing or not ready")
        analysed = analyze_vocals(source)
        with PROJECTS_LOCK:
            proj = get_project_or_404(project_id)
            if force or not proj.get("vocal_range"):
                proj["vocal_range"] = analysed
                save_projects()
            return proj["vocal_range"]


def ensure_melody(project_id: str) -> dict[str, Any]:
    """The song's melody (see ``services/melody``): the one kept beside its stems while that
    is current, else worked out from the vocals now and kept. Nothing is stored on the song.
    Raises StemMissing when there is no usable vocal stem. Vocals that cannot be read as audio
    give an empty melody, which is not kept."""
    import backend.main as main_mod

    get_project_or_404(project_id)  # before the lock, as in ensure_vocal_range
    with _analysis_lock("melody", project_id):
        vocals = get_project_or_404(project_id).get("vocals_path")
        if not usable_file(vocals):
            raise StemMissing("isolated vocal stem missing or not ready")
        kept = melody.read_current(vocals)
        if kept is not None:
            return kept
        with _MELODY_SLOT:
            try:
                made = melody.build(vocals, main_mod.vocal_analyzer)
            except melody.Unreadable as exc:
                logger.warning(f"No melody for {project_id}: its vocals cannot be read ({exc})")
                return melody.empty()
            except melody.SourceChanged:
                # New vocals arrived mid-run: this melody is of the old ones. The next
                # request reads the new file
                logger.info(f"The vocals of {project_id} changed while its melody was read")
                return melody.empty()
        # Looked up again: a song deleted meanwhile gets a 404, and no file in a folder that
        # is gone
        get_project_or_404(project_id)
        melody.write(vocals, made)
        return melody.public(made)


def youtube_package(proj: dict) -> dict[str, Any]:
    """The YouTube kit for the song's video. It describes the key and guide vocal of the
    last render (render_settings), else the song's current ones: changing the key and then
    editing a lyric must not relabel a video rendered in the old key."""
    import backend.main as main_mod

    settings = proj.get("render_settings") or {}
    # A render's own vocal levels, never the song's later ones over a render that had none
    made_with = settings if settings else proj
    vocals_kept = any_vocal_kept(
        settings.get("guide_volume", proj.get("guide_volume", 0.0)), made_with.get("vocal_levels")
    )
    return main_mod.youtube_service.generate_youtube_package(
        title=proj.get("title", "Karaoke Track"),
        artist=proj.get("artist", "Artist"),
        lines=proj.get("lines", []),
        semitones=settings.get("semitones", proj.get("semitones", 0)),
        has_guide_vocal=vocals_kept,
        duration=proj.get("duration"),
    )


def refresh_youtube_package(proj: dict) -> None:
    """Rebuilds the stored YouTube kit after an edit, for a song that has one. Call with
    PROJECTS_LOCK held."""
    if "youtube_package" in proj:
        proj["youtube_package"] = youtube_package(proj)
