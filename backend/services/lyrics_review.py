"""Lyrics someone marked as right.

The lyric check can doubt a song's lyrics: too few of their words are heard in the singing
(``doubt``, lyrics of another song) or the lines and the singing part ways in places
(``other_version``). It is sometimes wrong, for instance on a song with a long instrumental
or one sung over a loud band. Somebody who has listened can mark the lyrics as right: the
song then keeps ``lyrics_reviewed``, a fingerprint of the words as they were, and the check's
warning stays off for as long as the words are the same. Changing the words (other lyrics,
a line retyped, added or deleted) changes the fingerprint, so the warning comes back.

The fingerprint covers the words only: re-timing the lines leaves it as it was. Lines the
server added (repeats, words written as heard) are left out, as the check leaves them out.
The studio computes the same fingerprint (``utils/lyricsReview.ts``); the cases in
``assets/shared/lyrics_fingerprint_cases.json`` pin both sides to it.
"""

from __future__ import annotations

import re
from typing import Any

# What separates words: the same characters on both sides (JavaScript's \s differs from
# Python's at the edges, so neither is used)
_SPACE = re.compile(r"[ \t\n\r\f\v\u00a0\u3000]+")

_FNV_OFFSET = 0x811C9DC5
_FNV_PRIME = 0x01000193


def fnv1a32(text: str) -> str:
    """The 32-bit FNV-1a hash of ``text``'s UTF-8 bytes, as 8 hex digits."""
    value = _FNV_OFFSET
    for byte in text.encode("utf-8"):
        value = ((value ^ byte) * _FNV_PRIME) & 0xFFFFFFFF
    return f"{value:08x}"


def lyrics_fingerprint(lines: Any) -> str:
    """The fingerprint of the words of ``lines``: each line's text with its spacing
    collapsed, empty lines and lines the server added left out, one line to a row."""
    rows = []
    for line in lines or []:
        if not isinstance(line, dict) or line.get("added"):
            continue
        text = _SPACE.sub(" ", str(line.get("text") or "")).strip()
        if text:
            rows.append(text)
    return fnv1a32("\n".join(rows))


def lyrics_reviewed(proj: dict) -> bool:
    """Whether somebody marked the song's lyrics as right, and they are still the same."""
    stored = proj.get("lyrics_reviewed")
    return isinstance(stored, str) and stored == lyrics_fingerprint(proj.get("lines"))
