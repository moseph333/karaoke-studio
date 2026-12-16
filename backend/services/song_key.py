"""The key a song is in, read from its chords.

A key is taken to be the one whose six everyday chords (in C major: C, Dm, Em, F, G, Am)
cover the most of the song's chord time; a major key and its relative minor share those
six, so between the two, and between any others that cover as much, the one whose own
chord sounds longest wins. Sevenths are taken off first: Cmaj7 and C7 count as C.

The key the vocal melody suggests (``vocal_analyzer``) was right for one real song in four
when measured, and each miss was a fifth away, so it is only what a song without chords
falls back to. Whoever knows better sets the key by hand (``chosen_key`` on the song),
which always wins.

The same rule runs in the studio (``frontend/src/utils/songKey.ts``); both suites run the
cases in ``backend/assets/shared/song_key_cases.json``.
"""

from __future__ import annotations

import re
from typing import Any

from backend.services.chord_detector import (
    NOTE_TO_PITCH_CLASS,
    key_name,
    parse_chord_symbol,
    spell_key,
)

# The six chords of a major key, as (semitones above its tonic, minor?)
KEY_CHORDS = ((0, False), (2, True), (4, True), (5, False), (7, False), (9, True))

# How much the tonic chord's own share of the time adds to a key's score
TONIC_WEIGHT = 0.5

# A key read from chords is "sure" when at least three different chords say so, its chords
# cover this share of the chord time and no key of other notes comes within this margin
SURE_CHORDS = 3
SURE_COVER = 0.8
SURE_MARGIN = 0.05

_MINOR_QUALITY = re.compile(r"^(m(?!aj)|min|-)")


def _triad(chord: Any) -> tuple[int, bool] | None:
    """(root's pitch class, minor?) of a chord with its seventh and bass taken off."""
    parsed = parse_chord_symbol(chord) if isinstance(chord, str) else None
    if parsed is None:
        return None
    root, quality, _bass = parsed
    return NOTE_TO_PITCH_CLASS[root.upper()], bool(_MINOR_QUALITY.match(quality))


def key_from_chords(chords: Any) -> dict[str, Any] | None:
    """The key a chord progression is in, as {"name", "sure"}; None without chords."""
    time: dict[tuple[int, bool], float] = {}
    for segment in chords if isinstance(chords, list) else []:
        if not isinstance(segment, dict):
            continue
        triad = _triad(segment.get("chord"))
        try:
            length = float(segment.get("end")) - float(segment.get("start"))
        except (TypeError, ValueError):
            continue
        if triad is None or not length > 0:
            continue
        time[triad] = time.get(triad, 0.0) + length
    total = sum(time.values())
    if total <= 0:
        return None

    scored: list[tuple[float, float, int, bool]] = []
    for major_tonic in range(12):
        cover = sum(time.get(((major_tonic + up) % 12, minor), 0.0) for up, minor in KEY_CHORDS)
        cover = round(cover / total, 3)
        for tonic, minor in ((major_tonic, False), ((major_tonic + 9) % 12, True)):
            own = time.get((tonic, minor), 0.0) / total
            scored.append((cover + TONIC_WEIGHT * own, cover, tonic, minor))
    # The highest score; between equals the first in the order above (C major first)
    best = max(scored, key=lambda entry: entry[0])
    score, cover, tonic, minor = best
    relative = ((tonic + 3) % 12, False) if minor else ((tonic + 9) % 12, True)
    others = [
        entry[0] for entry in scored if (entry[2], entry[3]) not in ((tonic, minor), relative)
    ]
    sure = len(time) >= SURE_CHORDS and cover >= SURE_COVER and score - max(others) >= SURE_MARGIN
    return {"name": key_name(tonic, minor), "sure": sure}


def song_key(proj: dict) -> dict[str, Any] | None:
    """The song's key as {"name", "source", "sure"}: the one somebody chose ("chosen"),
    else the one its chords are in ("chords"), else the vocal melody's guess ("vocals",
    never sure). None when nothing says."""
    chosen = spell_key(proj.get("chosen_key"))
    if chosen:
        return {"name": chosen, "source": "chosen", "sure": True}
    read = key_from_chords(proj.get("chords"))
    if read:
        return {**read, "source": "chords"}
    vocal_range = proj.get("vocal_range")
    guess = vocal_range.get("estimated_key") if isinstance(vocal_range, dict) else None
    guess = spell_key(guess) or spell_key(proj.get("estimated_key"))
    if guess:
        return {"name": guess, "source": "vocals", "sure": False}
    return None
