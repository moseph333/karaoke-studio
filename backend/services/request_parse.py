"""Turn a spoken or typed karaoke request into the fields the resolver uses.

The hard parts stay here so a thin caller (a bot, a hotkey) can send the words as they
were said: "make me Mr. Brightside by the Killers, down a whole step".
"""

from __future__ import annotations

import re
from dataclasses import dataclass

_LEAD = re.compile(
    r"^(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?"
    r"(?:make|play|sing|karaoke|queue|start|get)\s+(?:me\s+)?",
    re.IGNORECASE,
)
_BY = re.compile(r"\s+by\s+", re.IGNORECASE)
_DUET = re.compile(r"\b(?:as\s+)?(?:a\s+)?duet\b", re.IGNORECASE)
_TEMPO = re.compile(
    r"\b(?:at\s+)?(\d+(?:\.\d+)?)\s*(?:x|times)\s*(?:speed|tempo)?\b"
    r"|\btempo\s+(\d+(?:\.\d+)?)\b",
    re.IGNORECASE,
)
_SEMITONES = re.compile(
    r"\b(?P<dir>up|down)\s+(?:a\s+)?(?:(?P<n>\d+)\s+)?"
    r"(?:(?P<half>half(?:\s+step)?|semi(?:tone)?s?)|(?P<whole>whole(?:\s+step)?|tone)|(?P<steps>steps?|semitones?))?\b",
    re.IGNORECASE,
)
_KEY_OF = re.compile(
    r"\bin\s+(?:the\s+key\s+of\s+)?([A-G](?:#|b)?(?:\s*(?:major|minor|maj|min))?)\b", re.I
)


@dataclass(frozen=True)
class ParsedRequest:
    """What the words asked for, before catalogs are searched."""

    query: str
    title: str | None
    artist: str | None
    semitones: int | None
    tempo: float | None
    duet: bool
    leftover: str


def parse_request_text(text: str) -> ParsedRequest:
    """Read title, artist, key shift, tempo and duet out of free text."""
    raw = " ".join(str(text or "").split())
    leftover = raw
    leftover = _LEAD.sub("", leftover).strip(" .,!")

    duet = bool(_DUET.search(leftover))
    leftover = _DUET.sub(" ", leftover)

    tempo = None
    tempo_match = _TEMPO.search(leftover)
    if tempo_match:
        tempo = float(tempo_match.group(1) or tempo_match.group(2))
        leftover = leftover[: tempo_match.start()] + " " + leftover[tempo_match.end() :]

    semitones = None
    shift = _SEMITONES.search(leftover)
    if shift:
        direction = -1 if shift.group("dir").lower() == "down" else 1
        if shift.group("n"):
            amount = int(shift.group("n"))
        elif shift.group("whole"):
            amount = 2
        elif shift.group("half") or shift.group("steps"):
            amount = 1
        else:
            amount = 1
        # "down a whole step" has no number; "down 2" is two semitones
        if shift.group("n") and not (
            shift.group("half") or shift.group("whole") or shift.group("steps")
        ):
            amount = int(shift.group("n"))
        semitones = direction * amount
        leftover = leftover[: shift.start()] + " " + leftover[shift.end() :]

    leftover = _KEY_OF.sub(" ", leftover)
    leftover = " ".join(leftover.split()).strip(" .,!")

    title = None
    artist = None
    parts = _BY.split(leftover, maxsplit=1)
    if len(parts) == 2 and parts[0].strip() and parts[1].strip():
        title = parts[0].strip(" .,!")
        artist = parts[1].strip(" .,!")
        query = f"{title} {artist}"
    else:
        query = leftover
        title = leftover or None

    return ParsedRequest(
        query=query,
        title=title,
        artist=artist,
        semitones=semitones,
        tempo=tempo,
        duet=duet,
        leftover=leftover,
    )
