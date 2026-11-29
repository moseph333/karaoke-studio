"""Seed a self-contained demo workspace for local UI development and screenshots.

Generates synthetic (royalty-free) stems, album art (the tune of
``backend/services/demo_tune.py``) and a ``projects.json`` with:

* ``demo`` - a ready duet song with word timings, chords, a vocal range, Balanced stems
  and auto-aligned lyrics with per-line confidence (one line flagged for review),
* ``demo_processing`` - a song mid-way through stem separation,
* ``demo_error`` - a failed import,
* ``demo_album`` - a whole album pasted as one link, resting as its song list, with
  ``demo_album-t02`` made from it,
* a few extra ready songs so the library grid has content.

Usage::

    KARAOKE_DATA_DIR=/tmp/karaoke-demo python -m backend.tools.seed_demo

No network access, Demucs or model weights are required.
"""

from __future__ import annotations

import json
import time

from backend.config import DATA_DIR, DOWNLOADS_DIR, OUTPUT_DIR, STEMS_DIR
from backend.services import demo_tune
from backend.services.demo_tune import (
    DURATION,
    build_chords,
    make_cover,
    synth_instrumental,
    synth_vocals,
    write_stereo,
)

# Per-line sync confidence for the demo song (the 0.52 line shows up under "Needs review")
LINE_CONFIDENCE = [0.94, 0.91, 0.88, 0.9, 0.86, 0.83, 0.52, 0.89, 0.92, 0.87, 0.9, 0.79]

PRESET_LABELS = {
    "fast": "Fast · Demucs",
    "balanced": "Balanced · Mel-Band RoFormer",
}


def build_lines() -> list[dict]:
    """The tune's lines as an aligner would have left them: each with a confidence."""
    lines = demo_tune.build_lines()
    for idx, line in enumerate(lines):
        confidence = LINE_CONFIDENCE[idx % len(LINE_CONFIDENCE)]
        line["confidence"] = confidence
        line["align_method"] = "ctc" if confidence >= 0.6 else "dsp"
    return lines


def sync_report(lines: list[dict]) -> dict:
    confidences = [line["confidence"] for line in lines]
    methods = [line["align_method"] for line in lines]
    return {
        "version": 1,
        "engine": "ctc",
        "requested_engine": "auto",
        "fallback_reason": None,
        "lyric_source": "custom",
        "source_timing": "none",
        "global_offset": None,
        "lines_total": len(lines),
        "lines_ctc": methods.count("ctc"),
        "lines_dsp": methods.count("dsp"),
        "lines_lrc": 0,
        "lines_fallback": 0,
        "lines_manual": 0,
        "low_confidence_lines": sum(1 for c in confidences if c < 0.6),
        "mean_confidence": round(sum(confidences) / len(confidences), 3),
        "elapsed_seconds": 41.7,
        "aligned_at": int(time.time()),
    }


def ready_project(
    pid: str,
    title: str,
    artist: str,
    cover: str,
    lines: list[dict],
    quality: str = "fast",
    auto_aligned: bool = False,
) -> dict:
    now = time.time()
    if not auto_aligned:
        # Timing that came with LRCLIB lyrics carries no aligner confidence
        lines = [
            {k: v for k, v in line.items() if k not in ("confidence", "align_method")}
            for line in lines
        ]
    project = {
        "id": pid,
        "track_id": "demo",
        "status": "ready",
        "progress": 100,
        "title": title,
        "artist": artist,
        "duration": DURATION,
        "audio_url": "/static/downloads/demo.wav",
        "vocals_url": "/static/stems/demo/vocals.wav",
        "instrumental_url": "/static/stems/demo/instrumental.wav",
        "master_audio_url": "/static/output/demo_master.wav",
        "thumbnail_url": f"/static/downloads/{cover}",
        # Disk paths let path-based endpoints (waveform, mix, exports) work on the demo
        "audio_path": str(DOWNLOADS_DIR / "demo.wav"),
        "vocals_path": str(STEMS_DIR / "demo" / "vocals.wav"),
        "instrumental_path": str(STEMS_DIR / "demo" / "instrumental.wav"),
        "master_audio_path": str(OUTPUT_DIR / "demo_master.wav"),
        "thumbnail_path": str(DOWNLOADS_DIR / cover),
        "lines": lines,
        "lyric_source": "lrclib",
        "is_synced": True,
        "semitones": 0,
        "guide_volume": 0.0,
        "chords": build_chords(),
        "vocal_range": {
            "lowest_note": "C4",
            "highest_note": "B4",
            "lowest_hz": 261.63,
            "highest_hz": 493.88,
            "tessitura_low_note": "D4",
            "tessitura_high_note": "A4",
            "tessitura_low_hz": 293.66,
            "tessitura_high_hz": 440.0,
            "median_note": "F4",
            "median_hz": 349.23,
            "estimated_key": "C Major",
            "key_confidence": 0.78,
            "is_voiced": True,
            "voiced_frames_count": 1200,
            "total_frames_count": 1900,
        },
        "created_by": "Friend",
        "created_at": now,
        "render_status": "idle",
        "render_progress": 0,
        "separation_quality": quality,
        "separation": {
            "preset": quality,
            "engine": "roformer" if quality != "fast" else "demucs",
            "label": PRESET_LABELS[quality],
            "requested": quality,
            "fallback_reason": None,
            "elapsed_seconds": 96 if quality != "fast" else 21,
            "separated_at": int(now),
        },
        "lyric_timing": "source_line",
    }
    if auto_aligned:
        project.update(
            lyric_source="custom",
            is_synced=False,
            lyric_timing="aligned",
            sync_report=sync_report(lines),
        )
    return project


# A made-up album (title, length in seconds), split by its chapters
DEMO_ALBUM_SONGS: list[tuple[str, float]] = [
    ("First Light Over Harbor Street", 212.0),
    ("Paper Satellites", 187.5),
    ("Slow Motion Static", 241.0),
    ("Undertow", 198.5),
    ("Glass Avenue", 224.0),
    ("Night Bus Hymn", 263.5),
    ("Lanterns", 176.0),
    ("Echo Park Afterglow", 231.5),
    ("Last Call Radio", 254.0),
]


def album_projects(lines: list[dict], now: float) -> dict[str, dict]:
    """The demo album (status ``album``, its songs from its chapters) and the one song made
    from it, so the album picker shows songs to pick and a song to open."""
    tracks, position = [], 0.0
    for number, (title, length) in enumerate(DEMO_ALBUM_SONGS, start=1):
        tracks.append(
            {
                "number": number,
                "title": title,
                "start": round(position, 2),
                "end": round(position + length, 2),
                "artist": "",
                "named": True,
            }
        )
        position += length
    cover = DOWNLOADS_DIR / "demo_album.jpg"
    album = {
        "id": "demo_album",
        "track_id": "demo_album",
        "status": "album",
        "progress": 100,
        "status_detail": f"{len(tracks)} songs found. Pick the ones to make.",
        "title": "Lanterns & Static",
        "artist": "The Midnight Static",
        "duration": position,
        "thumbnail_url": "/static/downloads/demo_album.jpg",
        "thumbnail_path": str(cover),
        "lines": [],
        "semitones": 0,
        "guide_volume": 0.0,
        "created_by": "Friend",
        "created_at": now - 1800,
        "album": {
            "kind": "link",
            "url": None,
            "title": "Lanterns & Static",
            "artist": "The Midnight Static",
            "duration": position,
            "source": "chapters",
            "catalog": None,
            "audio_file": "demo_album.album.wav",
            "tracks": tracks,
        },
    }
    made = tracks[1]
    song = ready_project(
        "demo_album-t02", made["title"], "The Midnight Static", "demo_album.jpg", lines
    )
    song["album_track"] = {
        "album_id": "demo_album",
        "album_title": "Lanterns & Static",
        "number": made["number"],
        "start": made["start"],
        "end": made["end"],
        "kind": "link",
        "url": None,
        "audio_file": "demo_album.album.wav",
    }
    return {"demo_album": album, "demo_album-t02": song}


def main() -> None:
    lines = build_lines()
    instrumental = synth_instrumental()
    vocals = synth_vocals(lines)
    write_stereo(STEMS_DIR / "demo" / "instrumental.wav", instrumental)
    write_stereo(STEMS_DIR / "demo" / "vocals.wav", vocals)
    write_stereo(OUTPUT_DIR / "demo_master.wav", instrumental)
    write_stereo(DOWNLOADS_DIR / "demo.wav", instrumental + vocals * 0.8)

    covers = {
        "demo.jpg": ((124, 58, 237), (219, 39, 119)),
        "demo_b.jpg": ((14, 116, 144), (30, 27, 75)),
        "demo_c.jpg": ((234, 88, 12), (127, 29, 29)),
        "demo_d.jpg": ((22, 101, 52), (15, 23, 42)),
        "demo_album.jpg": ((79, 70, 229), (190, 24, 93)),
    }
    for name, (a, b) in covers.items():
        make_cover(DOWNLOADS_DIR / name, a, b)

    now = time.time()
    projects: dict[str, dict] = {
        "demo": ready_project(
            "demo",
            "Neon Skyline",
            "The Midnight Static",
            "demo.jpg",
            lines,
            quality="balanced",
            auto_aligned=True,
        ),
        "demo_b": ready_project("demo_b", "Harbor Lights", "Coastline Echo", "demo_b.jpg", lines),
        "demo_c": ready_project("demo_c", "Ember Hour", "Velvet Arcade", "demo_c.jpg", lines),
        "demo_processing": {
            "id": "demo_processing",
            "track_id": "demo_processing",
            "status": "separating",
            "progress": 48,
            "status_detail": "Mel-Band RoFormer: chunk 12/25 (48%)",
            "separation_quality": "balanced",
            "eta_seconds": 95,
            "elapsed_seconds": 63,
            "heartbeat": int((now + 3600) * 1000),  # milliseconds, fresh for an hour
            "title": "Glasshouse",
            "artist": "Northern Satellites",
            "thumbnail_url": "/static/downloads/demo_d.jpg",
            "lines": [],
            "semitones": 0,
            "guide_volume": 0.0,
            "created_by": "Friend",
            "created_at": now - 63,
        },
        "demo_error": {
            "id": "demo_error",
            "track_id": "demo_error",
            "status": "error",
            "progress": 35,
            "error": "Could not download audio: the video is unavailable in your region.",
            "title": "Unavailable Upload",
            "artist": "Unknown Artist",
            "lines": [],
            "semitones": 0,
            "guide_volume": 0.0,
            "created_by": "Friend",
            "created_at": now - 7200,
        },
    }
    projects.update(album_projects(lines, now))
    (DATA_DIR / "projects.json").write_text(json.dumps(projects, indent=2), encoding="utf-8")
    print(f"Seeded demo workspace in {DATA_DIR} ({len(projects)} projects)")


if __name__ == "__main__":
    main()
