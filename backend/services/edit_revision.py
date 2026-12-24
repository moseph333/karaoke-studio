"""Revisions of a song's lyrics and chords, so a save made from an older copy cannot
overwrite newer work without a word.

Each save carries the revision it was made from. A missing revision is treated as the
song's current one, so a client that has not been updated still saves; a stale one is
refused. Realignments, detections and the first timing of a song bump the revision too.
"""

from fastapi import HTTPException

LYRICS_REV = "lyrics_rev"
CHORDS_REV = "chords_rev"
MIX_SEQ = "mix_seq"


def current(proj: dict, field: str) -> int:
    try:
        value = int(proj.get(field) or 0)
    except (TypeError, ValueError):
        return 0
    return max(0, value)


def bump(proj: dict, field: str) -> int:
    nxt = current(proj, field) + 1
    proj[field] = nxt
    return nxt


def refuse_if_stale(proj: dict, field: str, sent: int | None, message: str) -> None:
    """409 when ``sent`` is a revision older than the song's. ``None`` skips the check."""
    if sent is None:
        return
    if int(sent) != current(proj, field):
        raise HTTPException(status_code=409, detail=message)
