"""The demo song: a song the studio makes itself in about a second, so somebody new can try
the stage, the key, the timeline, practice and an export before their first real song has
been separated (which takes minutes).

It is the tune of `services/demo_tune.py` (synthesised: tones, not a recording, so there is
nothing to download and no licence to mind) written out as an ordinary song: the same
files in the same places a pipeline leaves them, the first master mix made by the mixer, the
vocal range read from its vocals by the analyser. Every route therefore treats it like any
other song, and deleting it removes its files.

There is one demo song per server (`DEMO_ID`), made by "Karaoke Studio" so it is nobody's own
song. Asked for again, the one that is there is opened; deleted, it can be made again.
"""

from __future__ import annotations

import copy
import logging
import threading
import time
from pathlib import Path
from typing import Any

from backend.config import DOWNLOADS_DIR, STEMS_DIR
from backend.master_audio import master_fields
from backend.project_analysis import ensure_vocal_range
from backend.project_store import (
    PROJECTS_LOCK,
    cleanup_project_disk_artifacts,
    ensure_free_space,
    find_project,
    save_projects,
)
from backend.services import demo_tune

logger = logging.getLogger("karaoke_backend")

DEMO_ID = "demo-song"
DEMO_TITLE = "Neon Skyline"
DEMO_ARTIST = "Demo song"
# Nobody's nickname: the demo is not one of anybody's own songs
DEMO_CREATED_BY = "Karaoke Studio"
COVER_COLORS = ((30, 27, 75), (219, 39, 119))

# One at a time: two presses of the button make one song, not two half-written ones
_MAKING = threading.Lock()


def _write_files(main_mod) -> dict[str, Path]:
    """The tune's audio and cover, where a pipeline would have left them."""
    downloads = Path(getattr(main_mod, "DOWNLOADS_DIR", DOWNLOADS_DIR))
    stems = Path(getattr(main_mod, "STEMS_DIR", STEMS_DIR)) / DEMO_ID
    lines = demo_tune.build_lines()
    instrumental = demo_tune.synth_instrumental()
    vocals = demo_tune.synth_vocals(lines)
    files = {
        "audio": downloads / f"{DEMO_ID}.wav",
        "vocals": stems / "vocals.wav",
        "instrumental": stems / "instrumental.wav",
        "cover": downloads / f"{DEMO_ID}.jpg",
    }
    demo_tune.write_stereo(files["instrumental"], instrumental)
    demo_tune.write_stereo(files["vocals"], vocals)
    demo_tune.write_stereo(files["audio"], instrumental + vocals * 0.8)
    demo_tune.make_cover(files["cover"], *COVER_COLORS)
    return files


def make_demo_song() -> tuple[dict[str, Any], bool]:
    """The demo song and whether this call made it. One that is already in the library is
    returned as it is (edited, in another key, mid-job: it is somebody's song to play with).

    Raises what `ensure_free_space` and a strict save raise (507 on a full disk); a song
    that could not be saved leaves no files behind."""
    import backend.main as main_mod

    with _MAKING:
        existing = find_project(DEMO_ID)
        if existing is not None:
            with PROJECTS_LOCK:
                return copy.deepcopy(existing), False

        ensure_free_space()
        try:
            files = _write_files(main_mod)
            # The song's first mix, as a pipeline makes it: the backing track alone
            master_path = main_mod.audio_mixer.mix_and_shift(
                instrumental_path=str(files["instrumental"]),
                vocals_path=str(files["vocals"]),
                semitones=0,
                guide_volume=0.0,
                output_filename=f"{DEMO_ID}_master.wav",
            )
            project: dict[str, Any] = {
                "id": DEMO_ID,
                "track_id": DEMO_ID,
                "status": "ready",
                "progress": 100,
                "title": DEMO_TITLE,
                "artist": DEMO_ARTIST,
                "duration": demo_tune.DURATION,
                "audio_url": f"/static/downloads/{DEMO_ID}.wav",
                "audio_path": str(files["audio"]),
                "vocals_url": f"/static/stems/{DEMO_ID}/vocals.wav",
                "vocals_path": str(files["vocals"]),
                "instrumental_url": f"/static/stems/{DEMO_ID}/instrumental.wav",
                "instrumental_path": str(files["instrumental"]),
                "thumbnail_url": f"/static/downloads/{DEMO_ID}.jpg",
                "thumbnail_path": str(files["cover"]),
                # The words and their times are the tune's own: nothing was looked up or
                # aligned, so no line carries an aligner's confidence
                "lines": demo_tune.build_lines(),
                "lyric_source": "custom",
                "is_synced": True,
                "lyric_timing": "source_word",
                "chords": demo_tune.build_chords(),
                # How its stems came to be, which the studio shows: no model separated them
                "separation": {
                    "preset": "custom",
                    "requested": "custom",
                    "label": "Made as two tracks, not separated",
                    "fallback_reason": None,
                    "separated_at": int(time.time()),
                },
                "semitones": 0,
                "guide_volume": 0.0,
                "created_by": DEMO_CREATED_BY,
                "created_at": int(time.time()),
                "render_status": "idle",
                "render_progress": 0,
                "demo": True,
                **master_fields(master_path),
            }
            with PROJECTS_LOCK:
                main_mod.projects[DEMO_ID] = project
                try:
                    save_projects(strict=True)
                except Exception:
                    main_mod.projects.pop(DEMO_ID, None)
                    raise
        except Exception:
            # Nothing half-made stays: neither a song without its files nor files without
            # their song (the cleanup takes the mix in the output folder too)
            cleanup_project_disk_artifacts(DEMO_ID, DEMO_ID)
            raise

    # The range "Suggest a key for my voice" works from, read from the vocals like any
    # song's. The song is ready without it: the studio asks for a missing one when it opens
    try:
        ensure_vocal_range(DEMO_ID, force=True, source=str(files["vocals"]))
    except Exception:
        logger.warning("Could not read the demo song's vocal range", exc_info=True)

    logger.info("Made the demo song")
    made = find_project(DEMO_ID) or project
    with PROJECTS_LOCK:
        return copy.deepcopy(made), True
